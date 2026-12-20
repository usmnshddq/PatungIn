import { createWorker, PSM } from 'tesseract.js';

const MAX_SIZE = 10 * 1024 * 1024;

const ALLOWED_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp'
];

/* ------------------------------------------------------------------ */
/* Image preprocessing for OCR                                         */
/* ------------------------------------------------------------------ */

const OCR_MAX_DIMENSION = 2400;
const OCR_MIN_LONG_EDGE = 1600;
const OCR_MAX_UPSCALE = 2.5;
const OCR_PADDING_MIN = 20;
const OCR_PADDING_MAX = 48;

function loadImageViaElement(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const image = new Image();

    image.decoding = 'async';

    image.onload = () => {
      URL.revokeObjectURL(url);
      resolve(image);
    };

    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Gambar tidak dapat dimuat untuk preprocessing.'));
    };

    image.src = url;
  });
}

async function loadImageSource(file) {
  if (typeof createImageBitmap === 'function') {
    try {
      // `from-image` applies EXIF orientation before we read pixels.
      return await createImageBitmap(file, { imageOrientation: 'from-image' });
    } catch (error) {
      try {
        return await createImageBitmap(file);
      } catch (fallbackError) {
        // Fall through to the <img> loader below.
      }
    }
  }

  return loadImageViaElement(file);
}

function sourceDimensions(source) {
  return {
    width: Math.round(source.naturalWidth || source.width || 0),
    height: Math.round(source.naturalHeight || source.height || 0)
  };
}

/*
 * Normalizes a receipt photo before OCR:
 *  - applies EXIF orientation
 *  - downscales very large photos / upscales small screenshots
 *  - flattens to grayscale with percentile contrast stretching
 *  - adds a white quiet-zone border
 *
 * Never throws: if anything fails the caller falls back to the original file.
 */
export async function preprocessReceiptImage(file) {
  let source = null;

  try {
    source = await loadImageSource(file);

    const original = sourceDimensions(source);

    if (!original.width || !original.height) {
      throw new Error('Dimensi gambar tidak valid.');
    }

    const longest = Math.max(original.width, original.height);
    let scale = 1;

    if (longest > OCR_MAX_DIMENSION) {
      scale = OCR_MAX_DIMENSION / longest;
    } else if (longest < OCR_MIN_LONG_EDGE) {
      scale = Math.min(OCR_MAX_UPSCALE, OCR_MIN_LONG_EDGE / longest);
    }

    const width = Math.max(1, Math.round(original.width * scale));
    const height = Math.max(1, Math.round(original.height * scale));
    const padding = Math.round(
      Math.min(
        OCR_PADDING_MAX,
        Math.max(OCR_PADDING_MIN, Math.max(width, height) * 0.02)
      )
    );

    const workCanvas = document.createElement('canvas');

    workCanvas.width = width;
    workCanvas.height = height;

    const workContext = workCanvas.getContext('2d', {
      willReadFrequently: true
    });

    if (!workContext) {
      throw new Error('Canvas 2D tidak tersedia.');
    }

    workContext.fillStyle = '#ffffff';
    workContext.fillRect(0, 0, width, height);
    workContext.imageSmoothingEnabled = true;
    workContext.imageSmoothingQuality = 'high';
    workContext.drawImage(source, 0, 0, width, height);

    const imageData = workContext.getImageData(0, 0, width, height);
    const pixels = imageData.data;
    const totalPixels = width * height;
    const histogram = new Uint32Array(256);

    for (let i = 0; i < pixels.length; i += 4) {
      const luminance = Math.round(
        0.299 * pixels[i] +
        0.587 * pixels[i + 1] +
        0.114 * pixels[i + 2]
      );

      histogram[luminance] += 1;
    }

    let low = 0;
    let high = 255;
    const lowTarget = totalPixels * 0.02;
    const highTarget = totalPixels * 0.98;

    let cumulative = 0;
    for (let value = 0; value < 256; value += 1) {
      cumulative += histogram[value];
      if (cumulative >= lowTarget) {
        low = value;
        break;
      }
    }

    cumulative = 0;
    for (let value = 0; value < 256; value += 1) {
      cumulative += histogram[value];
      if (cumulative >= highTarget) {
        high = value;
        break;
      }
    }

    if (high - low < 24) {
      low = Math.max(0, low - 12);
      high = Math.min(255, high + 12);
    }

    const range = Math.max(1, high - low);

    const outputCanvas = document.createElement('canvas');

    outputCanvas.width = width + padding * 2;
    outputCanvas.height = height + padding * 2;

    const outputContext = outputCanvas.getContext('2d');

    if (!outputContext) {
      throw new Error('Canvas 2D tidak tersedia.');
    }

    outputContext.fillStyle = '#ffffff';
    outputContext.fillRect(
      0,
      0,
      outputCanvas.width,
      outputCanvas.height
    );

    const normalized = outputContext.createImageData(width, height);
    const out = normalized.data;

    for (let i = 0, p = 0; i < pixels.length; i += 4, p += 4) {
      const luminance =
        0.299 * pixels[i] +
        0.587 * pixels[i + 1] +
        0.114 * pixels[i + 2];

      let value = Math.round(((luminance - low) * 255) / range);

      if (value < 0) value = 0;
      else if (value > 255) value = 255;

      out[p] = value;
      out[p + 1] = value;
      out[p + 2] = value;
      out[p + 3] = 255;
    }

    outputContext.putImageData(normalized, padding, padding);

    return {
      canvas: outputCanvas,
      originalWidth: original.width,
      originalHeight: original.height,
      width: outputCanvas.width,
      height: outputCanvas.height,
      scale,
      low,
      high
    };
  } catch (error) {
    return { canvas: null, error };
  } finally {
    if (source && typeof source.close === 'function') {
      try {
        source.close();
      } catch (error) {
        // Ignore bitmap close failures; the bitmap will be garbage collected.
      }
    }
  }
}

