import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseReceiptText,
  parseMoneyString,
  parseReceiptDate,
  parseReceiptTime,
  extractMoneyTokens
} from '../shared/receipt-parser.js';

const names = receipt => receipt.items.map(item => item.name);
const totalOf = (receipt, name) =>
  receipt.items.find(item => item.name === name)?.total_price;

test('money formats', () => {
  assert.equal(parseMoneyString('18.000'), 18000);
  assert.equal(parseMoneyString('18,000'), 18000);
  assert.equal(parseMoneyString('18.000,00'), 18000);
  assert.equal(parseMoneyString('18,000.00'), 18000);
  assert.equal(parseMoneyString('Rp 18.000'), 18000);
  assert.equal(parseMoneyString('Rp18.000,-'), 18000);
  assert.equal(parseMoneyString('18 000'), 18000);
  assert.equal(parseMoneyString('1.234.567'), 1234567);
  assert.equal(parseMoneyString('(5.000)'), -5000);
  assert.equal(parseMoneyString('-5.000'), -5000);
  assert.equal(parseMoneyString('l8.000'), 18000);
  assert.equal(parseMoneyString('1O.000'), 10000);
  assert.equal(parseMoneyString('TRX-20261219-001'), null);
});

test('date and time formats', () => {
  assert.equal(parseReceiptDate('19/12/2026'), '2026-12-19');
  assert.equal(parseReceiptDate('19-12-2026'), '2026-12-19');
  assert.equal(parseReceiptDate('19.12.2026'), '2026-12-19');
  assert.equal(parseReceiptDate('2026-12-19'), '2026-12-19');
  assert.equal(parseReceiptDate('19/12/26'), '2026-12-19');
  assert.equal(parseReceiptDate('19 Des 2026'), '2026-12-19');
  assert.equal(parseReceiptDate('19 Desember 2026'), '2026-12-19');
  assert.equal(parseReceiptDate('12/19/2026'), '2026-12-19');
  assert.equal(parseReceiptDate('Tanggal: 19/12/2026 14:30'), '2026-12-19');
  assert.equal(parseReceiptDate('bukan tanggal'), null);
  assert.equal(parseReceiptTime('14:30'), '14:30');
  assert.equal(parseReceiptTime('2:30 PM'), '14:30');
  assert.equal(parseReceiptTime('09.05'), '09:05');
});

test('money tokens ignore dates, phones, IDs and NPWP', () => {
  assert.equal(extractMoneyTokens('19/12/2026').length, 0);
  assert.equal(extractMoneyTokens('19-12-2026').length, 0);
  assert.equal(extractMoneyTokens('TRX-20261219-001').length, 0);
  assert.equal(extractMoneyTokens('0812-3456-7890').length, 0);
  assert.equal(extractMoneyTokens('NPWP 01.234.567.8-901.000').length, 0);
  assert.equal(extractMoneyTokens('Kopi Susu 18.000').length, 1);
  assert.equal(extractMoneyTokens('Kopi Susu Rp 18.000').length, 1);
  assert.equal(
    extractMoneyTokens('Roti Bakar 2 x 15.000 30.000').filter(
      token => token.abs >= 100
    ).length,
    2
  );
});

test('example receipt: separates metadata, items and summary', () => {
  const receipt = parseReceiptText(`
    KEDAI KOPI ABC
    Jl. Merdeka No. 15
    TRX-20261219-001
    19/12/2026
    Kopi Susu 18.000
    Roti Bakar 15.000
    Air Mineral 5.000
    Subtotal 38.000
    Pajak 3.800
    Total 41.800
  `);

  assert.equal(receipt.merchant.name, 'KEDAI KOPI ABC');
  assert.equal(receipt.merchant.address, 'Jl. Merdeka No. 15');
  assert.equal(receipt.transaction.reference, 'TRX-20261219-001');
  assert.equal(receipt.transaction.date, '2026-12-19');
  assert.deepEqual(names(receipt), ['Kopi Susu', 'Roti Bakar', 'Air Mineral']);
  assert.deepEqual(
    receipt.items.map(item => item.total_price),
    [18000, 15000, 5000]
  );
  assert.equal(receipt.summary.subtotal, 38000);
  assert.equal(receipt.summary.tax, 3800);
  assert.equal(receipt.summary.total, 41800);
  assert.equal(receipt.needs_review, false);
});

