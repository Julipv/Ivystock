const express = require('express');
const router = express.Router();
const { requireAuth, requireRoles } = require('../../core/middlewares/authenticate');
const { SALE_ROLES, MANAGER_ROLES } = require('../../shared/constants/roles.constants');
const controller = require('./customers.controller');

router.use(requireAuth);

router.get('/', controller.list);
router.get('/debtors', controller.debtors);
router.post('/', requireRoles(...SALE_ROLES), controller.create);
router.patch('/:id', requireRoles(...SALE_ROLES), controller.update);
router.get('/:id/account', controller.account);
router.post('/:id/payments', requireRoles(...SALE_ROLES), controller.addPayment);
router.delete('/:id', requireRoles(...MANAGER_ROLES), controller.remove);

module.exports = router;
