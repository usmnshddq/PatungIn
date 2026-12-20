/*
 * PatungIn receipt parser
 * -----------------------
 * Pure JavaScript, shared by the browser and the Cloudflare Worker.
 *
 * Pipeline:
 *   1. Normalize OCR text
 *   2. Classify lines (metadata / summary / item candidates)
 *   3. Detect summary block and metadata
 *   4. Pair item names with prices (including two-line layouts)
 *   5. Validate totals against the receipt summary
 *   6. Return a structured receipt with review flags
 *
 * The parser intentionally never invents an item from a line that only looks
 * like metadata. It is conservative: uncertain values become null and the
 * receipt is marked as needing review.
 */

const MONTHS = {
  jan: 1,
  januari: 1,
  january: 1,
  feb: 2,
  februari: 2,
  february: 2,
  mar: 3,
  maret: 3,
  march: 3,
  apr: 4,
  april: 4,
  mei: 5,
  may: 5,
  jun: 6,
  juni: 6,
  june: 6,
  jul: 7,
  juli: 7,
  july: 7,
  agu: 8,
  agt: 8,
  agustus: 8,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  okt: 10,
  oktober: 10,
  oct: 10,
  october: 10,
  nov: 11,
  november: 11,
  des: 12,
  desember: 12,
  dec: 12,
  december: 12
};

const MONEY_DIGIT = '[0-9OoIlSBZzGg]';
const MONEY_PATTERN =
  `(?:rp\\.?\\s*)?\\(?-?(?:${MONEY_DIGIT}{1,3}(?:[.,\\s]${MONEY_DIGIT}{3})+|${MONEY_DIGIT}+)(?:[.,]${MONEY_DIGIT}{1,2})?\\)?(?:\\s*,-)?`;

const MONEY_GLOBAL_RE = new RegExp(MONEY_PATTERN, 'gi');

const MONEY_AT_END_RE = new RegExp(
  `(?:^|[\\s:：=])((?:rp\\.?\\s*)?\\(?-?(?:${MONEY_DIGIT}{1,3}(?:[.,\\s]${MONEY_DIGIT}{3})+|${MONEY_DIGIT}+)(?:[.,]${MONEY_DIGIT}{1,2})?\\)?(?:\\s*,-)?)\\s*$`,
  'i'
);

