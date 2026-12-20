import { parseReceiptText } from "../../../shared/receipt-parser.js";
import { parseReceiptRemote } from "../services/api.js";

const rupiah = (amount) =>
  new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 0
  }).format(amount);

const formatQuantity = (value) => {
  const number = Number(value);
  if (!Number.isFinite(number)) return "1";

  return Number.isInteger(number)
    ? String(number)
    : String(Math.round(number * 1000) / 1000);
};

const escapeHTML = (value) =>
  String(value).replace(/[&<>"']/g, (char) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[char]);

const parseRupiahInput = (value) => {
  const digits = String(value ?? "").replace(/[^0-9]/g, "");
  return Math.max(0, Number(digits) || 0);
};

const formatInput = (value) => parseRupiahInput(value);

const formatRupiahInput = (value) => {
  const amount = parseRupiahInput(value);
  return amount
    ? `Rp ${new Intl.NumberFormat("id-ID").format(amount)}`
    : "Rp ";
};

const bindRupiahInput = (input, onValueChange) => {
  if (!input) return;

  input.type = "text";
  input.inputMode = "numeric";
  input.autocomplete = "off";
  input.value = formatRupiahInput(input.value);

  input.addEventListener("input", () => {
    const caret = input.selectionStart ?? input.value.length;
    const digitsBeforeCaret = input.value
      .slice(0, caret)
      .replace(/[^0-9]/g, "").length;

    const amount = parseRupiahInput(input.value);
    const formatted = formatRupiahInput(amount);
    input.value = formatted;

    let digitCount = 0;
    let nextCaret = formatted.length;

    for (let index = 0; index < formatted.length; index++) {
      if (/[0-9]/.test(formatted[index])) digitCount++;

      if (digitCount >= digitsBeforeCaret && digitsBeforeCaret > 0) {
        nextCaret = index + 1;
        break;
      }
    }

    input.setSelectionRange(nextCaret, nextCaret);
    onValueChange?.(amount);
  });

  input.addEventListener("blur", () => {
    const amount = parseRupiahInput(input.value);
    input.value = formatRupiahInput(amount);
    onValueChange?.(amount);
  });
};

const allocateProportionally = (total, weights) => {
  const entries = Object.entries(weights);
  const weightTotal = entries.reduce((sum, [, value]) => sum + value, 0);

  if (!weightTotal || total === 0) {
    return Object.fromEntries(entries.map(([id]) => [id, 0]));
  }

  const result = {};
  const remainders = [];
  let allocated = 0;

  entries.forEach(([id, weight]) => {
    const exact = total * weight / weightTotal;
    const base = Math.floor(exact);

    result[id] = base;
    allocated += base;

    remainders.push({
      id,
      remainder: exact - base
    });
  });

  remainders.sort((a, b) =>
    b.remainder - a.remainder ||
    String(a.id).localeCompare(String(b.id))
  );

  for (let i = 0; i < total - allocated; i++) {
    result[remainders[i].id]++;
  }

  return result;
};

export function mountSplitBill(container) {
  // Contoh awal agar workspace langsung bisa dicoba tanpa input dari nol.
  let participants = [
    { id: 1, name: "Budi" },
    { id: 2, name: "Andi" },
    { id: 3, name: "Sinta" }
  ];

  let items = [
    { id: 1, name: "Ayam Geprek", price: 20000, people: [1, 2] },
    { id: 2, name: "Es Teh", price: 5000, people: [3] }
  ];

  let delivery = 0;
  let service = 0;
  let tax = 0;
  let discount = 0;

  let ocrReview = null;

  const calculateDraftTotal = (draft) => {
    const quantity = Number(draft.quantity);
    const unitPrice = parseRupiahInput(draft.unitPrice);
    const itemDiscount = parseRupiahInput(draft.discount);

    if (!Number.isFinite(quantity) || quantity <= 0) return 0;

    return Math.max(
      0,
      Math.round(quantity * unitPrice) - itemDiscount
    );
  };

  const syncOCRReviewFromDOM = () => {
    if (!ocrReview) return;

    const panel = container.querySelector("#ocr-import-review");
    if (!panel) return;

    ocrReview.draft.forEach((item, index) => {
      const row = panel.querySelector(`[data-ocr-row="${index}"]`);
      if (!row) return;

      const includeInput = row.querySelector('[data-ocr-field="include"]');
      if (includeInput) item.include = includeInput.checked;

      const nameInput = row.querySelector('[data-ocr-field="name"]');
      if (nameInput) item.name = nameInput.value;

      const quantityInput = row.querySelector('[data-ocr-field="quantity"]');

      if (quantityInput) {
        const quantity = Number(quantityInput.value);

        item.quantity =
          Number.isFinite(quantity) && quantity > 0
            ? Math.min(999, Math.round(quantity * 1000) / 1000)
            : 0;
      }

      const priceInput = row.querySelector('[data-ocr-field="unitPrice"]');

      if (priceInput) {
        const price = parseRupiahInput(priceInput.value);

        item.unitPrice =
          Number.isFinite(price) && price > 0
            ? Math.floor(price)
            : 0;
      }

      const discountInput = row.querySelector('[data-ocr-field="discount"]');

      if (discountInput) {
        const itemDiscount = parseRupiahInput(discountInput.value);

        item.discount =
          Number.isFinite(itemDiscount) && itemDiscount > 0
            ? Math.floor(itemDiscount)
            : 0;
      }

      item.people = [
        ...row.querySelectorAll("[data-ocr-person]:checked")
      ].map(input => Number(input.value));
    });
  };

  const buildOCRReviewHTML = () => {
    if (!ocrReview) return "";

    const { receipt, draft, parseSource = "local" } = ocrReview;
    const merchant = receipt.merchant || {};
    const transaction = receipt.transaction || {};
    const summary = receipt.summary || {};

    const hasMerchantInfo = Boolean(
      merchant.name || merchant.address || merchant.phone
    );

    const transactionRows = [];

    if (transaction.date || transaction.time) {
      transactionRows.push([
        "Tanggal",
        [transaction.date, transaction.time].filter(Boolean).join(" ")
      ]);
    }

    if (transaction.reference) {
      transactionRows.push(["No. Transaksi", transaction.reference]);
    }

    if (transaction.cashier) {
      transactionRows.push(["Kasir", transaction.cashier]);
    }

    if (transaction.payment_method) {
      transactionRows.push(["Pembayaran", transaction.payment_method]);
    }

    const summaryEntries = [
      ["Subtotal", summary.subtotal != null ? rupiah(summary.subtotal) : null],
      [
        "Diskon",
        summary.discount != null && summary.discount > 0
          ? `-${rupiah(summary.discount)}`
          : null
      ],
      ["Pajak", summary.tax != null ? rupiah(summary.tax) : null],
      [
        "Biaya Layanan",
        summary.service_charge != null
          ? rupiah(summary.service_charge)
          : null
      ],
      ["Ongkir", summary.delivery != null ? rupiah(summary.delivery) : null],
      [
        "Pembulatan",
        summary.rounding != null ? rupiah(summary.rounding) : null
      ],
      ["Total", summary.total != null ? rupiah(summary.total) : null],
      ["Dibayar", summary.paid != null ? rupiah(summary.paid) : null],
      ["Kembalian", summary.change != null ? rupiah(summary.change) : null]
    ].filter(([, value]) => value != null);

    const warnings = Array.isArray(receipt.warnings)
      ? receipt.warnings
      : [];

    const hasInfo =
      hasMerchantInfo ||
      transactionRows.length > 0 ||
      summaryEntries.length > 0;

    return `
      <section
        id="ocr-import-review"
        class="workspace-card ocr-review-card"
        data-parse-source="${escapeHTML(parseSource)}"
      >
        <div class="workspace-card-heading">
          <div class="workspace-step">OCR</div>

          <div>
            <h3>Periksa Hasil Scan Struk</h3>
            <p>
              Hanya item pembelian yang bisa ditambahkan ke Split Bill.
              Nama toko, data transaksi, dan ringkasan pembayaran tidak ikut masuk.
            </p>
          </div>
        </div>

        ${hasInfo ? `
          <div class="ocr-info-grid">
            ${hasMerchantInfo ? `
              <div class="ocr-info-block">
                <span class="ocr-info-label">Toko / Merchant</span>
                <strong>
                  ${escapeHTML(merchant.name || "Nama toko tidak terbaca")}
                </strong>
                ${merchant.address
                  ? `<small>${escapeHTML(merchant.address)}</small>`
                  : ""}
                ${merchant.phone
                  ? `<small>Telp: ${escapeHTML(merchant.phone)}</small>`
                  : ""}
              </div>
            ` : ""}

            ${transactionRows.length ? `
              <div class="ocr-info-block">
                <span class="ocr-info-label">Detail Transaksi</span>

                <dl class="ocr-info-list">
                  ${transactionRows.map(([label, value]) => `
                    <div>
                      <dt>${escapeHTML(label)}</dt>
                      <dd>${escapeHTML(String(value))}</dd>
                    </div>
                  `).join("")}
                </dl>
              </div>
            ` : ""}

            ${summaryEntries.length ? `
              <div class="ocr-info-block">
                <span class="ocr-info-label">
                  Ringkasan Pembayaran
                  <em>tidak dihitung sebagai menu</em>
                </span>

                <dl class="ocr-info-list">
                  ${summaryEntries.map(([label, value]) => `
                    <div>
                      <dt>${escapeHTML(label)}</dt>
                      <dd>${escapeHTML(value)}</dd>
                    </div>
                  `).join("")}
                </dl>
              </div>
            ` : ""}
          </div>
        ` : ""}

        ${warnings.length ? `
          <ul class="ocr-warning-list" role="alert">
            ${warnings.map(warning =>
              `<li>${escapeHTML(warning)}</li>`
            ).join("")}
          </ul>
        ` : receipt.needs_review ? `
          <p class="ocr-review-hint" role="alert">
            Hasil pembacaan OCR belum sepenuhnya yakin. Periksa kembali
            nama, jumlah, dan harga setiap item.
          </p>
        ` : ""}

        <div class="ocr-items-heading">
          <h4>Item Pembelian (${draft.length})</h4>
          <p>
            Edit nama, jumlah, dan harga satuan bila ada yang kurang tepat.
            Hanya item yang dicentang dan diberi pemesan yang akan ditambahkan.
          </p>
        </div>

        ${draft.length ? `
          <div class="ocr-import-list">
            ${draft.map((item, index) => {
              const total = calculateDraftTotal(item);

              return `
                <div
                  class="ocr-import-row${item.needsReview ? " needs-review" : ""}"
                  data-ocr-row="${index}"
                >
                  <div class="ocr-import-row-top">
                    <label class="ocr-include-toggle">
                      <input
                        type="checkbox"
                        data-ocr-field="include"
                        data-ocr-index="${index}"
                        ${item.include ? "checked" : ""}
                      />
                      <span>Sertakan item ini</span>
                    </label>

                    <div class="ocr-row-actions">
                      ${item.needsReview
                        ? `<span class="ocr-flag">Perlu dicek</span>`
                        : ""}

                      <button
                        type="button"
                        class="remove-button"
                        data-ocr-action="remove"
                        data-ocr-index="${index}"
                        aria-label="Hapus ${escapeHTML(item.name || "item")}"
                        title="Hapus baris ini"
                      >×</button>
                    </div>
                  </div>

                  <div class="ocr-item-fields">
                    <div class="form-field ocr-field-name">
                      <label>Nama Menu</label>
                      <input
                        type="text"
                        data-ocr-field="name"
                        data-ocr-index="${index}"
                        maxlength="80"
                        value="${escapeHTML(item.name)}"
                      />
                    </div>

                    <div class="form-field ocr-field-qty">
                      <label>Jumlah</label>
                      <input
                        type="number"
                        data-ocr-field="quantity"
                        data-ocr-index="${index}"
                        min="0.01"
                        step="any"
                        value="${formatQuantity(item.quantity)}"
                      />
                    </div>

                    <div class="form-field ocr-field-price">
                      <label>Harga Satuan (Rp)</label>
                      <input
                        type="text"
                        inputmode="numeric"
                        data-ocr-field="unitPrice"
                        data-ocr-index="${index}"
                        value="${escapeHTML(formatRupiahInput(item.unitPrice))}"
                      />
                    </div>

                    ${item.discount > 0 ? `
                      <div class="form-field ocr-field-discount">
                        <label>Diskon Item (Rp)</label>
                        <input
                          type="text"
                          inputmode="numeric"
                          data-ocr-field="discount"
                          data-ocr-index="${index}"
                          value="${escapeHTML(formatRupiahInput(item.discount))}"
                        />
                      </div>
                    ` : ""}

                    <div class="ocr-line-total">
                      <span>Total baris</span>
                      <strong data-ocr-total="${index}">
                        ${rupiah(total)}
                      </strong>
                    </div>
                  </div>

                  ${item.needsReview && item.raw ? `
                    <p class="ocr-raw-line">
                      Baris OCR: <code>${escapeHTML(item.raw)}</code>
                    </p>
                  ` : ""}

                  <div class="form-field ocr-field-people">
                    <label>Siapa yang memesan item ini?</label>

                    ${participants.length ? `
                      <div class="person-selector">
                        ${participants.map(person => `
                          <label class="person-option">
                            <input
                              type="checkbox"
                              data-ocr-person
                              data-ocr-index="${index}"
                              value="${person.id}"
                              ${item.people.includes(person.id) ? "checked" : ""}
                            />
                            <span>${escapeHTML(person.name)}</span>
                          </label>
                        `).join("")}
                      </div>
                    ` : `
                      <p class="empty-message">
                        Tambahkan peserta terlebih dahulu di bagian Daftar Teman.
                      </p>
                    `}
                  </div>
                </div>
              `;
            }).join("")}
          </div>
        ` : `
          <div class="ocr-review-empty">
            <strong>Belum ada item pembelian yang terdeteksi.</strong>
            <p>
              Periksa teks OCR mentah di bawah. Bila perlu, perbaiki teksnya
              lewat Scanner lalu klik "Baca Ulang", atau tutup panel ini.
            </p>
          </div>
        `}

        <div class="ocr-review-actions">
          <button
            type="button"
            class="workspace-primary-button"
            data-ocr-action="import"
            ${!draft.length || !participants.length ? "disabled" : ""}
          >
            Tambahkan Menu ke Split Bill
          </button>

          <button
            type="button"
            class="workspace-add-button"
            data-ocr-action="dismiss"
          >
            Tutup Panel OCR
          </button>
        </div>

        <p class="ocr-review-feedback" id="ocr-import-feedback" role="status">
          ${ocrReview.feedback ? escapeHTML(ocrReview.feedback) : ""}
        </p>

        <details class="ocr-raw-details">
          <summary>Lihat teks OCR mentah</summary>
          <pre>${escapeHTML(ocrReview.rawText || "(kosong)")}</pre>
        </details>
      </section>
    `;
  };

  const calculate = () => {
    const subtotals = Object.fromEntries(
      participants.map(person => [person.id, 0])
    );

    let valid = true;

    items.forEach(item => {
      if (
        !item.people.length ||
        item.people.some(id =>
          !participants.some(person => person.id === id)
        )
      ) {
        valid = false;
        return;
      }

      const weights = Object.fromEntries(
        item.people.map(id => [id, 1])
      );

      const shares = allocateProportionally(item.price, weights);

      Object.entries(shares).forEach(([id, amount]) => {
        subtotals[id] += amount;
      });
    });

    const subtotal = Object.values(subtotals)
      .reduce((sum, value) => sum + value, 0);

    const extra = delivery + service + tax;
    const totalBeforeDiscount = subtotal + extra;

    if (
      !participants.length ||
      !items.length ||
      !valid ||
      subtotal === 0 ||
      discount > totalBeforeDiscount
    ) {
      return {
        valid: false,
        subtotal,
        total: totalBeforeDiscount - discount,
        rows: []
      };
    }

    const netAdjustment = extra - discount;

    const adjustment = allocateProportionally(
      Math.abs(netAdjustment),
      subtotals
    );

    const rows = participants.map(person => {
      const base = subtotals[person.id] || 0;
      const change = adjustment[person.id] || 0;

      return {
        ...person,
        subtotal: base,
        adjustment: netAdjustment >= 0 ? change : -change,
        total: base + (netAdjustment >= 0 ? change : -change)
      };
    });

    return {
      valid: true,
      subtotal,
      total: rows.reduce((sum, row) => sum + row.total, 0),
      rows
    };
  };

  const render = () => {
    syncOCRReviewFromDOM();

    const calculation = calculate();

    container.innerHTML = `
      <section class="workspace-section">
        <div class="container">

          <div class="workspace-heading">
            <span class="section-label">SPLIT BILL WORKSPACE</span>
            <h2>Yuk, hitung <span class="gradient-text">patungannya.</span></h2>
            <p>Masukkan pesanan teman-temanmu dan biarkan PatungIn menghitungnya.</p>
          </div>

          <div class="workspace-layout">

            <div class="workspace-main">

              ${buildOCRReviewHTML()}

              <div class="workspace-card">
                <div class="workspace-card-heading">
                  <div>
                    <h3>Daftar Teman</h3>
                    <p>Siapa saja yang ikut makan bersama?</p>
                  </div>
                </div>

                <form id="participant-form" class="add-form">
                  <input
                    name="participant"
                    type="text"
                    placeholder="Masukkan nama teman..."
                    maxlength="40"
                    required
                  />

                  <button class="workspace-add-button" type="submit">
                    + Tambah
                  </button>
                </form>

                <div class="participant-list">
                  ${participants.map(person => `
                    <div class="participant-chip">
                      <span class="participant-avatar">
                        ${escapeHTML(person.name.charAt(0).toUpperCase())}
                      </span>

                      <span>${escapeHTML(person.name)}</span>

                      <button
                        type="button"
                        class="remove-button"
                        data-action="remove-person"
                        data-id="${person.id}"
                        aria-label="Hapus ${escapeHTML(person.name)}"
                      >×</button>
                    </div>
                  `).join("") || `
                    <p class="empty-message">Belum ada peserta.</p>
                  `}
                </div>
              </div>

              <div class="workspace-card">
                <div class="workspace-card-heading">
                  <div>
                    <h3>Daftar Pesanan</h3>
                    <p>Masukkan menu dan pilih siapa yang memesannya.</p>
                  </div>
                </div>

                <form id="item-form" class="item-form">
                  <div class="form-field">
                    <label>Nama Menu</label>
                    <input
                      name="itemName"
                      type="text"
                      placeholder="Contoh: Nasi Goreng"
                      maxlength="60"
                      required
                    />
                  </div>

                  <div class="form-field">
                    <label>Harga Menu (Rp)</label>
                    <input
                      name="itemPrice"
                      type="text"
                      inputmode="numeric"
                      placeholder="Rp 15.000"
                      required
                    />
                  </div>

                  <div class="form-field">
                    <label>Siapa yang memesan?</label>

                    <div class="person-selector">
                      ${participants.map(person => `
                        <label class="person-option">
                          <input
                            type="checkbox"
                            name="itemPeople"
                            value="${person.id}"
                          />
                          <span>${escapeHTML(person.name)}</span>
                        </label>
                      `).join("") || `
                        <p class="empty-message">
                          Tambahkan peserta terlebih dahulu.
                        </p>
                      `}
                    </div>
                  </div>

                  <button
                    class="workspace-add-button full-button"
                    type="submit"
                    ${participants.length === 0 ? "disabled" : ""}
                  >
                    + Tambahkan Menu
                  </button>
                </form>

                <div class="menu-list">
                  ${items.map(item => `
                    <div class="menu-item">
                      <div class="menu-item-info">
                        <strong>${escapeHTML(item.name)}</strong>
                        <span>${rupiah(item.price)}</span>
                        <small>
                          ${item.people.map(id =>
                            escapeHTML(
                              participants.find(p => p.id === id)?.name ||
                              "Peserta dihapus"
                            )
                          ).join(", ") || "Belum ada pemesan"}
                        </small>
                      </div>

                      <button
                        type="button"
                        class="remove-button"
                        data-action="remove-item"
                        data-id="${item.id}"
                        aria-label="Hapus ${escapeHTML(item.name)}"
                      >×</button>
                    </div>
                  `).join("") || `
                    <p class="empty-message">Belum ada menu ditambahkan.</p>
                  `}
                </div>
              </div>

              <div class="workspace-card">
                <div class="workspace-card-heading">
                  <div>
                    <h3>Biaya Tambahan</h3>
                    <p>Biaya dibagi proporsional sesuai subtotal masing-masing.</p>
                  </div>
                </div>

                <div class="extra-grid">
                  <div class="form-field">
                    <label>Ongkir (Rp)</label>
                    <input
                      id="delivery-input"
                      type="text"
                      inputmode="numeric"
                      value="${formatRupiahInput(delivery)}"
                    />
                  </div>

                  <div class="form-field">
                    <label>Biaya Layanan (Rp)</label>
                    <input
                      id="service-input"
                      type="text"
                      inputmode="numeric"
                      value="${formatRupiahInput(service)}"
                    />
                  </div>

                  <div class="form-field">
                    <label>Pajak (Rp)</label>
                    <input
                      id="tax-input"
                      type="text"
                      inputmode="numeric"
                      value="${formatRupiahInput(tax)}"
                    />
                  </div>

                  <div class="form-field">
                    <label>Diskon (Rp)</label>
                    <input
                      id="discount-input"
                      type="text"
                      inputmode="numeric"
                      value="${formatRupiahInput(discount)}"
                    />
                  </div>
                </div>

                <div class="calculation-note">
                  <em style="font-style: italic !important;">Note: Biaya dan diskon dibagi berdasarkan proporsi subtotal.</em>
                </div>
              </div>

            </div>

            <aside class="workspace-sidebar">
              <div class="result-card">

                <div class="result-total">
                  <span>Total Tagihan</span>
                  <strong>${rupiah(calculation.total)}</strong>
                </div>

                <div class="result-breakdown">
                  <div>
                    <span>Subtotal menu</span>
                    <strong>${rupiah(calculation.subtotal)}</strong>
                  </div>

                  <div>
                    <span>Ongkir</span>
                    <strong>${rupiah(delivery)}</strong>
                  </div>

                  <div>
                    <span>Biaya layanan</span>
                    <strong>${rupiah(service)}</strong>
                  </div>

                  <div>
                    <span>Pajak</span>
                    <strong>${rupiah(tax)}</strong>
                  </div>

                  <div>
                    <span>Diskon</span>
                    <strong class="discount-text">-${rupiah(discount)}</strong>
                  </div>
                </div>

                <div class="result-divider"></div>

                <h4>Rincian Per Orang</h4>

                <div class="result-people">
                  ${calculation.rows.map(row => `
                    <div class="result-person">
                      <div>
                        <strong>${escapeHTML(row.name)}</strong>
                        <small>Menu ${rupiah(row.subtotal)}</small>
                      </div>

                      <strong>${rupiah(row.total)}</strong>
                    </div>
                  `).join("") || `
                    <p class="empty-message">
                      Rincian akan muncul setelah pesanan lengkap.
                    </p>
                  `}
                </div>

                ${!calculation.valid ? `
                  <div class="calculation-warning">
                    ${discount > calculation.subtotal + delivery + service + tax
                      ? "Diskon tidak boleh melebihi total tagihan."
                      : "Lengkapi peserta dan pemesan menu terlebih dahulu."}
                  </div>
                ` : `
                  <div class="calculation-success">
                    ✓ Total pembagian sudah sesuai.
                  </div>
                `}

                <button
                  type="button"
                  class="workspace-primary-button"
                  id="show-message"
                  ${!calculation.valid ? "disabled" : ""}
                >
                  Buat Pesan Tagihan
                </button>
              </div>
            </aside>

          </div>

          <div class="message-card" id="message-card" hidden>
            <div class="workspace-card-heading">
              <div>
                <h3>Pesan Tagihan</h3>
                <p>Salin dan bagikan rincian pembayaran ke teman-temanmu.</p>
              </div>
            </div>

            <div class="form-field">
              <label>Nama Patungan</label>
              <input
                id="bill-name"
                type="text"
                maxlength="80"
                value="Patungan Makan Bersama"
              />
            </div>

            <div class="form-field">
              <label>Nomor DANA / Rekening (opsional)</label>
              <input
                id="payment-account"
                type="text"
                maxlength="100"
                placeholder="Masukkan nomor rekening atau DANA"
              />
            </div>

            <div class="form-field">
              <label>Pratinjau Pesan</label>
              <textarea id="bill-preview" rows="10" readonly></textarea>
            </div>

            <div class="message-actions">
              <button
                type="button"
                class="workspace-primary-button"
                id="copy-message"
              >
                Salin Pesan
              </button>

              <button
                type="button"
                class="workspace-whatsapp-button"
                id="share-whatsapp"
              >
                Bagikan ke WhatsApp ↗
              </button>
            </div>

            <p class="copy-feedback" id="copy-feedback" aria-live="polite"></p>
          </div>

        </div>
      </section>
    `;

    bindEvents();
  };

  const createMessage = () => {
    const calculation = calculate();
    if (!calculation.valid) return "";

    const billName =
      container.querySelector("#bill-name")?.value.trim() ||
      "Patungan Makan Bersama";

    const account =
      container.querySelector("#payment-account")?.value.trim();

    const lines = [
      `🍽️ *${billName}*`,
      "",
      "Berikut rincian patungan kita:",
      ""
    ];

    calculation.rows.forEach(row => {
      lines.push(`• ${row.name}: ${rupiah(row.total)}`);
    });

    lines.push(
      "",
      `Total tagihan: ${rupiah(calculation.total)}`
    );

    if (account) {
      lines.push("", `Transfer ke: ${account}`);
    }

    return lines.join("\n");
  };

  const bindEvents = () => {
    container.querySelector("#participant-form")
      .addEventListener("submit", event => {
        event.preventDefault();

        const input = event.currentTarget.elements.participant;
        const name = input.value.trim();

        if (!name) return;

        participants.push({
          id: Date.now() + Math.random(),
          name
        });

        render();
      });

    container.querySelector("#item-form")
      .addEventListener("submit", event => {
        event.preventDefault();

        const form = event.currentTarget;
        const name = form.elements.itemName.value.trim();
        const price = formatInput(form.elements.itemPrice.value);

        const people = [
          ...form.querySelectorAll('input[name="itemPeople"]:checked')
        ].map(input => Number(input.value));

        if (!name || price <= 0 || !people.length) {
          alert("Isi nama menu, harga, dan pilih minimal satu pemesan.");
          return;
        }

        items.push({
          id: Date.now() + Math.random(),
          name,
          price,
          people
        });

        render();
      });

    container.onclick = async event => {
      const button = event.target.closest("button");

      if (!button || !container.contains(button)) return;

      const action = button.dataset.action;
      const id = Number(button.dataset.id);

      if (button.dataset.ocrAction) {
        handleOCRAction(button);
        return;
      }

      if (action === "remove-person") {
        participants = participants.filter(person => person.id !== id);

        items = items.map(item => ({
          ...item,
          people: item.people.filter(personId => personId !== id)
        }));

        render();
        return;
      }

      if (action === "remove-item") {
        items = items.filter(item => item.id !== id);
        render();
        return;
      }

      if (button.id === "show-message") {
        const card = container.querySelector("#message-card");

        card.hidden = false;
        updateMessage();

        card.scrollIntoView({
          behavior: "smooth",
          block: "start"
        });
      }

      if (button.id === "copy-message") {
        const message = createMessage();

        try {
          await navigator.clipboard.writeText(message);

          container.querySelector("#copy-feedback").textContent =
            "✓ Pesan berhasil disalin!";
        } catch {
          const textarea = container.querySelector("#bill-preview");

          textarea.focus();
          textarea.select();

          container.querySelector("#copy-feedback").textContent =
            "Silakan salin teks secara manual dengan Ctrl + C.";
        }
      }

      if (button.id === "share-whatsapp") {
        const message = createMessage();

        window.open(
          `https://wa.me/?text=${encodeURIComponent(message)}`,
          "_blank",
          "noopener,noreferrer"
        );
      }
    };

    const currencyFields = [
      ["itemPrice", null],
      ["delivery-input", "delivery"],
      ["service-input", "service"],
      ["tax-input", "tax"],
      ["discount-input", "discount"]
    ];

    currencyFields.forEach(([field, stateKey]) => {
      const input = field === "itemPrice"
        ? container.querySelector('[name="itemPrice"]')
        : container.querySelector(`#${field}`);

      if (!input) return;

      bindRupiahInput(input, value => {
        if (stateKey === "delivery") delivery = value;
        if (stateKey === "service") service = value;
        if (stateKey === "tax") tax = value;
        if (stateKey === "discount") discount = value;
      });

      if (stateKey) {
        input.addEventListener("change", () => render());
      }
    });

    ["bill-name", "payment-account"].forEach(id => {
      const input = container.querySelector(`#${id}`);
      input.addEventListener("input", updateMessage);
    });

    const ocrPanel = container.querySelector("#ocr-import-review");

    if (ocrPanel) {
      const handleOCRInput = event => {
        const target = event.target;

        if (!(target instanceof HTMLElement)) return;

        const row = target.closest("[data-ocr-row]");
        if (!row) return;

        syncOCRReviewFromDOM();

        const index = Number(row.dataset.ocrRow);
        const item = ocrReview?.draft[index];

        if (!item) return;

        const totalElement =
          row.querySelector(`[data-ocr-total="${index}"]`);

        if (totalElement) {
          totalElement.textContent =
            rupiah(calculateDraftTotal(item));
        }

        if (ocrReview.feedback) {
          ocrReview.feedback = "";

          const feedback =
            ocrPanel.querySelector("#ocr-import-feedback");

          if (feedback) feedback.textContent = "";
        }
      };

      ocrPanel.addEventListener("input", handleOCRInput);
      ocrPanel.addEventListener("change", handleOCRInput);

      ocrPanel.querySelectorAll(
        '[data-ocr-field="unitPrice"], [data-ocr-field="discount"]'
      ).forEach(input => bindRupiahInput(input));
    }
  };

  const updateMessage = () => {
    const preview = container.querySelector("#bill-preview");

    if (preview) {
      preview.value = createMessage();
    }
  };

  const rerenderWithoutOCRSync = () => {
    container.querySelector("#ocr-import-review")?.remove();
    render();
  };

  const setOCRFeedback = (text) => {
    if (!ocrReview) return;

    ocrReview.feedback = text;

    const feedback =
      container.querySelector("#ocr-import-feedback");

    if (feedback) feedback.textContent = text;
  };

  const handleOCRAction = (button) => {
    if (!ocrReview) return;

    const action = button.dataset.ocrAction;

    syncOCRReviewFromDOM();

    if (action === "dismiss") {
      ocrReview = null;
      rerenderWithoutOCRSync();
      return;
    }

    if (action === "remove") {
      const index = Number(button.dataset.ocrIndex);

      if (
        !Number.isInteger(index) ||
        index < 0 ||
        index >= ocrReview.draft.length
      ) {
        return;
      }

      ocrReview.draft.splice(index, 1);
      ocrReview.feedback = "";

      rerenderWithoutOCRSync();
      return;
    }

    if (action !== "import") return;

    const included = ocrReview.draft.filter(item => item.include);

    if (!included.length) {
      setOCRFeedback(
        "Pilih minimal satu item untuk ditambahkan ke Split Bill."
      );
      return;
    }

    const importedItems = [];
    let invalid = false;

    included.forEach(item => {
      const name = String(item.name || "").trim().slice(0, 80);
      const quantity = Number(item.quantity);
      const unitPrice = parseRupiahInput(item.unitPrice);
      const itemDiscount = parseRupiahInput(item.discount);

      const people = item.people.filter(personId =>
        participants.some(person => person.id === personId)
      );

      const price = Math.max(
        0,
        Math.round(quantity * unitPrice) - itemDiscount
      );

      if (
        !name ||
        !Number.isFinite(quantity) ||
        quantity <= 0 ||
        unitPrice <= 0 ||
        price <= 0 ||
        !people.length
      ) {
        invalid = true;
        return;
      }

      importedItems.push({
        id: Date.now() + Math.random(),
        name,
        price,
        people
      });
    });

    if (invalid) {
      setOCRFeedback(
        "Periksa kembali nama, jumlah, harga, diskon, dan pemesan untuk setiap item yang dicentang."
      );
      return;
    }

    if (!importedItems.length) {
      setOCRFeedback(
        "Tidak ada menu yang dipilih untuk ditambahkan."
      );
      return;
    }

    items.push(...importedItems);
    ocrReview = null;

    rerenderWithoutOCRSync();

    container.scrollIntoView({
      behavior: "smooth",
      block: "start"
    });
  };

  const importOCRText = async (text, ocrMeta = {}) => {
    const rawText = String(text == null ? "" : text);
    const safeOcrMeta =
      ocrMeta && typeof ocrMeta === "object" ? ocrMeta : {};

    let receipt = null;
    let parseSource = "local";

    if (rawText.trim()) {
      try {
        receipt = await parseReceiptRemote(rawText, safeOcrMeta);
        parseSource = "backend";
      } catch (error) {
        console.warn(
          "Parser struk backend tidak tersedia, memakai parser lokal:",
          error?.message || error
        );
      }
    }

    if (!receipt) {
      receipt = parseReceiptText(rawText, { ocr: safeOcrMeta });
    }

    ocrReview = {
      receipt,
      rawText,
      parseSource,

      draft: receipt.items.map((item, index) => ({
        key: `${Date.now()}-${index}`,
        include: true,
        name: item.name,
        quantity: item.quantity,
        unitPrice: item.unit_price,
        discount: item.discount || 0,
        people: [],
        confidence: item.confidence,
        needsReview: Boolean(item.needs_review),
        raw: item.raw || "",
        alternatives: item.alternatives || []
      })),

      feedback: ""
    };

    container.querySelector("#ocr-import-review")?.remove();

    render();

    container
      .querySelector("#ocr-import-review")
      ?.scrollIntoView({
        behavior: "smooth",
        block: "start"
      });

    return {
      count: ocrReview.draft.length,
      receipt,
      source: parseSource
    };
  };

  render();

  return {
    importOCRText
  };
}
