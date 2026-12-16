const prisma = require('../../core/database/prisma');
const repository = require('./customers.repository');
const validate = require('../../core/validation/validate');
const AppError = require('../../core/errors/AppError');
const { runSerializable } = require('../../core/database/serializable');
const cashService = require('../cash/cash.service');
const { customerCreateSchema, customerUpdateSchema, paymentSchema } = require('./customers.validators');
const { balances, balanceOf, creditSalesWhere } = require('./customers.account');
const { round2 } = require('../sales/sales.validators');

const notFound = () => new AppError('Cliente no encontrado', 404);

const createCustomer = (companyId, body) =>
  repository.createCustomer(companyId, validate(customerCreateSchema, body));

const listCustomers = async (companyId) => {
  const [customers, owed] = await Promise.all([repository.listCustomers(companyId), balances(prisma, companyId)]);
  return customers.map((customer) => ({ ...customer, balance: owed.get(customer.id) ?? 0 }));
};

const updateCustomer = async (companyId, id, body) => {
  const { count } = await repository.updateCustomer(companyId, id, validate(customerUpdateSchema, body));
  if (count === 0) throw notFound();
  return repository.findCustomerById(companyId, id);
};

const deleteCustomer = async (companyId, id) => {
  // Un cliente con ventas queda en el historial: borrarlo dejaría comprobantes sin comprador.
  if (await repository.countCustomerSales(companyId, id) > 0) {
    throw new AppError('Este cliente tiene ventas registradas y no se puede eliminar. Puedes editar sus datos.', 409, 'IN_USE');
  }
  const { count } = await repository.deleteCustomer(companyId, id);
  if (count === 0) throw notFound();
};

// Clientes que deben: saldo, desde cuándo (la compra fiada más vieja sin pagar, aplicando los abonos
// a las compras más antiguas primero), último abono y fecha de pago acordada.
const listDebtors = async (companyId) => {
  const owed = await balances(prisma, companyId);
  const ids = [...owed].filter(([, balance]) => balance > 0).map(([id]) => id);
  if (ids.length === 0) return [];
  const [customers, sales, lastPayments] = await Promise.all([
    prisma.customer.findMany({ where: { companyId, id: { in: ids } }, select: { id: true, name: true, phone: true, paymentDueDate: true } }),
    prisma.sale.findMany({
      where: { ...creditSalesWhere(companyId), customerId: { in: ids } },
      select: { customerId: true, createdAt: true, total: true, returns: { where: { refundMethod: 'CREDIT' }, select: { total: true } } },
      orderBy: { createdAt: 'desc' },
    }),
    prisma.customerPayment.groupBy({ by: ['customerId'], where: { companyId, customerId: { in: ids } }, _max: { createdAt: true } }),
  ]);
  const salesByCustomer = new Map();
  for (const sale of sales) {
    if (!salesByCustomer.has(sale.customerId)) salesByCustomer.set(sale.customerId, []);
    salesByCustomer.get(sale.customerId).push(sale);
  }
  const lastPaymentOf = new Map(lastPayments.map((row) => [row.customerId, row._max.createdAt]));
  const since = (id, balance) => {
    const list = salesByCustomer.get(id) ?? [];
    let pending = balance;
    for (const sale of list) {
      pending = round2(pending - (Number(sale.total) - sale.returns.reduce((sum, r) => sum + Number(r.total), 0)));
      if (pending <= 0) return sale.createdAt;
    }
    return list.at(-1)?.createdAt ?? null;
  };
  return customers
    .map((customer) => {
      const balance = owed.get(customer.id);
      return { ...customer, balance, since: since(customer.id, balance), lastPaymentAt: lastPaymentOf.get(customer.id) ?? null };
    })
    .sort((a, b) => b.balance - a.balance);
};

// Estado de cuenta: saldo, ventas fiadas y abonos.
const getAccount = async (companyId, id) => {
  const customer = await repository.findCustomerById(companyId, id);
  if (!customer) throw notFound();
  const [balance, sales, payments] = await Promise.all([
    balanceOf(prisma, companyId, id),
    prisma.sale.findMany({
      where: creditSalesWhere(companyId, id),
      select: {
        id: true, number: true, numberPrefix: true, createdAt: true, total: true,
        returns: { where: { refundMethod: 'CREDIT' }, select: { total: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 200,
    }),
    prisma.customerPayment.findMany({
      where: { companyId, customerId: id },
      include: { createdBy: { select: { name: true } } },
      orderBy: { createdAt: 'desc' },
      take: 200,
    }),
  ]);
  return { customer, balance, sales, payments };
};

// Abono: en efectivo entra a la caja abierta de quien lo recibe; con otro medio, a la caja si hay una abierta.
const addPayment = ({ companyId, id: userId }, id, body) => {
  const { amount, method, notes } = validate(paymentSchema, body);
  return runSerializable(async (tx) => {
    const customer = await tx.customer.findFirst({ where: { id, companyId } });
    if (!customer) throw notFound();
    const balance = await balanceOf(tx, companyId, id);
    if (amount > balance) {
      throw new AppError(
        balance > 0 ? `El abono es mayor que la deuda (${balance})` : 'Este cliente no tiene deuda pendiente',
        400,
        'PAYMENT_EXCEEDS_BALANCE',
      );
    }
    const session = method === 'CASH'
      ? await cashService.requireOpenSession(tx, { companyId, userId }, 'Abre la caja antes de recibir un abono en efectivo')
      : await cashService.findOpenSession(tx, { companyId, userId });
    const payment = await tx.customerPayment.create({
      data: { companyId, customerId: id, createdById: userId, cashSessionId: session?.id ?? null, amount, method, notes: notes || null },
    });
    // Pagó todo: la fecha de pago acordada ya no aplica.
    if (round2(balance - amount) <= 0 && customer.paymentDueDate) {
      await tx.customer.update({ where: { id }, data: { paymentDueDate: null } });
    }
    return payment;
  });
};

module.exports = { createCustomer, listCustomers, listDebtors, updateCustomer, deleteCustomer, getAccount, addPayment };