test('quantity with x and explicit unit price', () => {
  const receipt = parseReceiptText(`
    WARUNG KOPI
    Kopi Susu 2 x 18.000 36.000
    Roti Bakar 2 x 15.000
    Air Mineral 5.000
    Subtotal 71.000
    Total 71.000
  `);

  assert.deepEqual(names(receipt), ['Kopi Susu', 'Roti Bakar', 'Air Mineral']);
  const roti = receipt.items.find(item => item.name === 'Roti Bakar');
  assert.equal(roti.quantity, 2);
  assert.equal(roti.unit_price, 15000);
  assert.equal(roti.total_price, 30000);
  assert.equal(receipt.summary.subtotal, 71000);
  assert.equal(receipt.summary.total, 71000);
});

test('two-line item name and price', () => {
  const receipt = parseReceiptText(`
    TOKO ABC
    Jl. Raya No. 5
    Kopi Susu
    18.000
    Roti Bakar
    15.000
    Subtotal 33.000
    Total 33.000
  `);

  assert.equal(receipt.merchant.name, 'TOKO ABC');
  assert.equal(receipt.merchant.address, 'Jl. Raya No. 5');
  assert.deepEqual(names(receipt), ['Kopi Susu', 'Roti Bakar']);
  assert.equal(receipt.summary.subtotal, 33000);
});

test('US number format and decimal comma', () => {
  const us = parseReceiptText(`
    CAFE XYZ
    Kopi Susu 18,000
    Roti Bakar 15,000
    Subtotal 33,000
    Tax 3,300
    Total 36,300
  `);

  assert.deepEqual(names(us), ['Kopi Susu', 'Roti Bakar']);
  assert.equal(us.summary.subtotal, 33000);
  assert.equal(us.summary.tax, 3300);
  assert.equal(us.summary.total, 36300);

  const id = parseReceiptText(`
    KEDAI KOPI
    Kopi Susu 18.000,00
    Roti Bakar 15.000,00
    Subtotal 33.000,00
    Total 33.000,00
  `);

  assert.equal(id.summary.subtotal, 33000);
  assert.equal(id.items[0].total_price, 18000);
});

test('metadata traps are never items', () => {
  const receipt = parseReceiptText(`
    KEDAI KOPI ABC
    Jl. Merdeka No. 15000
    TRX 20261219001
    19/12/2026 14:30
    Kasir: Rina
    Telp: 0812-3456-7890
    NPWP: 01.234.567.8-901.000
    Meja 5
    Member: 08123456789
    Kopi Susu 18.000
    Air Mineral 5.000
    Subtotal 23.000
    Total 23.000
  `);

  assert.deepEqual(names(receipt), ['Kopi Susu', 'Air Mineral']);
  assert.equal(receipt.transaction.reference, '20261219001');
  assert.equal(receipt.transaction.date, '2026-12-19');
  assert.equal(receipt.transaction.time, '14:30');
  assert.equal(receipt.transaction.cashier, 'Rina');
  assert.equal(receipt.merchant.phone, '0812-3456-7890');
});

test('item names containing numbers are preserved', () => {
  const receipt = parseReceiptText(`
    KEDAI KOPI
    Teh 1 Liter 12.000
    Kopi 3 in 1 5.000
    Subtotal 17.000
    Total 17.000
  `);

  assert.deepEqual(names(receipt), ['Teh 1 Liter', 'Kopi 3 in 1']);
});

test('summary values are not items', () => {
  const receipt = parseReceiptText(`
    KEDAI KOPI
    Kopi Susu 18.000
    Subtotal 18.000
    Pajak 1.800
    Service Charge 1.000
    Diskon 2.000
    Total 18.800
    Tunai 20.000
    Kembalian 1.200
  `);

  assert.deepEqual(names(receipt), ['Kopi Susu']);
  assert.equal(receipt.summary.subtotal, 18000);
  assert.equal(receipt.summary.tax, 1800);
  assert.equal(receipt.summary.service_charge, 1000);
  assert.equal(receipt.summary.discount, 2000);
  assert.equal(receipt.summary.total, 18800);
  assert.equal(receipt.summary.paid, 20000);
  assert.equal(receipt.summary.change, 1200);
});

test('quantity prefix and inverted interpretation use subtotal', () => {
  const prefix = parseReceiptText(`
    KEDAI KOPI
    2 Roti Bakar 30.000
    1 Kopi Susu 18.000
    Subtotal 48.000
    Total 48.000
  `);

  const roti = prefix.items.find(item => item.name === 'Roti Bakar');
  assert.equal(roti.quantity, 2);
  assert.equal(roti.unit_price, 15000);
  assert.equal(roti.total_price, 30000);
  assert.equal(prefix.summary.subtotal, 48000);
});

