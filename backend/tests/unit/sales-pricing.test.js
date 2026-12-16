require('../helpers/env');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const { mergeItems, computeTotals, splitTax } = require('../../src/modules/sales/sales.validators');

test('mergeItems sums quantities of repeated products', () => {
  const merged = mergeItems([
    { productId: 'a', quantity: 2 },
    { productId: 'b', quantity: 1 },
    { productId: 'a', quantity: 2 },
  ]);
  assert.deepEqual(merged, [
    { productId: 'a', quantity: 4, discount: 0 },
    { productId: 'b', quantity: 1, discount: 0 },
  ]);
});

test('splitTax extracts the IVA included in the line total', () => {
  assert.deepEqual(splitTax(11900, 19), { base: 10000, tax: 1900 });
  assert.deepEqual(splitTax(5000, 0), { base: 5000, tax: 0 });
});

test('computeTotals returns change for CASH', () => {
  const totals = computeTotals([{ quantity: 2, unitPrice: 2100, taxRate: 0 }], 'CASH', 5000);
  assert.deepEqual(totals, {
    subtotal: 4200,
    taxTotal: 0,
    discountTotal: 0,
    total: 4200,
    paidAmount: 5000,
    changeAmount: 800,
    lines: [{ lineTotal: 4200, discount: 0, base: 4200, tax: 0 }],
  });
});

test('computeTotals subtracts the line discount before splitting IVA', () => {
  const totals = computeTotals([{ quantity: 1, unitPrice: 12900, taxRate: 19, discount: 1000 }], 'CARD');
  assert.equal(totals.total, 11900);
  assert.equal(totals.discountTotal, 1000);
  assert.equal(totals.subtotal, 10000);
  assert.equal(totals.taxTotal, 1900);
});

test('computeTotals rejects a discount larger than the line', () => {
  assert.throws(
    () => computeTotals([{ quantity: 1, unitPrice: 1000, taxRate: 0, discount: 1500 }], 'CASH'),
    (error) => error.code === 'DISCOUNT_EXCEEDS_LINE',
  );
});

test('computeTotals leaves a CREDIT sale unpaid', () => {
  const totals = computeTotals([{ quantity: 1, unitPrice: 5000, taxRate: 0 }], 'CREDIT');
  assert.equal(totals.paidAmount, 0);
  assert.equal(totals.changeAmount, 0);
});

test('computeTotals keeps the down payment of a CREDIT sale and rejects paying it all', () => {
  const totals = computeTotals([{ quantity: 1, unitPrice: 5000, taxRate: 0 }], 'CREDIT', 2000);
  assert.equal(totals.paidAmount, 2000);
  assert.equal(totals.changeAmount, 0);
  assert.throws(() => computeTotals([{ quantity: 1, unitPrice: 5000, taxRate: 0 }], 'CREDIT', 5000), /cobra con otro medio/);
});

test('mergeItems adds the discounts of repeated products', () => {
  assert.deepEqual(mergeItems([
    { productId: 'a', quantity: 1, discount: 100 },
    { productId: 'a', quantity: 1, discount: 50.5 },
  ]), [{ productId: 'a', quantity: 2, discount: 150.5 }]);
});

test('computeTotals rejects insufficient CASH payment', () => {
  assert.throws(
    () => computeTotals([{ quantity: 2, unitPrice: 2100, taxRate: 19 }], 'CASH', 100),
    { code: 'PAID_INSUFFICIENT' },
  );
});

test('computeTotals charges exactly the total for CARD', () => {
  const totals = computeTotals([{ quantity: 3, unitPrice: 0.1, taxRate: 0 }], 'CARD', 999);
  assert.deepEqual(
    { total: totals.total, paidAmount: totals.paidAmount, changeAmount: totals.changeAmount },
    { total: 0.3, paidAmount: 0.3, changeAmount: 0 },
  );
});

test('computeTotals keeps base plus IVA equal to the total on a mixed cart', () => {
  const totals = computeTotals([
    { quantity: 3, unitPrice: 3333, taxRate: 0 },
    { quantity: 7, unitPrice: 1049, taxRate: 5 },
    { quantity: 3, unitPrice: 4999, taxRate: 19 },
  ], 'CARD');
  assert.equal(totals.total, 3 * 3333 + 7 * 1049 + 3 * 4999);
  assert.equal(totals.taxTotal, totals.lines.reduce((sum, { tax }) => sum + tax, 0));
  assert.equal(Math.round((totals.subtotal + totals.taxTotal) * 100), Math.round(totals.total * 100));
  for (const { lineTotal, base, tax } of totals.lines) {
    assert.equal(Math.round((base + tax) * 100), Math.round(lineTotal * 100));
  }
});