function collectOCRLines(data) {
  const lines = [];
  const blocks = Array.isArray(data?.blocks) ? data.blocks : [];

  for (const block of blocks) {
    const paragraphs = Array.isArray(block?.paragraphs)
      ? block.paragraphs
      : [];

    for (const paragraph of paragraphs) {
      const paragraphLines = Array.isArray(paragraph?.lines)
        ? paragraph.lines
        : [];

      for (const line of paragraphLines) {
        const text = String(line?.text || '').trim();

        if (!text) continue;

        const confidence = Number(line?.confidence);

        lines.push({
          text,
          confidence: Number.isFinite(confidence) ? confidence : null
        });
      }
    }
  }

  return lines.slice(0, 500);
}

/* ------------------------------------------------------------------ */
/* Camera error helpers                                                */
/* ------------------------------------------------------------------ */

export function describeCameraError(error) {
  const name = error?.name || '';

  switch (name) {
    case 'NotAllowedError':
    case 'PermissionDeniedError':
      return 'Izin kamera ditolak. Aktifkan izin kamera untuk situs ini di pengaturan browser, lalu coba lagi atau gunakan upload foto.';
    case 'SecurityError':
      return 'Akses kamera diblokir. Pastikan situs dibuka melalui HTTPS atau localhost dan izin kamera diizinkan, lalu coba lagi atau gunakan upload foto.';
    case 'NotFoundError':
    case 'DevicesNotFoundError':
      return 'Kamera tidak ditemukan di perangkat ini. Gunakan upload foto untuk membaca struk.';
    case 'NotReadableError':
    case 'TrackStartError':
      return 'Kamera sedang digunakan aplikasi lain atau tidak dapat diakses. Tutup aplikasi lain yang memakai kamera, lalu coba lagi atau gunakan upload foto.';
    case 'OverconstrainedError':
    case 'ConstraintNotSatisfiedError':
      return 'Kamera tidak mendukung pengaturan yang diminta. Coba lagi atau gunakan upload foto.';
    case 'AbortError':
      return 'Pembukaan kamera dihentikan. Silakan coba lagi atau gunakan upload foto.';
    case 'TypeError':
      return 'Akses kamera tidak tersedia di browser ini. Gunakan upload foto untuk membaca struk.';
    default:
      return 'Kamera tidak dapat dibuka. Periksa izin kamera di browser, lalu coba lagi atau gunakan upload foto.';
  }
}

/* ------------------------------------------------------------------ */
/* Scanner module                                                      */
/* ------------------------------------------------------------------ */

