const prisma = require('../../core/database/prisma');
const AppError = require('../../core/errors/AppError');
const { computeTotals, round2 } = require('./sales.validators');
const { applyStockChange } = require('../inventory/inventory.repository');

const SALE_INCLUDE = {
  items: { include: { product: { select: { name: true, code: true } } } },
  customer: { select: { id: true, name: true, idNumber: true, phone: true, email: true } },
  createdBy: { select: { id: true, name: true, role: true } },
  _count: { select: { returns: true } },
};

// En línea: precio de la base y stock suficiente. Sin conexión: la venta ya se cobró, así que se
// respeta el precio cobrado y el stock puede quedar negativo; lo inusual queda como diferencia.
const loadLine = async (tx, companyId, { productId, quantity, unitPrice }, offline) => {
  const product = await tx.product.findFirst({ where: { id: productId, companyId, ...(offline ? {} : { isActive: true }) } });
  if (!product) {
    throw new AppError('Uno de los productos no existe o no está disponible para esta empresa', 404, 'INVALID_PRODUCT');
  }

  const stock = await applyStockChange(tx, { companyId, productId, type: 'SALE', quantity, allowNegative: offline }, (available) =>
    new AppError(`Stock insuficiente para ${product.name}. Disponible: ${available}`, 400, 'INSUFFICIENT_STOCK'));

  const currentPrice = Number(product.price);
  const charged = offline && unitPrice !== undefined ? unitPrice : currentPrice;
  const discrepancies = !offline ? [] : [
    Number(stock.quantity) < 0 && { kind: 'NEGATIVE_STOCK', detail: { quantity, stockAfter: Number(stock.quantity) } },
    charged !== currentPrice && { kind: 'OLD_PRICE', detail: { charged, current: currentPrice, quantity } },
    !product.isActive && { kind: 'INACTIVE_PRODUCT', detail: { quantity } },
  ].filter(Boolean).map((d) => ({ ...d, productId }));

  return { productId, quantity, unitPrice: charged, taxRate: product.taxRate, discrepancies };
};

const assertCustomer = async (tx, companyId, customerId) => {
  if (!customerId) return;
  const customer = await tx.customer.findFirst({ where: { id: customerId, companyId } });
  if (!customer) {
    throw new AppError('El cliente no existe o no pertenece a la empresa indicada', 404, 'INVALID_CUSTOMER');
  }
};