test('ambiguous single price with quantity is resolved from subtotal', () => {
  const receipt = parseReceiptText(`
    KEDAI KOPI
    Roti Bakar 2 x 15.000
    Kopi Susu 18.000
    Subtotal 48.000
    Total 48.000
  `);

  const roti = receipt.items.find(item => item.name === 'Roti Bakar');
  assert.equal(roti.quantity, 2);
  assert.equal(roti.total_price, 30000);
  assert.equal(receipt.summary.subtotal, 48000);
});

test('ambiguous two prices can switch to unit price interpretation', () => {
  const receipt = parseReceiptText(`
    KEDAI KOPI
    Roti Bakar 2 x 15.000
    Subtotal 30.000
    Total 30.000
  `);

  const roti = receipt.items[0];
  assert.equal(roti.name, 'Roti Bakar');
  assert.equal(roti.total_price, 30000);
  assert.equal(roti.quantity, 2);
});

test('multi-line item names', () => {
  const receipt = parseReceiptText(`
    KEDAI KOPI
    Es Kopi
    Susu Gula Aren
    22.000
    Roti Bakar Coklat
    15.000
    Subtotal 37.000
    Total 37.000
  `);

  assert.deepEqual(names(receipt), ['Es Kopi Susu Gula Aren', 'Roti Bakar Coklat']);
});

test('multi-line summary', () => {
  const receipt = parseReceiptText(`
    KEDAI KOPI
    Kopi Susu 18.000
    Roti Bakar 15.000
    Air Mineral 5.000
    Subtotal
    38.000
    Pajak
    3.800
    Total
    41.800
  `);

  assert.equal(receipt.items.length, 3);
  assert.equal(receipt.summary.subtotal, 38000);
  assert.equal(receipt.summary.tax, 3800);
  assert.equal(receipt.summary.total, 41800);
  assert.equal(receipt.needs_review, false);
});

test('low quality OCR money confusion still parses', () => {
  const receipt = parseReceiptText(`
    KEDAI KOPI ABC
    Kopl Susu l8.000
    Rotl Bakar 15.000
    Subtotal 33.000
    Total 33.000
  `);

  assert.equal(receipt.items.length, 2);
  assert.equal(receipt.items[0].total_price, 18000);
  assert.equal(receipt.summary.subtotal, 33000);
});

test('zero items and empty text are safe', () => {
  const empty = parseReceiptText('');
  assert.deepEqual(empty.items, []);
  assert.equal(empty.merchant.name, null);
  assert.equal(empty.summary.total, null);
  assert.equal(empty.needs_review, true);

  const garbage = parseReceiptText('---\n***\n###\n');
  assert.deepEqual(garbage.items, []);
  assert.equal(garbage.needs_review, true);
});

test('subtotal mismatch marks review', () => {
  const receipt = parseReceiptText(`
    KEDAI KOPI
    Kopi Susu 18.000
    Subtotal 99.000
    Total 99.000
  `);

  assert.equal(receipt.items.length, 1);
  assert.equal(receipt.summary.subtotal, 99000);
  assert.equal(receipt.needs_review, true);
  assert.ok(receipt.warnings.some(warning => /subtotal/i.test(warning)));
});

test('summary without printed total is calculated but still checked', () => {
  const receipt = parseReceiptText(`
    KEDAI KOPI
    Kopi Susu 18.000
    Roti Bakar 15.000
    Subtotal 33.000
  `);

  assert.equal(receipt.summary.subtotal, 33000);
  assert.equal(receipt.summary.total, 33000);
  assert.equal(receipt.summary.total_source, 'calculated');
  assert.equal(receipt.items.length, 2);
});

test('merchant line is not turned into an item when followed only by a price', () => {
  const receipt = parseReceiptText(`
    KEDAI KOPI ABC
    18.000
  `);

  assert.deepEqual(receipt.items, []);
  assert.equal(receipt.merchant.name, 'KEDAI KOPI ABC');
  assert.equal(receipt.needs_review, true);
});

test('total item count is not treated as a summary amount', () => {
  const receipt = parseReceiptText(`
    KEDAI KOPI
    Kopi Susu 18.000
    Roti Bakar 15.000
    Total Item 2
    Subtotal 33.000
    Total 33.000
  `);

  assert.equal(receipt.items.length, 2);
  assert.equal(receipt.summary.total, 33000);
  assert.equal(receipt.summary.subtotal, 33000);
});
