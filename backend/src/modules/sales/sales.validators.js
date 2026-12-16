const { z } = require('zod');
const AppError = require('../../core/errors/AppError');

const TAX_RATES = [0, 5, 19];
const PAYMENT_METHODS = ['CASH', 'CARD', 'TRANSFER', 'MIXED', 'OTHER', 'CREDIT'];

const round2 = (value) => Math.round((value + Number.EPSILON) * 100) / 100;

const quantitySchema = z.number().positive().max(100000).multipleOf(0.01, 'La cantidad admite máximo 2 decimales');

const saleSchema = z.object({
  items: z.array(z.object({
    productId: z.uuid(),
    quantity: quantitySchema,
    unitPrice: z.number().min(0).optional(),
    // Descuento de la línea en pesos (no porcentaje).
    discount: z.number().min(0).max(1e9).optional().transform((value) => value === undefined ? value : round2(value)),
  }))
    .min(1, 'La venta debe incluir al menos un producto').max(100, 'La venta no puede incluir más de 100 productos'),
  payment_method: z.enum(PAYMENT_METHODS).default('CASH'),
  customer_id: z.string().nullish(),
  idempotency_key: z.string().min(8).max(100).optional(),
  // En efectivo: lo recibido. En fiado: lo que abona al momento de fiar (el resto queda debiendo).
  paid_amount: z.number().min(0).optional().transform((value) => value === undefined ? value : round2(value)),
  down_payment_method: z.enum(['CASH', 'CARD', 'TRANSFER', 'OTHER']).optional(),
  notes: z.string().max(500).optional(),
  soldAt: z.iso.datetime().optional(),
});

const voidSchema = z.object({ reason: z.string().trim().min(5).max(300) });

const returnSchema = z.object({
  items: z.array(z.object({ saleItemId: z.uuid(), quantity: quantitySchema }))
    .min(1, 'La devolución debe incluir al menos una línea').max(100, 'La devolución no puede incluir más de 100 líneas')
    .refine((items) => new Set(items.map(({ saleItemId }) => saleItemId)).size === items.length, 'Cada línea solo puede aparecer una vez'),
  refundMethod: z.enum(['CASH', 'ORIGINAL']),
  reason: z.string().trim().max(300).optional(),
});

const listQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(200).default(50),
  cursor: z.uuid().optional(),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
});

// Une líneas del mismo producto; conserva el precio cobrado (solo lo usan las ventas sin conexión).
const mergeItems = (items) => {
  const merged = new Map();
  for (const { productId, quantity, unitPrice, discount } of items) {
    const line = merged.get(productId) ?? { productId, quantity: 0, discount: 0, ...(unitPrice !== undefined && { unitPrice }) };
    line.quantity += quantity;
    line.discount = round2(line.discount + (discount ?? 0));
    merged.set(productId, line);
  }
  return [...merged.values()];
};

const splitTax = (lineTotal, rate) => {
  const base = round2(lineTotal / (1 + rate / 100));
  return { base, tax: round2(lineTotal - base) };
};

const computeTotals = (lines, paymentMethod, paidAmount) => {
  const priced = lines.map(({ quantity, unitPrice, taxRate, discount = 0 }) => {
    const gross = round2(quantity * unitPrice);
    if (discount > gross) {
      throw new AppError('El descuento no puede ser mayor que el valor del producto', 400, 'DISCOUNT_EXCEEDS_LINE');
    }
    const lineTotal = round2(gross - discount);
    return { lineTotal, discount, ...splitTax(lineTotal, taxRate) };
  });
  const sum = (key) => round2(priced.reduce((acc, line) => acc + line[key], 0));
  const total = sum('lineTotal');
  const amounts = { subtotal: sum('base'), taxTotal: sum('tax'), discountTotal: sum('discount'), total, lines: priced };
  if (paymentMethod === 'CREDIT') {
    const downPayment = paidAmount ?? 0;
    if (downPayment >= total && total > 0) {
      throw new AppError('Si paga todo, cobra con otro medio de pago en vez de fiar', 400, 'DOWN_PAYMENT_EXCEEDS_TOTAL');
    }
    return { ...amounts, paidAmount: downPayment, changeAmount: 0 };
  }
  if (paymentMethod !== 'CASH') {
    return { ...amounts, paidAmount: total, changeAmount: 0 };
  }
  const paid = paidAmount ?? total;
  if (paid < total) {
    throw new AppError('El pago es insuficiente', 400, 'PAID_INSUFFICIENT');
  }
  return { ...amounts, paidAmount: paid, changeAmount: round2(paid - total) };
};

module.exports = {
  TAX_RATES, PAYMENT_METHODS, round2, splitTax, saleSchema, voidSchema, returnSchema, listQuerySchema, mergeItems, computeTotals,
};