const SEPARATOR_RE = /^[\s\-=_*~#.+•·|]{3,}$/;

const DATE_TEXT_RE = new RegExp(
  [
    '\\b\\d{4}[\\/\\-.]\\d{1,2}[\\/\\-.]\\d{1,2}\\b',
    '\\b\\d{1,2}[\\/\\-.]\\d{1,2}[\\/\\-.]\\d{2,4}\\b',
    '\\b\\d{1,2}\\s+(?:jan(?:uari|uary)?|feb(?:ruari|ruary)?|mar(?:et|ch)?|apr(?:il)?|mei|may|jun(?:i|e)?|jul(?:i|y)?|agu(?:stus)?|agt|aug(?:ust)?|sep(?:t(?:ember)?)?|okt(?:ober)?|oct(?:ober)?|nov(?:ember)?|des(?:ember)?|dec(?:ember)?)\\s+\\d{2,4}\\b',
    '\\b(?:jan(?:uari|uary)?|feb(?:ruari|ruary)?|mar(?:et|ch)?|apr(?:il)?|mei|may|jun(?:i|e)?|jul(?:i|y)?|agu(?:stus)?|agt|aug(?:ust)?|sep(?:t(?:ember)?)?|okt(?:ober)?|oct(?:ober)?|nov(?:ember)?|des(?:ember)?|dec(?:ember)?)\\s+\\d{1,2},?\\s+\\d{2,4}\\b'
  ].join('|'),
  'i'
);

const DATE_LABEL_RE =
  /\b(?:tanggal|tgl|date|waktu|time|jam|pukul|dibayar|printed|print)\b/i;

const TIME_RE = /\b(?:[01]?\d|2[0-3])[:.][0-5]\d(?::[0-5]\d)?(?:\s*[ap]\.?m\.?)?\b/i;

const PHONE_RE =
  /\b(?:telp|tel|telepon|phone|hp|handphone|wa|whatsapp|call|sms|hotline|cs)\b\s*[:.]?\s*((?:\+?62|0)[\d\s().-]{6,}\d)|\b((?:\+?62|0)\d{2,4}[\s-]?\d{3,4}[\s-]?\d{3,5})\b/i;

const ADDRESS_RE = new RegExp(
  [
    '\\b(?:jl|jln|jalan)\\b',
    '\\b(?:no|nomor)\\.?\\s*\\d+',
    '\\b(?:rt|rw)\\s*[./:]?\\s*\\d+',
    '\\b(?:kel|kelurahan|kec|kecamatan|kab|kabupaten|kota|prov|provinsi)\\b',
    '\\b(?:kode\\s*pos|kodepos|postal\\s*code)\\b',
    '\\b(?:blok|ruko|gedung|lantai|lt|unit|suite|komplek|kompleks|perumahan)\\b',
    '\\b(?:street|st\\.|road|rd\\.|avenue|ave\\.|boulevard|blvd\\.)\\b'
  ].join('|'),
  'i'
);

const TRANSACTION_RE = new RegExp(
  [
    '\\b(?:no|nomor|num|number)\\.?\\s*(?:transaksi|trx|invoice|struk|receipt|order|pesanan|ref|referensi)\\b',
    '\\b(?:invoice|inv|trx|transaction|reference|ref)\\b\\s*(?:no|number|#|id)?',
    '\\b(?:kode|code)\\s*(?:transaksi|struk|order|invoice|pesanan)\\b',
    '\\b(?:order|pesanan|struk|receipt)\\s*(?:no|number|#|id)\\b',
    '\\b(?:id|no)\\s*(?:transaksi|order|pesanan)\\b'
  ].join('|'),
  'i'
);

const TRANSACTION_ID_RE =
  /^[A-Z]{2,}[A-Z0-9]*(?:[-\/][A-Z0-9]+)*\d[A-Z0-9\-\/.]*$|^(?:TRX|INV|ORD|REC|STR)[-\/]?[A-Z0-9\-\/]{3,}$/i;

const CASHIER_RE =
  /\b(?:kasir|cashier|server|waiter|waitress|pramusaji|barista|petugas|pelayan)\b\s*[:.]?\s*(.+)$/i;

const TAX_ID_RE = /\b(?:npwp|tax\s*id|pkp|nib|siup)\b/i;

const TABLE_RE =
  /\b(?:meja|table|no\.?\s*meja|dine\s*in|take\s*away|takeaway|bawa\s*pulang|pesanan\s*(?:no|#)|order\s*(?:no|#))\b/i;

const MEMBER_RE =
  /\b(?:member|membership|poin|point|loyalty|saldo|balance|voucher|kupon|coupon)\b/i;

const FOOTER_RE =
  /\b(?:terima\s*kasih|thank\s*you|selamat|sampai\s*jumpa|follow|instagram|facebook|tiktok|website|www\.|@|kritik|saran|hotline|cs|wa\s*:?\s*0|scan\s*(?:qr|qris)|selamat\s*menikmati)\b/i;

const PAYMENT_METHOD_RE =
  /\b(?:tunai|cash|debit|kredit|credit|qris|gopay|go-pay|ovo|dana|shopeepay|shopee\s*pay|transfer|kartu|card|edc|bca|bri|bni|mandiri|permata|cimb|linkaja|jenius)\b/i;

const GENERIC_HEADER_RE =
  /^(?:invoice|struk|nota|receipt|bill|tagihan|order|pesanan|faktur|kwitansi|kasir|cashier|tanggal|date|time|jam|no|nomor|table|meja|member|poin|npwp|tax\s*id)$/i;

/*
 * Structural hint for the top-of-receipt merchant line. This is not a store
 * blacklist; it only helps distinguish a business header from a menu item
 * when both happen to be uppercase.
 */
const MERCHANT_HINT_RE =
  /\b(?:kedai|warung|resto|restoran|rumah\s*makan|rm\b|depot|kantin|cafe|coffee\s*shop|coffeeshop|bakery|toko|mart|market|supermarket|minimarket|food\s*court|foodcourt|bistro|patisserie|laundry|apotek|salon|barbershop)\b/i;

const SUMMARY_EXCLUDE_RE =
  /\b(?:total\s*(?:item|items|qty|quantity|jumlah|pcs|barang|menu)|jumlah\s*(?:item|items|qty|quantity|pcs|barang|menu)|total\s*orang|total\s*pengunjung)\b/i;

const SUMMARY_PATTERNS = [
  {
    key: 'subtotal',
    re: /^(?:sub\s*total|subtotal|sub\s*tot|nilai\s*belanja)\b/i
  },
  {
    key: 'total',
    re: /^(?:grand\s*total|total\s*(?:bayar|pembayaran|tagihan|belanja|akhir|keseluruhan)?|jumlah\s*(?:bayar|tagihan)|amount\s*due|total\s*due|nett?\s*total)\b/i
  },
  {
    key: 'tax',
    re: /^(?:pajak|tax|ppn|pb1|pbb|vat|gst)\b/i
  },
  {
    key: 'service_charge',
    re: /^(?:service\s*charge|service|servis|biaya\s*layanan|biaya\s*servis|layanan|sc|biaya\s*admin|admin\s*fee|packing|kemasan|biaya\s*kemasan)\b/i
  },
  {
    key: 'delivery',
    re: /^(?:ongkir|ongkos\s*kirim|biaya\s*kirim|delivery|shipping|kurir|biaya\s*antar)\b/i
  },
  {
    key: 'discount',
    re: /^(?:diskon|discount|disc|potongan|voucher|promo|hemat)\b/i
  },
  {
    key: 'rounding',
    re: /^(?:pembulatan|rounding|pembulat|adjustment|penyesuaian)\b/i
  },
  {
    key: 'paid',
    re: /^(?:tunai|cash|dibayar|dibayarkan|jumlah\s*dibayar|amount\s*paid|payment|pembayaran|bayar|diterima|received)\b/i
  },
  {
    key: 'change',
    re: /^(?:kembalian|kembali|uang\s*kembali|change)\b/i
  }
];

const STRONG_SUMMARY_KEYS = new Set([
  'subtotal',
  'total',
  'tax',
  'service_charge',
  'delivery',
  'rounding',
  'paid',
  'change'
]);

const PAYMENT_METHODS = [
  ['qris', 'QRIS'],
  ['gopay', 'GoPay'],
  ['go-pay', 'GoPay'],
  ['shopeepay', 'ShopeePay'],
  ['shopee pay', 'ShopeePay'],
  ['ovo', 'OVO'],
  ['dana', 'DANA'],
  ['linkaja', 'LinkAja'],
  ['jenius', 'Jenius'],
  ['debit', 'Debit'],
  ['kredit', 'Kredit'],
  ['credit', 'Kredit'],
  ['transfer', 'Transfer'],
  ['tunai', 'Tunai'],
  ['cash', 'Tunai'],
  ['bca', 'BCA'],
  ['bri', 'BRI'],
  ['bni', 'BNI'],
  ['mandiri', 'Mandiri'],
  ['permata', 'Permata'],
  ['cimb', 'CIMB']
];

function cleanText(value) {
  return String(value == null ? '' : value)
    .normalize('NFKC')
    .replace(/\r\n?/g, '\n')
    .replace(/[\u00A0\u2007\u202F]/g, ' ')
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/[–—−]/g, '-')
    .replace(/\t/g, '  ');
}

function normalizeLine(value) {
  return cleanText(value)
    .replace(/[ \t]+/g, ' ')
    .replace(/\s+([,.;:])/g, '$1')
    .trim();
}

function digitsOnly(value) {
  return String(value).replace(/\D/g, '');
}

function parseMoneyString(value) {
  if (value == null) return null;

  let raw = cleanText(value).trim();
  if (!raw) return null;

  let negative = false;

  if (/^\(.*\)$/.test(raw)) {
    negative = true;
    raw = raw.slice(1, -1);
  }

  raw = raw
    .replace(/\b(?:rp|idr)\b\.?/gi, '')
    .replace(/^rp\.?/i, '')
    .replace(/\s*,-$/, '')
    .replace(/[)（）]/g, '')
    .trim();

  if (/^[-–—]/.test(raw)) {
    negative = true;
    raw = raw.replace(/^[-–—]\s*/, '');
  }

  // Repair the most common OCR confusions, but only when the token is
  // overwhelmingly numeric. This must never rewrite an item name.
  const letters = raw.replace(/[^A-Za-z]/g, '');
  if (letters && /^[0-9OoIlSBZzGg.,\s-]+$/.test(raw)) {
    raw = raw
      .replace(/[Oo]/g, '0')
      .replace(/[Il|]/g, '1')
      .replace(/[S]/g, '5')
      .replace(/[B]/g, '8')
      .replace(/[Zz]/g, '2')
      .replace(/[Gg]/g, '6');
  }

  raw = raw.replace(/\s+/g, '');
  if (!/^[0-9.,]+$/.test(raw)) return null;

  const hasDot = raw.includes('.');
  const hasComma = raw.includes(',');
  let normalized = raw;

  if (hasDot && hasComma) {
    const lastDot = raw.lastIndexOf('.');
    const lastComma = raw.lastIndexOf(',');
    const decimalSeparator = lastDot > lastComma ? '.' : ',';
    const decimalIndex = Math.max(lastDot, lastComma);
    const decimals = raw.slice(decimalIndex + 1).replace(/\D/g, '');

    if (decimals.length > 0 && decimals.length <= 2) {
      const integerPart = raw.slice(0, decimalIndex).replace(/[.,]/g, '');
      normalized = `${integerPart}.${decimals}`;
    } else {
      normalized = raw.replace(/[.,]/g, '');
    }
  } else if (hasDot || hasComma) {
    const separator = hasDot ? '.' : ',';
    const parts = raw.split(separator);

    if (parts.length > 2) {
      normalized = parts.join('');
    } else {
      const [left, right = ''] = parts;

      if (right.length === 3 && left.length > 0) {
        // 18.000 / 18,000 -> thousands separator
        normalized = left + right;
      } else if (right.length > 3) {
        normalized = left + right;
      } else if (right.length > 0) {
        // 18,5 / 18.00 -> decimal
        normalized = `${left}.${right}`;
      } else {
        normalized = left;
      }
    }
  }

  const number = Number(normalized);
  if (!Number.isFinite(number)) return null;

  return Math.round(negative ? -number : number);
}

function tokenAround(text, start, end) {
  let left = start;
  while (left > 0 && !/\s/.test(text[left - 1])) left -= 1;

  let right = end;
  while (right < text.length && !/\s/.test(text[right])) right += 1;

  return text.slice(left, right);
}

function isStandaloneMoneyMatch(text, match) {
  const token = tokenAround(text, match.index, match.index + match[0].length);
  if (!token) return false;

  // Reject tokens that are part of dates, phone numbers, transaction IDs,
  // NPWP numbers, etc.
  if (/[\/:]/.test(token)) return false;

  const hyphenIndexes = [];
  for (let i = 0; i < token.length; i += 1) {
    if (token[i] === '-') hyphenIndexes.push(i);
  }

  // A single leading/trailing hyphen is a minus/trailing marker. An internal
  // hyphen is almost always an ID or phone number.
  if (hyphenIndexes.some(index => index > 0 && index < token.length - 1)) {
    return false;
  }

  const withoutCurrency = token
    .replace(/rp\.?/gi, '')
    .replace(/idr/gi, '')
    .replace(/[()\s,.\-]/g, '');

  // Allow the OCR confusions that parseMoneyString can repair, but never
  // accept arbitrary words (TRX, NPWP, Jl, etc.).
  if (!/^\d+$/.test(withoutCurrency)) {
    const hasDigit = /\d/.test(withoutCurrency);
    const onlyConfusables = /^[0-9OoIlSBZzGg]+$/.test(withoutCurrency);
    if (!hasDigit || !onlyConfusables) return false;
  }

  return true;
}

function extractMoneyTokens(text) {
  const source = String(text || '');
  const tokens = [];

  MONEY_GLOBAL_RE.lastIndex = 0;
  let match;

  while ((match = MONEY_GLOBAL_RE.exec(source)) !== null) {
    const raw = match[0];

    if (!isStandaloneMoneyMatch(source, match)) continue;

    const amount = parseMoneyString(raw);
    if (amount == null) continue;

    const hasCurrency = /rp|idr/i.test(raw);
    const hasSeparator = /[.,]/.test(raw.replace(/^rp\.?/i, ''));

    tokens.push({
      raw,
      amount,
      index: match.index,
      end: match.index + raw.length,
      hasCurrency,
      hasSeparator,
      abs: Math.abs(amount)
    });
  }

  return tokens;
}

function isPlausiblePriceToken(token, { allowSmall = false } = {}) {
  if (!token || !Number.isFinite(token.amount)) return false;
  if (token.abs === 0) return false;

  if (token.hasCurrency) return true;
  if (allowSmall) return token.abs >= 1;
  return token.abs >= 100;
}

function extractMoneyAtEnd(text) {
  const source = String(text || '');
  const match = source.match(MONEY_AT_END_RE);

  if (!match) return null;

  const raw = match[1];
  const index = match.index + match[0].lastIndexOf(raw);
  const amount = parseMoneyString(raw);

  if (amount == null) return null;

  const before = source.slice(0, index).trim();

  return {
    raw,
    amount,
    index,
    end: index + raw.length,
    namePart: before.replace(/[\s:：=]+$/, '').trim(),
    hasCurrency: /rp|idr/i.test(raw),
    hasSeparator: /[.,]/.test(raw.replace(/^rp\.?/i, '')),
    abs: Math.abs(amount)
  };
}

function parseQuantity(rawValue) {
  if (rawValue == null) return null;

  const value = String(rawValue).replace(',', '.').replace(/[^\d.]/g, '');
  if (!value) return null;

  const number = Number(value);
  if (!Number.isFinite(number) || number <= 0 || number > 999) return null;

  return Math.round(number * 1000) / 1000;
}

function extractQuantity(text) {
  const source = String(text || '');

  const patterns = [
    {
      re: /\b(?:qty|quantity|jumlah)\s*[:.]?\s*(\d+(?:[.,]\d+)?)\b/i,
      unitPrice: false
    },
    {
      re: /\b(\d+(?:[.,]\d+)?)\s*(?:pcs|pc|buah|biji|item|items|unit|porsi|gelas|botol|paket|box|bungkus)\b/i,
      unitPrice: false
    },
    {
      re: /\b(\d+(?:[.,]\d+)?)\s*[xX×*]\s*(?=\d|\b)/,
      unitPrice: true
    },
    {
      re: /\b[xX×*]\s*(\d+(?:[.,]\d+)?)\b/,
      unitPrice: false
    },
    {
      re: /\b(\d+(?:[.,]\d+)?)\s*@\s*/,
      unitPrice: true
    },
    {
      re: /@\s*(\d+(?:[.,]\d+)?)\b/,
      unitPrice: true
    },
    {
      re: /\s(\d{1,2})\s*$/,
      unitPrice: false,
      minQuantity: 2
    },
    {
      re: /^\s*(\d{1,2})\s+(?=[A-Za-z])/,
      unitPrice: false
    }
  ];

  for (const pattern of patterns) {
    const match = source.match(pattern.re);
    if (!match) continue;

    const quantity = parseQuantity(match[1]);
    if (!quantity) continue;
    if (pattern.minQuantity && quantity < pattern.minQuantity) continue;

    return {
      quantity,
      unitPrice: pattern.unitPrice,
      raw: match[0],
      index: match.index,
      end: match.index + match[0].length
    };
  }

  return null;
}

function removeQuantityExpressions(text) {
  return String(text || '')
    .replace(/\b(?:qty|quantity|jumlah)\s*[:.]?\s*\d+(?:[.,]\d+)?\b/gi, ' ')
    .replace(/\b\d+(?:[.,]\d+)?\s*(?:pcs|pc|buah|biji|item|items|unit|porsi|gelas|botol|paket|box|bungkus)\b/gi, ' ')
    .replace(/\b\d+(?:[.,]\d+)?\s*[xX×*]\s*/g, ' ')
    .replace(/\b[xX×*]\s*\d+(?:[.,]\d+)?\b/g, ' ')
    .replace(/\b\d+(?:[.,]\d+)?\s*@\s*/g, ' ')
    .replace(/@\s*\d+(?:[.,]\d+)?\b/g, ' ');
}

function cleanItemName(value, moneyTokens = [], nameQuantity = null) {
  let name = normalizeLine(value);

  if (nameQuantity && typeof nameQuantity.index === 'number') {
    const before = name.slice(0, nameQuantity.index);
    const after = name.slice(nameQuantity.end);
    name = `${before} ${after}`;
  }

  // Remove price tokens that were captured as part of the name.
  for (const token of moneyTokens) {
    if (token.raw) {
      name = name.replace(token.raw, ' ');
    }
  }

  name = name
    .replace(/\b(?:rp|idr)\b\.?/gi, ' ')
    .replace(/^\s*(?:\d{1,3}[.)]|[A-Z]\d{1,3}[.)])\s+/i, ' ')
    .replace(/^\s*[\d]+[.)]\s+/, ' ');

  name = removeQuantityExpressions(name)
    .replace(/^[\s*•·\-–—|]+/, ' ')
    .replace(/[\s:|*.,\-]+$/, ' ')
    .replace(/[|¦]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  return name.slice(0, 100);
}