const createSale = async (tx, input, resolveCashSessionId) => {
  const { companyId, userId, nodeId, customer_id, idempotency_key, payment_method, paid_amount, down_payment_method, notes, items, offline, soldAt } = input;
  const existing = await tx.sale.findFirst({ where: { companyId, idempotencyKey: idempotency_key }, include: SALE_INCLUDE });
  if (existing) return { sale: existing, created: false };

  const cashSessionId = await resolveCashSessionId(tx, input);
  await assertCustomer(tx, companyId, customer_id);

  if (payment_method === 'CREDIT' && !customer_id) {
    throw new AppError('Para vender a crédito elige el cliente que queda debiendo', 400, 'CREDIT_REQUIRES_CUSTOMER');
  }

  const { ivaResponsible } = await tx.company.findUniqueOrThrow({ where: { id: companyId }, select: { ivaResponsible: true } });
  const lines = [];
  for (const item of items) {
    const line = await loadLine(tx, companyId, item, offline);
    lines.push({ ...line, discount: item.discount ?? 0, ...(ivaResponsible ? {} : { taxRate: 0 }) });
  }
  const { lines: priced, ...totals } = computeTotals(lines, payment_method, paid_amount);

  // Consecutivo: el incremento queda dentro de la transacción serializable, así dos cajas no repiten número.
  const { nextSaleNumber, salePrefix } = await tx.company.update({
    where: { id: companyId },
    data: { nextSaleNumber: { increment: 1 } },
    select: { nextSaleNumber: true, salePrefix: true },
  });

  const sale = await tx.sale.create({
    data: {
      companyId,
      createdById: userId,
      customerId: customer_id ?? null,
      nodeId,
      cashSessionId,
      idempotencyKey: idempotency_key,
      number: nextSaleNumber - 1,
      numberPrefix: salePrefix,
      status: 'COMPLETED',
      paymentMethod: payment_method,
      ...totals,
      notes: notes ?? null,
      ...(offline ? { createdAt: soldAt ? new Date(soldAt) : new Date(), syncedAt: new Date() } : {}),
    },
  });

  // Abono al fiar: entra como abono del cliente (a la caja de la venta) y el resto queda debiendo.
  if (payment_method === 'CREDIT' && totals.paidAmount > 0) {
    await tx.customerPayment.create({
      data: {
        companyId,
        customerId: customer_id,
        createdById: userId,
        cashSessionId,
        amount: totals.paidAmount,
        method: down_payment_method ?? 'CASH',
        notes: `Abono al fiar ${salePrefix ?? 'V'}-${nextSaleNumber - 1}`,
        ...(offline && soldAt ? { createdAt: new Date(soldAt) } : {}),
      },
    });
  }

  const discrepancies = lines.flatMap((line) => line.discrepancies);
  if (discrepancies.length) {
    await tx.syncDiscrepancy.createMany({ data: discrepancies.map((d) => ({ ...d, companyId, saleId: sale.id })) });
  }

  for (const [index, { productId, quantity, unitPrice, taxRate }] of lines.entries()) {
    const { lineTotal, base, tax, discount } = priced[index];
    await tx.saleItem.create({
      data: { saleId: sale.id, productId, quantity, unitPrice, discount, lineTotal, taxRate, baseAmount: base, taxAmount: tax },
    });
    await tx.inventoryMovement.create({
      data: {
        companyId,
        productId,
        createdById: userId,
        customerId: customer_id ?? null,
        saleId: sale.id,
        type: 'SALE',
        quantity,
        unitPrice,
        status: 'APPROVED',
        notes: `Venta POS ${sale.id}`,
      },
    });
  }

  return { sale: await tx.sale.findUnique({ where: { id: sale.id }, include: SALE_INCLUDE }), created: true };
};

const findByIdempotencyKey = (companyId, idempotencyKey) =>
  prisma.sale.findFirst({ where: { companyId, idempotencyKey }, include: SALE_INCLUDE });

const getSales = async (companyId, { limit, cursor, from, to }) => {
  const rows = await prisma.sale.findMany({
    where: { companyId, createdAt: { gte: from, lte: to } },
    include: SALE_INCLUDE,
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: limit + 1,
    ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
  });
  const items = rows.slice(0, limit);
  return { items, nextCursor: rows.length > limit ? items[limit - 1].id : null };
};

const DETAIL_INCLUDE = {
  ...SALE_INCLUDE,
  voidedBy: { select: { name: true } },
  returns: { include: { items: true, createdBy: { select: { name: true } } }, orderBy: { createdAt: 'asc' } },
  movements: { select: { id: true, type: true, quantity: true, status: true, createdAt: true } },
};

const withReturnedQuantities = (sale) => {
  const returnedItems = sale.returns.flatMap(({ items }) => items);
  const returned = (saleItemId) => {
    const lines = returnedItems.filter((line) => line.saleItemId === saleItemId);
    const sum = (key) => round2(lines.reduce((acc, line) => acc + Number(line[key]), 0));
    return { returnedQuantity: sum('quantity'), returnedAmount: sum('amount'), returnedTaxAmount: sum('taxAmount') };
  };
  return { ...sale, items: sale.items.map((item) => ({ ...item, ...returned(item.id) })) };
};

const getSaleById = async (tx, companyId, saleId) => {
  const sale = await tx.sale.findFirst({ where: { companyId, id: saleId }, include: DETAIL_INCLUDE });
  return sale && withReturnedQuantities(sale);
};

module.exports = { createSale, findByIdempotencyKey, getSales, getSaleById };
