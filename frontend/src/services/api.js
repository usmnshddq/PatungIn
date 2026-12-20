const configuredBaseUrl = String(import.meta.env.VITE_API_BASE_URL || '')
  .trim()
  .replace(/\/+$/, '');

// In production an empty value means "same origin" (the Worker serves both
// the static frontend and /api/*). During local Vite development the default
// backend runs on Wrangler's local port.
const API_BASE_URL =
  configuredBaseUrl ||
  (import.meta.env.DEV ? 'http://127.0.0.1:8787' : '');

async function requestJson(path, options = {}, timeoutMs = 8000) {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(`${API_BASE_URL}${path}`, {
      ...options,
      signal: controller.signal
    });

    if (!response.ok) {
      let message = `Backend memberikan respons error (${response.status}).`;

      try {
        const errorBody = await response.json();
        if (errorBody && typeof errorBody.message === 'string' && errorBody.message) {
          message = errorBody.message;
        }
      } catch {
        // Ignore non-JSON error bodies.
      }

      const error = new Error(message);
      error.status = response.status;
      throw error;
    }

    return await response.json();
  } finally {
    clearTimeout(timeoutId);
  }
}

export async function checkBackend() {
  try {
    return await requestJson('/api/health', {
      headers: { Accept: 'application/json' }
    });
  } catch (error) {
    console.error('API Error:', error);
    throw error;
  }
}

export async function parseReceiptRemote(text, ocr = {}) {
  const payload = await requestJson(
    '/api/receipt/parse',
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json'
      },
      body: JSON.stringify({
        text: String(text ?? ''),
        ocr: ocr && typeof ocr === 'object' && !Array.isArray(ocr) ? ocr : {}
      })
    },
    10000
  );

  if (!payload || payload.success !== true || !payload.receipt || typeof payload.receipt !== 'object') {
    throw new Error('Respons parser struk dari backend tidak valid.');
  }

  return payload.receipt;
}