function parseReceiptDate(value) {
  const text = normalizeLine(value);
  if (!text) return null;

  const monthNameMap = MONTHS;
  const monthPattern =
    'jan(?:uari|uary)?|feb(?:ruari|ruary)?|mar(?:et|ch)?|apr(?:il)?|mei|may|jun(?:i|e)?|jul(?:i|y)?|agu(?:stus)?|agt|aug(?:ust)?|sep(?:t(?:ember)?)?|okt(?:ober)?|oct(?:ober)?|nov(?:ember)?|des(?:ember)?|dec(?:ember)?';

  function makeIso(year, month, day) {
    let fullYear = Number(year);
    if (fullYear < 100) fullYear += 2000;

    const m = Number(month);
    const d = Number(day);

    if (!fullYear || !m || !d) return null;
    if (m < 1 || m > 12) return null;
    if (d < 1 || d > 31) return null;

    const date = new Date(Date.UTC(fullYear, m - 1, d));
    if (
      date.getUTCFullYear() !== fullYear ||
      date.getUTCMonth() !== m - 1 ||
      date.getUTCDate() !== d
    ) {
      return null;
    }

    return `${String(fullYear).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  }

  let match = text.match(/\b(\d{4})[\/\-.](\d{1,2})[\/\-.](\d{1,2})\b/);
  if (match) return makeIso(match[1], match[2], match[3]);

  match = text.match(/\b(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})\b/);
  if (match) {
    const first = Number(match[1]);
    const second = Number(match[2]);
    const year = match[3];

    // Indonesian receipts normally use dd/mm/yyyy. If the first number
    // cannot be a day, fall back to mm/dd/yyyy.
    if (first > 12 && second <= 12) {
      return makeIso(year, second, first);
    }

    if (second > 12 && first <= 12) {
      return makeIso(year, first, second);
    }

    return makeIso(year, second, first);
  }

  match = text.match(
    new RegExp(`\\b(\\d{1,2})\\s+(${monthPattern})\\s+(\\d{2,4})\\b`, 'i')
  );
  if (match) {
    const month = monthNameMap[match[2].toLowerCase()];
    if (month) return makeIso(match[3], month, match[1]);
  }

  match = text.match(
    new RegExp(`\\b(${monthPattern})\\s+(\\d{1,2}),?\\s+(\\d{2,4})\\b`, 'i')
  );
  if (match) {
    const month = monthNameMap[match[1].toLowerCase()];
    if (month) return makeIso(match[3], month, match[2]);
  }

  return null;
}

function parseReceiptTime(value) {
  const text = normalizeLine(value);
  if (!text) return null;

  const match = text.match(/\b([01]?\d|2[0-3])[:.]([0-5]\d)(?::([0-5]\d))?\s*([ap]\.?m\.?)?\b/i);
  if (!match) return null;

  let hour = Number(match[1]);
  const minute = Number(match[2]);
  const second = match[3] ? Number(match[3]) : null;
  const meridiem = match[4] ? match[4].replace(/\./g, '').toLowerCase() : '';

  if (meridiem === 'pm' && hour < 12) hour += 12;
  if (meridiem === 'am' && hour === 12) hour = 0;

  if (hour < 0 || hour > 23) return null;

  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}${second != null ? `:${String(second).padStart(2, '0')}` : ''}`;
}

function detectSummaryKey(text) {
  const line = normalizeLine(text);
  if (!line) return null;
  if (SUMMARY_EXCLUDE_RE.test(line)) return null;
  if (TAX_ID_RE.test(line)) return null;

  for (const pattern of SUMMARY_PATTERNS) {
    if (pattern.re.test(line)) {
      return pattern.key;
    }
  }

  return null;
}

function isStrongSummaryLine(text) {
  const key = detectSummaryKey(text);
  return key && STRONG_SUMMARY_KEYS.has(key) ? key : null;
}

function detectMetadataType(text) {
  const line = normalizeLine(text);
  if (!line) return null;

  if (TAX_ID_RE.test(line)) return 'tax_id';
  if (DATE_TEXT_RE.test(line) && (DATE_LABEL_RE.test(line) || !extractMoneyTokens(line).some(token => isPlausiblePriceToken(token)))) {
    return 'date';
  }
  if (TIME_RE.test(line) && (DATE_LABEL_RE.test(line) || !extractMoneyTokens(line).some(token => isPlausiblePriceToken(token)))) {
    return 'time';
  }
  if (MEMBER_RE.test(line) && !extractMoneyTokens(line).some(token => isPlausiblePriceToken(token))) {
    return 'member';
  }
  if (PHONE_RE.test(line)) return 'phone';
  if (TRANSACTION_RE.test(line) || TRANSACTION_ID_RE.test(line)) return 'transaction';
  if (CASHIER_RE.test(line)) return 'cashier';
  if (ADDRESS_RE.test(line)) return 'address';
  if (TABLE_RE.test(line)) return 'table';
  if (FOOTER_RE.test(line) && !extractMoneyTokens(line).some(token => isPlausiblePriceToken(token))) {
    return 'footer';
  }
  if (GENERIC_HEADER_RE.test(line)) return 'header';
  if (!/[A-Za-z]/.test(line) && /^\d{8,}$/.test(line.replace(/[\s.-]/g, ''))) {
    return 'id_number';
  }
  if (/^(?:19|20)\d{2}$/.test(line)) return 'year';

  return null;
}

function isPriceOnlyLine(text, moneyTokens) {
  if (!moneyTokens.length) return false;

  let remainder = normalizeLine(text);
  for (const token of moneyTokens) {
    remainder = remainder.replace(token.raw, ' ');
  }

  remainder = remainder
    .replace(/\b(?:rp|idr)\b\.?/gi, ' ')
    .replace(/[()\s,.\-:;|]+/g, ' ')
    .trim();

  return remainder.length === 0;
}

function isNameOnlyLine(text, moneyTokens, summaryKey, metadataType) {
  if (moneyTokens.some(token => isPlausiblePriceToken(token))) return false;
  if (summaryKey) return false;
  if (metadataType && metadataType !== 'header') return false;
  if (SEPARATOR_RE.test(text)) return false;
  if (!/[A-Za-z]/.test(text)) return false;
  if (text.length < 2) return false;

  return true;
}

function isHeaderLikeLine(lineInfo, nextLineInfo) {
  if (!lineInfo) return false;
  if (lineInfo.index > 2) return false;
  if (lineInfo.metadataType) return true;
  if (lineInfo.summaryKey) return true;
  if (lineInfo.moneyTokens.some(token => isPlausiblePriceToken(token))) return false;

  const letters = lineInfo.text.replace(/[^A-Za-z]/g, '');
  if (!letters) return false;

  if (lineInfo.index === 0 && MERCHANT_HINT_RE.test(lineInfo.text)) {
    return true;
  }

  const uppercaseRatio =
    letters.split('').filter(char => char === char.toUpperCase()).length /
    letters.length;

  if (uppercaseRatio < 0.8) return false;

  const nextLetters = nextLineInfo
    ? nextLineInfo.text.replace(/[^A-Za-z]/g, '')
    : '';

  if (!nextLetters) return true;

  const nextUppercaseRatio =
    nextLetters.split('').filter(char => char === char.toUpperCase()).length /
    nextLetters.length;

  // A top-of-receipt uppercase line followed by a title-case line is almost
  // always the merchant name, not the first half of an item name.
  return nextUppercaseRatio < 0.8;
}

function looksLikeMerchantHeader(lineInfo) {
  if (!lineInfo) return false;
  if (lineInfo.index > 2) return false;
  if (lineInfo.moneyTokens.length) return false;
  if (lineInfo.metadataType && lineInfo.metadataType !== 'header') return false;

  const text = lineInfo.text;
  if (!text || !/[A-Za-z]/.test(text)) return false;

  if (MERCHANT_HINT_RE.test(text)) return true;

  const letters = text.replace(/[^A-Za-z]/g, '');
  const uppercaseRatio =
    letters.split('').filter(char => char === char.toUpperCase()).length /
    letters.length;

  return uppercaseRatio >= 0.8 && text.split(/\s+/).length >= 3;
}

function findNextNonEmpty(lines, startIndex) {
  for (let i = startIndex; i < lines.length; i += 1) {
    if (!lines[i].isBlank) return lines[i];
  }
  return null;
}

function collectBackwardNameLines(lines, priceIndex, consumed) {
  const collected = [];
  let index = priceIndex - 1;

  while (index >= 0 && collected.length < 3) {
    const line = lines[index];

    if (line.isBlank) break;
    if (consumed.has(index)) break;
    if (line.summaryKey) break;
    if (line.metadataType && line.metadataType !== 'header') break;
    if (line.moneyTokens.some(token => isPlausiblePriceToken(token))) break;
    if (line.moneyTokens.length > 0) break;

    if (!isNameOnlyLine(line.text, line.moneyTokens, line.summaryKey, line.metadataType)) {
      break;
    }

    collected.unshift(line);
    index -= 1;
  }

  return collected;
}

function extractMerchantAndAddress(headerLines) {
  const merchant = { name: null, address: null, phone: null };
  const candidates = [];

  for (const line of headerLines) {
    if (line.isBlank || SEPARATOR_RE.test(line.text)) continue;
    if (!/[A-Za-z]/.test(line.text)) continue;
    if (line.summaryKey) continue;
    if (line.metadataType && !['header', 'address'].includes(line.metadataType)) {
      continue;
    }

    if (line.metadataType === 'address') {
      candidates.push({ ...line, address: true });
      continue;
    }

    if (GENERIC_HEADER_RE.test(line.text)) continue;
    candidates.push({ ...line, address: false });
  }

  if (!candidates.length) return merchant;

  const first = candidates[0];
  merchant.name = first.text;

  const nameLines = [first.text];
  let addressLines = [];

  for (let i = 1; i < candidates.length; i += 1) {
    const candidate = candidates[i];

    if (candidate.address) {
      addressLines.push(candidate.text);
      continue;
    }

    const previous = candidates[i - 1];
    const bothUpper =
      previous.text === previous.text.toUpperCase() &&
      candidate.text === candidate.text.toUpperCase();

    if (bothUpper && nameLines.length < 2 && !addressLines.length) {
      nameLines.push(candidate.text);
    } else {
      addressLines.push(candidate.text);
    }
  }

  merchant.name = nameLines.join(' ').replace(/\s+/g, ' ').trim();

  if (addressLines.length) {
    merchant.address = addressLines
      .join(', ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  return merchant;
}

function extractTransactionReference(lines) {
  for (const line of lines) {
    const text = line.text;
    const trimmed = text.trim();

    if (!TRANSACTION_RE.test(text) && !TRANSACTION_ID_RE.test(trimmed)) {
      continue;
    }

    if (TRANSACTION_ID_RE.test(trimmed)) {
      return trimmed.replace(/[.,;:]+$/, '');
    }

    let match = text.match(
      /(?:no|nomor|num|number)\.?\s*(?:transaksi|trx|invoice|struk|receipt|order|pesanan|ref|referensi)\s*[:#\-]?\s*([A-Z0-9][A-Z0-9\-\/.]{2,})/i
    );

    if (match) return match[1].replace(/[.,;:]+$/, '');

    match = text.match(
      /(?:invoice|inv|trx|transaction|reference|ref|kode|code|order|pesanan|struk|receipt|id)\s*[:#\-]?\s*([A-Z0-9][A-Z0-9\-\/.]{2,})/i
    );

    if (match) {
      const candidate = match[1].replace(/[.,;:]+$/, '');
      if (/\d/.test(candidate)) return candidate;
    }
  }

  return null;
}

function extractCashier(lines) {
  for (const line of lines) {
    const match = line.text.match(CASHIER_RE);
    if (match) {
      return match[1].replace(/[.,;:]+$/, '').trim();
    }
  }

  return null;
}

function extractPhone(lines) {
  for (const line of lines) {
    const match = line.text.match(PHONE_RE);
    if (match) {
      return (match[1] || match[2] || match[0]).trim();
    }
  }

  return null;
}

function extractPaymentMethod(lines) {
  for (const line of lines) {
    const lower = line.text.toLowerCase();
    for (const [needle, label] of PAYMENT_METHODS) {
      if (lower.includes(needle)) return label;
    }
  }

  return null;
}

function itemConfidence(item, { paired, ambiguous, ocrLineConfidence }) {
  let confidence = 0.9;

  if (item.price_token?.has_currency || item.price_token?.has_separator) {
    confidence += 0.05;
  }

  if (item.quantity > 1) confidence += 0.02;
  if (paired) confidence -= 0.1;
  if (ambiguous) confidence -= 0.15;
  if (item.name.length < 3) confidence -= 0.2;
  if (/\d/.test(item.name)) confidence -= 0.05;

  if (typeof ocrLineConfidence === 'number') {
    if (ocrLineConfidence < 50) confidence -= 0.2;
    else if (ocrLineConfidence < 70) confidence -= 0.1;
  }

  return Math.max(0.3, Math.min(0.99, Number(confidence.toFixed(2))));
}

function makeItem({
  name,
  quantity,
  unitPrice,
  totalPrice,
  discount = 0,
  priceToken,
  priceTokens = [],
  raw,
  lineIndex,
  startLineIndex,
  paired = false,
  ambiguous = false,
  alternatives = [],
  ocrLineConfidence,
  nameQuantity = null
}) {
  const qty = quantity && quantity > 0 ? quantity : 1;
  let total = Number(totalPrice);
  let unit = Number(unitPrice);

  if (!Number.isFinite(total) || total <= 0) {
    if (Number.isFinite(unit) && unit > 0) {
      total = Math.round(unit * qty);
    } else {
      return null;
    }
  }

  if (!Number.isFinite(unit) || unit <= 0) {
    unit = qty > 0 ? total / qty : total;
  }

  unit = Math.round(unit);
  total = Math.round(total);

  if (unit <= 0 || total <= 0) return null;

  const cleanName = cleanItemName(
    name,
    priceTokens.length ? priceTokens : [priceToken].filter(Boolean),
    nameQuantity
  );
  if (!cleanName || cleanName.length < 2) return null;
  if (!/[A-Za-z]/.test(cleanName)) return null;

  const item = {
    name: cleanName,
    quantity: qty,
    unit_price: unit,
    total_price: total,
    discount: Math.max(0, Math.round(Number(discount) || 0)),
    confidence: 0,
    needs_review: false,
    raw: normalizeLine(raw),
    line_index: lineIndex,
    start_line_index: startLineIndex ?? lineIndex,
    alternatives: alternatives
      .filter(alt => alt && Number.isFinite(alt.total_price) && alt.total_price > 0)
      .map(alt => ({
        quantity: alt.quantity || qty,
        unit_price: Math.round(alt.unit_price || alt.total_price / (alt.quantity || qty)),
        total_price: Math.round(alt.total_price)
      })),
    price_token: priceToken
      ? {
          raw: priceToken.raw,
          amount: priceToken.amount,
          has_currency: Boolean(priceToken.hasCurrency),
          has_separator: Boolean(priceToken.hasSeparator)
        }
      : null
  };

  item.net_price = Math.max(0, item.total_price - item.discount);
  item.confidence = itemConfidence(item, {
    paired,
    ambiguous,
    ocrLineConfidence
  });
  item.needs_review = item.confidence < 0.6 || ambiguous;

  return item;
}

function buildItemFromPriceLine(lineInfo, lines, consumed, ocrLineConfidenceMap) {
  const priceTokens = lineInfo.moneyTokens.filter(token =>
    isPlausiblePriceToken(token)
  );

  if (!priceTokens.length) return null;

  const lastToken = priceTokens[priceTokens.length - 1];
  const endMoney = extractMoneyAtEnd(lineInfo.text);

  const namePart = endMoney ? endMoney.namePart : '';

  // If the line has a name, use it. If it is only a price (or quantity +
  // price), walk backwards over contiguous name-only lines.
  const hasNamePart = /[A-Za-z]/.test(namePart);
  let paired = false;
  let collectedNameLines = [];

  if (!hasNamePart) {
    collectedNameLines = collectBackwardNameLines(
      lines,
      lineInfo.index,
      consumed
    );
    paired = collectedNameLines.length > 0;
  }

  if (!hasNamePart && !collectedNameLines.length) return null;

  // A lone top-of-receipt merchant line followed by a price is not a valid
  // item. Without an item name, do not turn the store name into a menu item.
  if (
    !hasNamePart &&
    collectedNameLines.length === 1 &&
    looksLikeMerchantHeader(collectedNameLines[0])
  ) {
    return null;
  }

  let usedNameLines = collectedNameLines;

  // Drop an uppercase merchant header that was accidentally collected as the
  // first line of a multi-line item name.
  if (!hasNamePart && collectedNameLines.length >= 2) {
    const first = collectedNameLines[0];
    const second = collectedNameLines[1];
    if (isHeaderLikeLine(first, second) || looksLikeMerchantHeader(first)) {
      usedNameLines = collectedNameLines.slice(1);
    }
  }

  const nameSource = hasNamePart
    ? namePart
    : usedNameLines.map(line => line.text).join(' ');

  const qtyFromName = extractQuantity(nameSource);
  const qtyFromLine = extractQuantity(lineInfo.text);
  const qtyInfo = qtyFromName || qtyFromLine;

  let quantity = qtyInfo ? qtyInfo.quantity : 1;
  let unitPrice = null;
  let totalPrice = null;
  let ambiguous = false;
  const alternatives = [];

  if (priceTokens.length >= 2) {
    const first = priceTokens[0];
    const second = priceTokens[priceTokens.length - 1];

    if (second.abs >= first.abs) {
      unitPrice = first.abs;
      totalPrice = second.abs;

      if (quantity > 1 && Math.abs(quantity * unitPrice - totalPrice) > 2) {
        const derived = totalPrice / quantity;
        if (Number.isInteger(derived)) {
          unitPrice = derived;
        }
      } else if (quantity === 1 && totalPrice !== unitPrice) {
        const derived = totalPrice / unitPrice;
        if (Number.isInteger(derived) && derived > 1 && derived <= 99) {
          quantity = derived;
        }
      }
    } else {
      unitPrice = second.abs;
      totalPrice = second.abs;
      ambiguous = true;
    }
  } else {
    const token = priceTokens[0];

    if (quantity > 1 && qtyFromName?.unitPrice) {
      unitPrice = token.abs;
      totalPrice = Math.round(unitPrice * quantity);
      alternatives.push({
        quantity: 1,
        unit_price: token.abs,
        total_price: token.abs
      });
      ambiguous = true;
    } else if (quantity > 1) {
      totalPrice = token.abs;
      unitPrice = Math.round(totalPrice / quantity);
      alternatives.push({
        quantity,
        unit_price: token.abs,
        total_price: Math.round(token.abs * quantity)
      });
      ambiguous = true;
    } else {
      unitPrice = token.abs;
      totalPrice = token.abs;
    }
  }

  if (!unitPrice || !totalPrice) return null;

  if (totalPrice < unitPrice && priceTokens.length >= 2) {
    ambiguous = true;
  }

  const raw = hasNamePart
    ? lineInfo.text
    : `${nameSource} ${lineInfo.text}`.trim();

  const startLineIndex = usedNameLines.length
    ? usedNameLines[0].index
    : lineInfo.index;

  const item = makeItem({
    name: nameSource,
    quantity,
    unitPrice,
    totalPrice,
    priceToken: lastToken,
    priceTokens,
    raw,
    lineIndex: lineInfo.index,
    startLineIndex,
    paired,
    ambiguous,
    alternatives,
    ocrLineConfidence: ocrLineConfidenceMap.get(normalizeLine(lineInfo.text)),
    nameQuantity: qtyFromName
  });

  if (!item) return null;

  // Consume the name lines that were paired with this price.
  if (paired) {
    for (const nameLine of usedNameLines) consumed.add(nameLine.index);
  }

  return item;
}

function extractSummary(lines, summaryStart) {
  const summary = {
    subtotal: null,
    subtotal_source: null,
    discount: null,
    discount_source: null,
    tax: null,
    tax_source: null,
    service_charge: null,
    service_charge_source: null,
    delivery: null,
    delivery_source: null,
    rounding: null,
    rounding_source: null,
    total: null,
    total_source: null,
    paid: null,
    paid_source: null,
    change: null,
    change_source: null
  };

  const unknownComponents = new Set();

  function apply(key, amount, source) {
    if (key === 'subtotal') {
      summary.subtotal = amount;
      summary.subtotal_source = source;
      return;
    }
    if (key === 'discount') {
      summary.discount = Math.abs(amount);
      summary.discount_source = source;
      return;
    }
    if (key === 'rounding') {
      summary.rounding = amount;
      summary.rounding_source = source;
      return;
    }
    if (key === 'total') {
      summary.total = amount;
      summary.total_source = source;
      return;
    }
    if (key === 'paid') {
      summary.paid = amount;
      summary.paid_source = source;
      return;
    }
    if (key === 'change') {
      summary.change = amount;
      summary.change_source = source;
      return;
    }
    if (key === 'tax') {
      summary.tax = Math.abs(amount);
      summary.tax_source = source;
      return;
    }
    if (key === 'service_charge') {
      summary.service_charge = Math.abs(amount);
      summary.service_charge_source = source;
      return;
    }
    if (key === 'delivery') {
      summary.delivery = Math.abs(amount);
      summary.delivery_source = source;
      return;
    }
  }

  for (let i = summaryStart; i < lines.length; i += 1) {
    const line = lines[i];
    if (line.isBlank || SEPARATOR_RE.test(line.text)) continue;

    const key = line.summaryKey || detectSummaryKey(line.text);
    if (!key) continue;

    const moneyTokens = line.moneyTokens.filter(token =>
      isPlausiblePriceToken(token, { allowSmall: true })
    );

    let amountToken = moneyTokens.length
      ? moneyTokens[moneyTokens.length - 1]
      : null;

    if (!amountToken) {
      const next = findNextNonEmpty(lines, i + 1);
      if (next) {
        const nextTokens = next.moneyTokens.filter(token =>
          isPlausiblePriceToken(token, { allowSmall: true })
        );
        if (nextTokens.length) {
          amountToken = nextTokens[nextTokens.length - 1];
        }
      }
    }

    if (!amountToken) {
      if (STRONG_SUMMARY_KEYS.has(key)) {
        unknownComponents.add(key);
      }
      continue;
    }

    apply(key, amountToken.amount, 'receipt');
  }

  summary.unknown_components = [...unknownComponents];
  return summary;
}

function chooseAlternativeInterpretation(items, summary) {
  const ambiguousItems = items.filter(
    item => item.alternatives && item.alternatives.length > 0
  );

  if (!ambiguousItems.length) return false;

  const target = summary.subtotal != null
    ? summary.subtotal
    : summary.total != null &&
        summary.tax == null &&
        summary.service_charge == null &&
        summary.delivery == null &&
        summary.discount == null &&
        summary.rounding == null
      ? summary.total
      : null;

  if (target == null) return false;

  const fixedItems = items.filter(item => !ambiguousItems.includes(item));

  const scoreFor = selection => {
    const all = [...fixedItems, ...selection];
    const gross = all.reduce((sum, item) => sum + item.total_price, 0);
    const net = all.reduce((sum, item) => sum + item.net_price, 0);
    return Math.min(Math.abs(gross - target), Math.abs(net - target));
  };

  const defaultScore = scoreFor(ambiguousItems);

  let best = ambiguousItems.map(item => item);
  let bestScore = defaultScore;

  const maxCombinations = 2 ** Math.min(ambiguousItems.length, 8);

  for (let mask = 0; mask < maxCombinations; mask += 1) {
    const selection = ambiguousItems.map((item, index) => {
      if ((mask & (1 << index)) === 0) return item;

      const alternative = item.alternatives[0];
      return {
        ...item,
        quantity: alternative.quantity,
        unit_price: alternative.unit_price,
        total_price: alternative.total_price,
        net_price: Math.max(0, alternative.total_price - item.discount)
      };
    });

    const score = scoreFor(selection);
    if (score < bestScore) {
      bestScore = score;
      best = selection;
    }
  }

  if (bestScore >= defaultScore) return false;

  let changed = false;

  for (let i = 0; i < ambiguousItems.length; i += 1) {
    const original = ambiguousItems[i];
    const chosen = best[i];

    if (
      chosen.total_price !== original.total_price ||
      chosen.quantity !== original.quantity ||
      chosen.unit_price !== original.unit_price
    ) {
      original.quantity = chosen.quantity;
      original.unit_price = chosen.unit_price;
      original.total_price = chosen.total_price;
      original.net_price = Math.max(0, chosen.total_price - original.discount);
      original.needs_review = true;
      original.interpretation_adjusted = true;
      changed = true;
    }
  }

  return changed;
}

function validateReceipt(receipt) {
  const warnings = [...receipt.warnings];
  const { items, summary, merchant } = receipt;

  const gross = items.reduce((sum, item) => sum + item.total_price, 0);
  const net = items.reduce((sum, item) => sum + item.net_price, 0);
  const itemDiscount = items.reduce((sum, item) => sum + item.discount, 0);

  if (!items.length) {
    warnings.push(
      'Tidak ada item pembelian yang terdeteksi. Periksa kembali foto atau teks struk.'
    );
  }

  if (items.length && gross <= 0) {
    warnings.push('Total harga item tidak valid. Periksa kembali hasil pembacaan.');
  }

  if (summary.subtotal != null) {
    const tolerance = Math.max(2, Math.round(summary.subtotal * 0.01));
    const diffGross = Math.abs(gross - summary.subtotal);
    const diffNet = Math.abs(net - summary.subtotal);

    if (Math.min(diffGross, diffNet) > tolerance) {
      warnings.push(
        'Jumlah harga item tidak sama dengan subtotal struk. Periksa item yang mungkin salah terbaca.'
      );
    }

    summary.subtotal_matches = diffNet <= diffGross ? 'net' : 'gross';
  }

  if (summary.total != null) {
    const tolerance = Math.max(2, Math.round(summary.total * 0.01));
    let expected = null;

    if (summary.subtotal != null) {
      expected =
        summary.subtotal +
        (summary.tax || 0) +
        (summary.service_charge || 0) +
        (summary.delivery || 0) -
        (summary.discount || 0) +
        (summary.rounding || 0);
    } else if (items.length) {
      expected =
        net +
        (summary.tax || 0) +
        (summary.service_charge || 0) +
        (summary.delivery || 0) -
        (summary.discount || 0) +
        (summary.rounding || 0);
    }

    if (expected != null && Math.abs(expected - summary.total) > tolerance) {
      warnings.push(
        'Total pembayaran tidak sama dengan subtotal + pajak + biaya layanan - diskon. Periksa ringkasan struk.'
      );
    }

    if (summary.total < net && !summary.discount) {
      warnings.push(
        'Total pembayaran lebih kecil dari jumlah item. Periksa kembali harga item.'
      );
    }
  }

  if (summary.paid != null && summary.total != null) {
    const tolerance = Math.max(2, Math.round(summary.total * 0.01));

    if (summary.paid < summary.total) {
      warnings.push('Jumlah pembayaran lebih kecil dari total tagihan.');
    }

    if (
      summary.change != null &&
      Math.abs(summary.paid - summary.total - summary.change) > tolerance
    ) {
      warnings.push('Kembalian tidak sesuai dengan jumlah bayar dan total.');
    }
  }

  if (itemDiscount > 0 && summary.discount == null) {
    receipt.summary.item_discount = itemDiscount;
  }

  if (merchant.name) {
    const merchantName = merchant.name.toLowerCase();
    const filtered = items.filter(item => {
      const name = item.name.toLowerCase();
      if (name === merchantName) {
        warnings.push(
          `Baris "${item.name}" terlihat seperti nama toko dan tidak dimasukkan sebagai item.`
        );
        return false;
      }
      return true;
    });

    if (filtered.length !== items.length) {
      receipt.items = filtered;
    }
  }

  receipt.warnings = [...new Set(warnings)];
  receipt.needs_review =
    receipt.warnings.length > 0 ||
    receipt.items.some(item => item.needs_review) ||
    (receipt.ocr_confidence != null && receipt.ocr_confidence < 60);

  return receipt;
}

function calculateSummary(receipt) {
  const { items, summary } = receipt;

  const gross = items.reduce((sum, item) => sum + item.total_price, 0);
  const net = items.reduce((sum, item) => sum + item.net_price, 0);
  const itemDiscount = items.reduce((sum, item) => sum + item.discount, 0);

  if (summary.subtotal == null && items.length) {
    summary.subtotal = net;
    summary.subtotal_source = 'calculated';
  }

  if (summary.discount == null && itemDiscount > 0) {
    summary.item_discount = itemDiscount;
  }

  if (summary.total == null && summary.subtotal != null) {
    const hasUnknownComponents = summary.unknown_components.length > 0;

    if (!hasUnknownComponents) {
      summary.total =
        summary.subtotal +
        (summary.tax || 0) +
        (summary.service_charge || 0) +
        (summary.delivery || 0) -
        (summary.discount || 0) +
        (summary.rounding || 0);
      summary.total_source = 'calculated';
    }
  }

  if (summary.total == null && !summary.subtotal && items.length) {
    const hasUnknownComponents = summary.unknown_components.length > 0;
    if (!hasUnknownComponents) {
      summary.total =
        net +
        (summary.tax || 0) +
        (summary.service_charge || 0) +
        (summary.delivery || 0) -
        (summary.discount || 0) +
        (summary.rounding || 0);
      summary.total_source = 'calculated';
    }
  }

  if (summary.total != null && summary.paid != null && summary.change == null) {
    summary.change = Math.max(0, summary.paid - summary.total);
    summary.change_source = 'calculated';
  }

  receipt.totals = {
    items_gross: gross,
    items_net: net,
    item_discount: itemDiscount
  };

  return receipt;
}

export function parseReceiptText(text, options = {}) {
  const rawText = cleanText(text);
  const rawLines = rawText.split('\n');

  const lines = rawLines.map((raw, index) => {
    const normalized = normalizeLine(raw);
    const moneyTokens = extractMoneyTokens(normalized);
    const summaryKey = detectSummaryKey(normalized);
    const metadataType = detectMetadataType(normalized);
    const isBlank = normalized.length === 0;
    const priceOnly = isPriceOnlyLine(normalized, moneyTokens);
    const nameOnly = isNameOnlyLine(
      normalized,
      moneyTokens,
      summaryKey,
      metadataType
    );

    return {
      index,
      raw,
      text: normalized,
      lower: normalized.toLowerCase(),
      moneyTokens,
      summaryKey,
      metadataType,
      isBlank,
      priceOnly,
      nameOnly,
      separator: SEPARATOR_RE.test(normalized)
    };
  });

  const ocrLines = Array.isArray(options.ocr?.lines) ? options.ocr.lines : [];
  const ocrLineConfidenceMap = new Map();

  for (const line of ocrLines) {
    if (!line || typeof line.text !== 'string') continue;
    const normalized = normalizeLine(line.text);
    if (!normalized) continue;

    const confidence = Number(line.confidence);
    if (!Number.isFinite(confidence)) continue;

    const previous = ocrLineConfidenceMap.get(normalized);
    ocrLineConfidenceMap.set(
      normalized,
      previous == null ? confidence : Math.max(previous, confidence)
    );
  }

  const ocrConfidence = Number(options.ocr?.confidence);

  // Find where the payment summary starts. Everything from this point on is
  // summary/footer, never a line item.
  let summaryStart = lines.length;

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (line.isBlank || line.separator) continue;

    const key = line.summaryKey || isStrongSummaryLine(line.text);
    if (!key || !STRONG_SUMMARY_KEYS.has(key)) continue;

    const hasAmount = line.moneyTokens.some(token =>
      isPlausiblePriceToken(token, { allowSmall: true })
    );

    let hasNextAmount = false;
    if (!hasAmount) {
      const next = findNextNonEmpty(lines, i + 1);
      if (next) {
        hasNextAmount = next.moneyTokens.some(token =>
          isPlausiblePriceToken(token, { allowSmall: true })
        );
      }
    }

    if (hasAmount || hasNextAmount) {
      summaryStart = i;
      break;
    }
  }

  const consumedNameLines = new Set();
  const items = [];
  const warnings = [];

  for (let i = 0; i < summaryStart; i += 1) {
    const line = lines[i];
    if (line.isBlank || line.separator) continue;

    const metadataType = line.metadataType;
    const summaryKey = line.summaryKey;

    if (metadataType) {
      continue;
    }

    if (summaryKey) {
      // Discount lines that immediately follow an item can be per-item
      // discounts. Attach them to the previous item when they appear before
      // the summary block.
      if (summaryKey === 'discount' && items.length) {
        const previous = items[items.length - 1];
        if (i - previous.line_index <= 2) {
          let discountToken = line.moneyTokens
            .filter(token => isPlausiblePriceToken(token, { allowSmall: true }))
            .pop();

          if (!discountToken) {
            const next = findNextNonEmpty(lines, i + 1);
            if (next && next.index < summaryStart) {
              discountToken = next.moneyTokens
                .filter(token => isPlausiblePriceToken(token, { allowSmall: true }))
                .pop();
            }
          }

          if (discountToken) {
            previous.discount += Math.abs(discountToken.amount);
            previous.net_price = Math.max(
              0,
              previous.total_price - previous.discount
            );
            previous.needs_review = true;
            previous.has_item_discount = true;
            warnings.push(
              `Diskon diterapkan ke item "${previous.name}". Periksa kembali bila diskon tersebut berlaku untuk seluruh struk.`
            );
            continue;
          }
        }
      }

      continue;
    }

    if (!line.moneyTokens.some(token => isPlausiblePriceToken(token))) {
      continue;
    }

    const item = buildItemFromPriceLine(
      line,
      lines,
      consumedNameLines,
      ocrLineConfidenceMap
    );

    if (item) {
      items.push(item);
    }
  }

  // Remove duplicate items produced by repeated OCR lines.
  const deduped = [];
  const seen = new Set();

  for (const item of items) {
    const key = `${item.name.toLowerCase()}|${item.total_price}|${item.quantity}`;
    if (seen.has(key)) continue;
    seen.add(key);
    deduped.push(item);
  }

  const firstItemIndex = deduped.length
    ? Math.min(
        ...deduped.map(item => item.start_line_index ?? item.line_index)
      )
    : summaryStart;

  const headerLines = lines.slice(0, firstItemIndex);
  const merchant = extractMerchantAndAddress(headerLines);

  const allBeforeSummary = lines.slice(0, summaryStart);
  const transactionReference = extractTransactionReference(allBeforeSummary);
  const cashier = extractCashier(headerLines);

  let date = null;
  let time = null;

  for (const line of allBeforeSummary) {
    if (!date && DATE_TEXT_RE.test(line.text)) {
      date = parseReceiptDate(line.text);
    }
    if (!time && TIME_RE.test(line.text)) {
      time = parseReceiptTime(line.text);
    }
    if (date && time) break;
  }

  if (!date) {
    for (const line of lines.slice(summaryStart)) {
      if (DATE_TEXT_RE.test(line.text)) {
        date = parseReceiptDate(line.text);
        break;
      }
    }
  }

  const phone = extractPhone(headerLines);
  if (phone) merchant.phone = phone;

  const paymentMethod = extractPaymentMethod(lines);
  const summary = extractSummary(lines, summaryStart);

  const footerLines = lines
    .slice(summaryStart)
    .filter(line => {
      if (line.isBlank || line.separator) return false;
      if (line.summaryKey) return false;
      if (line.metadataType === 'footer' || line.metadataType === 'address' || line.metadataType === 'phone') {
        return true;
      }
      return /[A-Za-z]/.test(line.text) && !line.moneyTokens.some(token => isPlausiblePriceToken(token));
    })
    .map(line => line.text)
    .filter(text => !GENERIC_HEADER_RE.test(text));

  const receipt = {
    merchant: {
      name: merchant.name || null,
      address: merchant.address || null,
      phone: merchant.phone || null
    },
    transaction: {
      reference: transactionReference,
      date,
      time,
      cashier,
      payment_method: paymentMethod
    },
    items: deduped,
    summary,
    metadata: {
      footer: footerLines.length ? [...new Set(footerLines)].join(' | ') : null
    },
    warnings,
    needs_review: false,
    confidence: null,
    ocr_confidence: Number.isFinite(ocrConfidence) ? ocrConfidence : null,
    stats: {
      line_count: lines.length,
      item_count: deduped.length,
      summary_start_line: summaryStart
    }
  };

  chooseAlternativeInterpretation(receipt.items, receipt.summary);
  calculateSummary(receipt);

  // Recompute item review flags after any interpretation adjustment.
  for (const item of receipt.items) {
    if (item.interpretation_adjusted) {
      item.needs_review = true;
    }
  }

  const itemConfidences = receipt.items
    .map(item => item.confidence)
    .filter(value => Number.isFinite(value));

  if (itemConfidences.length) {
    const average =
      itemConfidences.reduce((sum, value) => sum + value, 0) /
      itemConfidences.length;
    receipt.confidence =
      receipt.ocr_confidence != null
        ? Number(Math.min(average, receipt.ocr_confidence / 100).toFixed(2))
        : Number(average.toFixed(2));
  } else if (receipt.ocr_confidence != null) {
    receipt.confidence = Number((receipt.ocr_confidence / 100).toFixed(2));
  }

  validateReceipt(receipt);

  return receipt;
}

export {
  parseMoneyString,
  parseReceiptDate,
  parseReceiptTime,
  extractMoneyTokens,
  extractMoneyAtEnd,
  extractQuantity,
  cleanItemName,
  detectSummaryKey,
  detectMetadataType
};
