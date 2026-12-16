const customersService = require('./customers.service');

const list = async (req, res, next) => {
  try {
    res.json({ status: 'success', data: await customersService.listCustomers(req.user.companyId) });
  } catch (e) { next(e); }
};

const debtors = async (req, res, next) => {
  try {
    res.json({ status: 'success', data: await customersService.listDebtors(req.user.companyId) });
  } catch (e) { next(e); }
};

const create = async (req, res, next) => {
  try {
    res.status(201).json({ status: 'success', data: await customersService.createCustomer(req.user.companyId, req.body) });
  } catch (e) { next(e); }
};

const update = async (req, res, next) => {
  try {
    res.json({ status: 'success', data: await customersService.updateCustomer(req.user.companyId, req.params.id, req.body) });
  } catch (e) { next(e); }
};

const remove = async (req, res, next) => {
  try {
    await customersService.deleteCustomer(req.user.companyId, req.params.id);
    res.status(204).json({ status: 'success' });
  } catch (e) { next(e); }
};

const account = async (req, res, next) => {
  try {
    res.json({ status: 'success', data: await customersService.getAccount(req.user.companyId, req.params.id) });
  } catch (e) { next(e); }
};

const addPayment = async (req, res, next) => {
  try {
    res.status(201).json({ status: 'success', data: await customersService.addPayment(req.user, req.params.id, req.body) });
  } catch (e) { next(e); }
};

module.exports = { list, debtors, create, update, remove, account, addPayment };