export function mountReceiptScanner(
  container,
  onImageReady = () => {}
) {
  let stream = null;
  let cameraToken = 0;
  let cameraActive = false;
  let isCameraOpening = false;

  let selectedFile = null;
  let worker = null;
  let workerPromise = null;
  let previewUrl = null;
  let lastOcrMeta = null;

  let isProcessing = false;
  let ocrRequestId = 0;
  let activeOcrRequestId = 0;
  let disposed = false;

  container.innerHTML = `
    <section class="receipt-scanner">
      <div class="scanner-heading">
        <span class="section-label">AI RECEIPT SCANNER</span>
        <h2>Scan <span class="gradient-text">Struk Belanja.</span></h2>
        <p>
          Upload foto struk atau gunakan kamera.
          PatungIn akan membantu membaca detail pesananmu.
        </p>
      </div>

      <div class="scanner-card">
        <div class="scanner-card-top">
          <div class="scanner-icon">▤</div>
          <div>
            <h3>Masukkan Foto Struk</h3>
            <p>Pilih salah satu metode di bawah ini.</p>
          </div>
        </div>

        <div class="scanner-options">
          <button type="button" id="open-camera" class="scanner-option">
            <span class="scanner-option-icon">▣</span>
            <strong>Buka Kamera</strong>
            <small>Ambil foto struk langsung</small>
          </button>

          <button type="button" id="upload-photo" class="scanner-option">
            <span class="scanner-option-icon">⇧</span>
            <strong>Upload Gambar</strong>
            <small>Pilih foto atau screenshot</small>
          </button>
        </div>

        <div id="camera-fallback" class="scanner-fallback" hidden>
          <p id="camera-fallback-text">
            Kamera tidak dapat digunakan. Sebagai alternatif, unggah foto
            struk dari perangkatmu.
          </p>
          <button
            type="button"
            id="camera-fallback-upload"
            class="scanner-secondary"
          >
            Upload Foto Struk
          </button>
        </div>

        <input
          id="file-input"
          type="file"
          accept="image/jpeg,image/png,image/webp"
          hidden
        />

        <div id="camera-area" class="scanner-preview-area" hidden>
          <video id="camera-preview" autoplay playsinline muted></video>

          <div class="scanner-controls">
            <button
              type="button"
              id="capture-photo"
              class="scanner-primary"
              disabled
            >
              Ambil Gambar
            </button>
            <button type="button" id="close-camera" class="scanner-secondary">
              Tutup Kamera
            </button>
          </div>
        </div>

        <div id="preview-area" class="scanner-preview-area" hidden>
          <h3>Preview Struk</h3>
          <img id="image-preview" alt="Preview struk" />
          <p id="file-info"></p>

          <div class="scanner-controls">
            <button type="button" id="retake-photo" class="scanner-secondary">
              Pilih Ulang
            </button>
            <button type="button" id="confirm-photo" class="scanner-primary">
              Baca Struk
            </button>
          </div>
        </div>

        <div id="ocr-progress-area" hidden>
          <p id="ocr-progress-text" role="status">
            Menyiapkan pembacaan...
          </p>
          <progress id="ocr-progress" value="0" max="1"></progress>
        </div>

        <div id="ocr-result-area" class="scanner-preview-area" hidden>
          <h3>Hasil Pembacaan Struk</h3>
          <p>
            Periksa kembali teks di bawah ini. Kamu bisa mengedit
            jika ada tulisan atau angka yang kurang tepat.
          </p>

          <textarea
            id="ocr-result"
            rows="12"
            placeholder="Hasil pembacaan akan muncul di sini..."
          ></textarea>

          <div class="scanner-controls">
            <button type="button" id="retry-ocr" class="scanner-secondary">
              Baca Ulang
            </button>
            <button type="button" id="use-ocr-result" class="scanner-primary">
              Gunakan Hasil
            </button>
          </div>
        </div>

        <p id="scanner-message" class="scanner-message" role="status"></p>
      </div>

      <div class="scanner-note">
        <span>✦</span>
        Format JPG, PNG, atau WEBP. Maksimal 10 MB.
      </div>
    </section>
  `;

  const $ = id => container.querySelector(`#${id}`);

  function message(text, tone = 'info') {
    const element = $('scanner-message');

    if (!element) return;

    element.textContent = text;

    if (tone === 'error') {
      element.dataset.tone = 'error';
    } else if (tone === 'success') {
      element.dataset.tone = 'success';
    } else {
      delete element.dataset.tone;
    }
  }

  function hideCameraFallback() {
    $('camera-fallback').hidden = true;
  }

  function showCameraFallback() {
    $('camera-fallback-text').textContent =
      'Kamera tidak dapat digunakan. Sebagai alternatif, unggah foto struk dari perangkatmu.';
    $('camera-fallback').hidden = false;
  }

  function releaseStream(activeStream) {
    if (!activeStream) return;

    activeStream.getTracks().forEach(track => {
      try {
        track.stop();
      } catch (error) {
        console.warn('Gagal menghentikan track kamera:', error);
      }
    });
  }

  function setCameraBusy(busy) {
    const button = $('open-camera');

    if (!button) return;

    if (busy) {
      button.setAttribute('aria-busy', 'true');
    } else {
      button.removeAttribute('aria-busy');
    }
  }

  /*
   * Stops the active camera stream and invalidates any pending
   * getUserMedia/play() work via cameraToken.
   */
  function stopCamera() {
    cameraToken += 1;

    const activeStream = stream;
    stream = null;
    isCameraOpening = false;
    cameraActive = false;

    const video = $('camera-preview');

    if (video) {
      try {
        video.pause();
      } catch (error) {
        // Pausing a video without a source can throw in old browsers.
      }

      if (video.srcObject) {
        video.srcObject = null;
      }
    }

    releaseStream(activeStream);

    const cameraArea = $('camera-area');

    if (cameraArea) cameraArea.hidden = true;

    const captureButton = $('capture-photo');

    if (captureButton) captureButton.disabled = true;

    setCameraBusy(false);
  }

  function showCameraFailure(detail) {
    stopCamera();
    message(detail, 'error');
    showCameraFallback();
  }

  function validateFile(file) {
    if (!file) return 'File tidak ditemukan.';

    if (!ALLOWED_TYPES.includes(file.type)) {
      return 'Format harus JPG, PNG, atau WEBP.';
    }

    if (file.size > MAX_SIZE) {
      return 'Ukuran gambar maksimal 10 MB.';
    }

    if (file.size === 0) {
      return 'File gambar kosong.';
    }

    return null;
  }

  function clearPreviewUrl() {
    if (previewUrl) {
      URL.revokeObjectURL(previewUrl);
      previewUrl = null;
    }
  }

  function selectImage(file) {
    const error = validateFile(file);

    if (error) {
      message(error, 'error');
      return;
    }

    selectedFile = file;
    lastOcrMeta = null;

    stopCamera();
    hideCameraFallback();
    clearPreviewUrl();

    previewUrl = URL.createObjectURL(file);
    $('image-preview').src = previewUrl;

    $('file-info').textContent =
      `${file.name} (${(file.size / 1024 / 1024).toFixed(2)} MB)`;

    $('preview-area').hidden = false;
    $('ocr-result-area').hidden = true;
    $('ocr-progress-area').hidden = true;
    $('ocr-result').value = '';

    message('Gambar berhasil divalidasi.', 'success');
  }

  async function getOCRWorker() {
    if (worker) return worker;

    if (!workerPromise) {
      workerPromise = (async () => {
        const createdWorker = await createWorker('ind+eng', 1, {
          logger: info => {
            if (!isProcessing || !info) return;
            if (activeOcrRequestId !== ocrRequestId) return;

            const status = info.status || 'Memproses OCR';

            if (
              typeof info.progress === 'number' &&
              Number.isFinite(info.progress)
            ) {
              $('ocr-progress').value = info.progress;

              const percentage = Math.round(info.progress * 100);

              $('ocr-progress-text').textContent =
                `${status}... ${percentage}%`;
            } else {
              $('ocr-progress-text').textContent = `Proses: ${status}`;
            }
          },
          errorHandler: workerError => {
            console.warn('OCR worker warning:', workerError);
          }
        });

        try {
          await createdWorker.setParameters({
            tessedit_pageseg_mode: PSM.SINGLE_COLUMN,
            preserve_interword_spaces: '1',
            user_defined_dpi: '300'
          });
        } catch (parameterError) {
          console.warn('Pengaturan parameter OCR gagal:', parameterError);
        }

        if (disposed) {
          try {
            await createdWorker.terminate();
          } catch (error) {
            // Worker already stopped.
          }

          throw new Error('Scanner sudah ditutup.');
        }

        return createdWorker;
      })();
    }

    try {
      worker = await workerPromise;
      return worker;
    } catch (error) {
      workerPromise = null;
      throw error;
    }
  }

  async function recognizeReceipt(ocrWorker, file) {
    const outputOptions = { text: true, blocks: true };
    const processed = await preprocessReceiptImage(file);

    if (processed?.canvas) {
      try {
        return await ocrWorker.recognize(
          processed.canvas,
          {},
          outputOptions
        );
      } catch (preprocessedError) {
        console.warn(
          'OCR dengan gambar hasil preprocessing gagal, mencoba gambar asli:',
          preprocessedError
        );
      }
    }

    return ocrWorker.recognize(file, {}, outputOptions);
  }

  async function readReceipt() {
    if (!selectedFile || isProcessing) return;

    isProcessing = true;

    const requestId = ++ocrRequestId;
    activeOcrRequestId = requestId;

    const fileForOcr = selectedFile;

    $('confirm-photo').disabled = true;
    $('retry-ocr').disabled = true;
    $('ocr-progress-area').hidden = false;
    $('ocr-result-area').hidden = true;
    $('ocr-progress').value = 0;
    $('ocr-progress-text').textContent = 'Menyiapkan gambar struk...';

    message('Sedang menyiapkan OCR. Mohon tunggu...');

    try {
      const ocrWorker = await getOCRWorker();

      if (requestId !== ocrRequestId || selectedFile !== fileForOcr) return;

      $('ocr-progress-text').textContent =
        'Sedang membaca tulisan pada struk...';

      const result = await recognizeReceipt(ocrWorker, fileForOcr);

      if (requestId !== ocrRequestId || selectedFile !== fileForOcr) return;

      const data = result?.data || {};
      const recognizedText = String(data.text || '').trim();
      const confidence = Number(data.confidence);
      const ocrMeta = {
        confidence: Number.isFinite(confidence) ? confidence : null,
        lines: collectOCRLines(data)
      };

      lastOcrMeta = ocrMeta;

      $('ocr-result').value = recognizedText;
      $('ocr-progress').value = 1;

      $('ocr-progress-area').hidden = true;
      $('ocr-result-area').hidden = false;

      if (recognizedText) {
        message('Pembacaan selesai. Periksa kembali hasilnya.', 'success');
      } else {
        message(
          'Teks belum berhasil terbaca. Coba gunakan foto yang lebih jelas.',
          'error'
        );
      }
    } catch (error) {
      if (requestId !== ocrRequestId || selectedFile !== fileForOcr) return;

      console.error('OCR error:', error);

      $('ocr-progress-area').hidden = true;

      message(
        'Gagal membaca struk. Periksa koneksi internet saat pertama kali menggunakan OCR, lalu coba lagi.',
        'error'
      );
    } finally {
      isProcessing = false;

      if (!$('confirm-photo')) return;

      $('confirm-photo').disabled = false;
      $('retry-ocr').disabled = false;
    }
  }

  async function requestCameraStream(mediaDevices) {
    const preferredConstraints = {
      audio: false,
      video: {
        facingMode: { ideal: 'environment' }
      }
    };

    try {
      return await mediaDevices.getUserMedia(preferredConstraints);
    } catch (error) {
      const name = error?.name || '';

      // Some browsers/drivers reject facingMode even when it is only a hint.
      // Retry with the most permissive video constraint before giving up.
      if (
        name === 'OverconstrainedError' ||
        name === 'ConstraintNotSatisfiedError' ||
        name === 'TypeError'
      ) {
        return mediaDevices.getUserMedia({ audio: false, video: true });
      }

      throw error;
    }
  }

  function waitForVideoMetadata(video, timeoutMs = 2500) {
    if (video.videoWidth && video.videoHeight) {
      return Promise.resolve(true);
    }

    return new Promise(resolve => {
      let settled = false;

      const finish = result => {
        if (settled) return;
        settled = true;

        video.removeEventListener('loadedmetadata', onReady);
        video.removeEventListener('loadeddata', onReady);
        video.removeEventListener('error', onError);
        clearTimeout(timer);
        resolve(result);
      };

      const onReady = () => {
        finish(Boolean(video.videoWidth && video.videoHeight));
      };

      const onError = () => finish(false);

      const timer = setTimeout(() => {
        finish(Boolean(video.videoWidth && video.videoHeight));
      }, timeoutMs);

      video.addEventListener('loadedmetadata', onReady, { once: true });
      video.addEventListener('loadeddata', onReady, { once: true });
      video.addEventListener('error', onError, { once: true });
    });
  }

  async function playVideoPreview(video) {
    try {
      const playPromise = video.play();

      if (playPromise && typeof playPromise.then === 'function') {
        await Promise.race([
          playPromise,
          new Promise(resolve => setTimeout(resolve, 2500))
        ]);
      }
    } catch (error) {
      // Autoplay can fail even after permission is granted (mobile policies,
      // fake/headless devices, or transient track states). The stream is still
      // live; capture will validate frame readiness before taking a photo.
      console.warn('Preview video play() tidak selesai:', error);
    }
  }

  async function openCamera() {
    if (disposed || isCameraOpening) return;

    if (stream && cameraActive) {
      message('Kamera sudah terbuka.');
      return;
    }

    if (!window.isSecureContext) {
      showCameraFailure(
        'Kamera hanya bisa dibuka melalui koneksi aman (HTTPS) atau localhost. Halaman ini tidak menggunakan koneksi aman, jadi gunakan upload foto untuk membaca struk.'
      );
      return;
    }

    const mediaDevices = navigator.mediaDevices;

    if (!mediaDevices || typeof mediaDevices.getUserMedia !== 'function') {
      showCameraFailure(
        'Browser ini tidak mendukung akses kamera. Gunakan upload foto untuk membaca struk.'
      );
      return;
    }

    stopCamera();
    hideCameraFallback();

    const token = cameraToken;
    isCameraOpening = true;
    setCameraBusy(true);

    message('Meminta izin dan membuka kamera...');

    let grantedStream = null;

    try {
      grantedStream = await requestCameraStream(mediaDevices);

      // The camera may have been closed or the page disposed while waiting
      // for permission. Release the late stream so the camera light turns off.
      if (token !== cameraToken || disposed) {
        releaseStream(grantedStream);
        return;
      }

      stream = grantedStream;

      const video = $('camera-preview');

      video.srcObject = grantedStream;
      $('camera-area').hidden = false;
      $('preview-area').hidden = true;
      $('ocr-result-area').hidden = true;
      $('ocr-progress-area').hidden = true;
      $('capture-photo').disabled = true;

      grantedStream.getVideoTracks().forEach(track => {
        track.addEventListener('ended', () => {
          if (stream !== grantedStream || disposed) return;

          stopCamera();

          if (!selectedFile) {
            message(
              'Kamera terputus. Coba buka kembali atau gunakan upload foto.',
              'error'
            );
            showCameraFallback();
          }
        });
      });

      message('Menghubungkan kamera...');

      const hasMetadata = await waitForVideoMetadata(video, 2500);

      if (token !== cameraToken || disposed || stream !== grantedStream) {
        releaseStream(grantedStream);
        return;
      }

      // Explicitly start playback. Relying on the autoplay attribute alone
      // can leave the preview paused on mobile browsers / after permission.
      await playVideoPreview(video);

      if (token !== cameraToken || disposed || stream !== grantedStream) {
        releaseStream(grantedStream);
        return;
      }

      // Some headless/fake camera devices can expose a live stream without
      // reporting video dimensions immediately. Treat the granted live track as
      // ready so users can still capture (capture validates frame readiness).
      const liveTrack = grantedStream
        .getVideoTracks()
        .some(track => track.readyState === 'live');

      if (!hasMetadata && !liveTrack) {
        throw new Error('Video kamera tidak mengirim frame.');
      }

      cameraActive = true;
      isCameraOpening = false;
      setCameraBusy(false);

      $('capture-photo').disabled = false;
      message(
        hasMetadata
          ? 'Kamera siap digunakan.'
          : 'Kamera aktif. Jika preview belum tampil, tekan Ambil Gambar saat siap.',
        'success'
      );
    } catch (error) {
      if (grantedStream && stream !== grantedStream) {
        releaseStream(grantedStream);
      }

      if (token !== cameraToken || disposed) {
        // Stale request (closed while waiting); make sure nothing stays on.
        releaseStream(grantedStream);
        return;
      }

      console.error('Camera error:', error);

      showCameraFailure(describeCameraError(error));
    }
  }

  $('open-camera').onclick = openCamera;

  $('upload-photo').onclick = () => {
    $('file-input').click();
  };

  $('camera-fallback-upload').onclick = () => {
    $('file-input').click();
  };

  $('file-input').onchange = event => {
    selectImage(event.target.files[0]);
    event.target.value = '';
  };

  $('capture-photo').onclick = () => {
    const video = $('camera-preview');

    if (!stream || !cameraActive) {
      message('Kamera belum siap. Tunggu sebentar lalu coba lagi.', 'error');
      return;
    }

    if (!video.videoWidth || !video.videoHeight) {
      message('Kamera belum siap. Tunggu sebentar lalu coba lagi.', 'error');
      return;
    }

    const canvas = document.createElement('canvas');

    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;

    const context = canvas.getContext('2d');

    if (!context) {
      message('Gagal memproses gambar dari kamera.', 'error');
      return;
    }

    context.drawImage(video, 0, 0, canvas.width, canvas.height);

    canvas.toBlob(blob => {
      if (!blob) {
        message('Gagal mengambil gambar.', 'error');
        return;
      }

      const file = new File(
        [blob],
        `struk-${Date.now()}.jpg`,
        { type: 'image/jpeg' }
      );

      selectImage(file);
    }, 'image/jpeg', 0.92);
  };

  $('close-camera').onclick = () => {
    stopCamera();
    message('Kamera ditutup. Kamu bisa membukanya lagi atau upload foto.');
  };

  $('retake-photo').onclick = () => {
    selectedFile = null;
    lastOcrMeta = null;

    clearPreviewUrl();

    $('preview-area').hidden = true;
    $('ocr-result-area').hidden = true;
    $('ocr-progress-area').hidden = true;
    $('image-preview').removeAttribute('src');

    message('Silakan pilih gambar kembali.');
  };

  $('confirm-photo').onclick = readReceipt;
  $('retry-ocr').onclick = readReceipt;

  $('use-ocr-result').onclick = async () => {
    if (!selectedFile) {
      message('Pilih gambar struk terlebih dahulu.', 'error');
      return;
    }

    const recognizedText = $('ocr-result').value.trim();

    if (!recognizedText) {
      message('Belum ada teks hasil pembacaan untuk digunakan.', 'error');
      return;
    }

    const useButton = $('use-ocr-result');
    useButton.disabled = true;
    message('Memproses hasil OCR...');

    try {
      await onImageReady(selectedFile, recognizedText, lastOcrMeta || undefined);
      if (disposed) return;
      message(
        'Hasil OCR diteruskan. Periksa dan edit menu di Split Bill.',
        'success'
      );
    } catch (error) {
      if (disposed) return;
      console.error('OCR transfer error:', error);
      message('Hasil OCR gagal diteruskan. Silakan coba lagi.', 'error');
    } finally {
      if (!disposed) useButton.disabled = false;
    }
  };

  async function cleanup() {
    disposed = true;
    ocrRequestId += 1;

    stopCamera();
    clearPreviewUrl();

    const pendingWorker = workerPromise;
    const currentWorker = worker;

    worker = null;
    workerPromise = null;

    try {
      const workerToStop =
        currentWorker ||
        (pendingWorker ? await pendingWorker.catch(() => null) : null);

      if (workerToStop) {
        await workerToStop.terminate();
      }
    } catch (error) {
      console.warn('OCR worker cleanup:', error);
    }
  }

  const handleVisibilityChange = () => {
    if (document.hidden) {
      stopCamera();
    }
  };

  document.addEventListener('visibilitychange', handleVisibilityChange);
  window.addEventListener('pagehide', cleanup, { once: true });
}
