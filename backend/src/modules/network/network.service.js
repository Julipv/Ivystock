const crypto = require('crypto');
const { z } = require('zod');
const AppError = require('../../core/errors/AppError');
const validate = require('../../core/validation/validate');
const networkRepository = require('./network.repository');
const prisma = require('../../core/database/prisma');
const { findActiveUserWithRole } = require('../../core/security/users');
const { SALE_ROLES } = require('../../shared/constants/roles.constants');
const { generateNodeToken, hashNodeToken } = require('../../core/security/nodeTokens');
const { masterIdFor } = require('../../core/network/beacon');
const { createPairingCode, consumePairingCode } = require('./pairing');

const registerNodeSchema = z.object({
  name: z.string().trim().min(2).max(80),
  role: z.enum(['MASTER', 'SECONDARY']),
  endpoint: z.url().nullish(),
});

const operationsSchema = z.array(z.object({}).loose()).max(200);

const sanitizeNode = (node) => {
  if (!node) return node;
  const { tokenHash, ...safeNode } = node;
  return safeNode;
};

const registerNode = async (companyId, body) => {
  const { name, role, endpoint } = validate(registerNodeSchema, body);

  const node = await networkRepository.createNode({
    companyId,
    name,
    role,
    endpoint: endpoint || null,
    syncMode: 'BOTH',
    status: 'OFFLINE',
    metadata: {},
  });

  const { token, tokenHash } = generateNodeToken();
  const updatedNode = await networkRepository.setNodeToken(node.id, tokenHash);

  // El token en texto plano solo se muestra una vez, en la respuesta de este registro.
  return { ...sanitizeNode(updatedNode), token };
};

const pairSchema = z.object({
  code: z.string().regex(/^\d{6}$/),
  name: z.string().trim().min(2).max(80),
});

// La caja cambia el código por su token; no se copian IPs ni tokens a mano.
const pairNode = async (body) => {
  const { code, name } = validate(pairSchema, body);
  const companyId = consumePairingCode(code);
  const { token, ...node } = await registerNode(companyId, { name, role: 'SECONDARY' });
  return { node, token, masterId: masterIdFor(companyId) };
};

const proofSchema = z.object({
  nodeId: z.uuid(),
  nonce: z.string().min(16).max(128),
});

// La Master demuestra que es la verdadera sin que la caja le envíe su token:
// solo ella guarda sha256(token) para firmar el reto.
const proveIdentity = async (body) => {
  const { nodeId, nonce } = validate(proofSchema, body);
  const node = await prisma.node.findUnique({ where: { id: nodeId }, select: { tokenHash: true } });
  if (!node?.tokenHash) throw new AppError('La caja no existe en esta Master', 404);
  return { proof: crypto.createHmac('sha256', node.tokenHash).update(nonce).digest('hex') };
};

const rotateNodeToken = async (companyId, nodeId) => {
  const node = await networkRepository.findNodeById(companyId, nodeId);
  if (!node) {
    throw new AppError('El nodo solicitado no existe', 404);
  }

  const { token, tokenHash } = generateNodeToken();
  const updatedNode = await networkRepository.setNodeToken(nodeId, tokenHash);

  return { ...sanitizeNode(updatedNode), token };
};

const authenticateNode = async (token) => {
  const node = await networkRepository.findNodeByTokenHash(hashNodeToken(token));

  if (!node) {
    throw new AppError('Token de nodo inválido', 401);
  }

  if (node.status === 'PAUSED') {
    throw new AppError('El nodo está pausado', 403, 'NODE_PAUSED');
  }

  if (node.role === 'MASTER') {
    throw new AppError('Un nodo maestro no puede autenticarse con token', 403, 'NODE_NOT_SECONDARY');
  }

  return sanitizeNode(node);
};

const listNodes = async (companyId) => {
  const nodes = await networkRepository.listNodes(companyId);
  return nodes.map(sanitizeNode);
};

const heartbeatNode = async (companyId, nodeId, status, metadata) => {
  const node = await networkRepository.findNodeById(companyId, nodeId);
  if (!node) {
    throw new AppError('El nodo solicitado no existe', 404);
  }

  const updatedNode = await networkRepository.updateNodeStatus(companyId, nodeId, status || node.status, metadata || node.metadata || {});
  return sanitizeNode(updatedNode);
};

const queueSyncEvent = async ({ companyId, nodeId, eventType, entityType, entityId, payload }) => {
  if (!eventType || !entityType || !entityId) {
    throw new AppError('Faltan datos para registrar la sincronización', 400);
  }

  return networkRepository.enqueueSyncEvent({
    companyId,
    nodeId: nodeId || null,
    eventType,
    entityType,
    entityId,
    payload: payload || {},
  });
};

const listPendingSyncQueue = async (companyId) => {
  return networkRepository.listPendingSyncQueue(companyId);
};

const processSyncQueue = async (companyId, nodeId) => {
  const entries = await networkRepository.listPendingSyncQueue(companyId);

  const relevantEntries = nodeId
    ? entries.filter((entry) => !entry.nodeId || entry.nodeId === nodeId)
    : entries;

  for (const entry of relevantEntries) {
    try {
      await networkRepository.markSyncEntryProcessed(entry.id);
    } catch (error) {
      await networkRepository.markSyncEntryFailed(entry.id, error.message);
    }
  }

  return relevantEntries;
};

// Un rechazo de negocio (4xx) no se arregla reintentando: queda para revisión manual.
const classifySyncError = (error) => ({
  status: error instanceof AppError && error.statusCode >= 400 && error.statusCode < 500 ? 'CONFLICT' : 'ERROR',
  code: error.code || null,
});

const resolveOperationUserId = (op, data) => {
  return op.user || op.userId || (data && data.userId) || (data && data.createdById) || null;
};

const submitSyncOperations = async (companyId, nodeId, rawOperations) => {
  const operations = validate(operationsSchema, rawOperations ?? []);

  const salesService = require('../sales/sales.service');
  const results = [];

  for (const op of operations) {
    const { idempotencyKey, type, data = {} } = op;
    const effectiveIdempotencyKey = idempotencyKey || data.idempotencyKey || null;

    if (type !== 'SALE') {
      results.push({
        idempotencyKey: effectiveIdempotencyKey,
        status: 'SKIPPED',
        code: null,
        reason: 'Tipo de operación no soportado',
        details: { type },
        result: null,
      });
      continue;
    }

    try {
      const operationUserId = resolveOperationUserId(op, data);

      if (!operationUserId) {
        throw new AppError('El usuario que registra la operación es obligatorio', 400, 'MISSING_USER');
      }

      await findActiveUserWithRole(prisma, {
        companyId,
        userId: operationUserId,
        roles: SALE_ROLES,
        forbiddenMessage: 'El usuario de la operación no tiene permisos para registrar ventas',
      });

      const payload = {
        companyId,
        idempotency_key: effectiveIdempotencyKey ?? undefined,
        customer_id: data.customerId || data.customer_id || null,
        payment_method: data.paymentMethod || data.payment_method || 'CASH',
        notes: data.notes ?? undefined,
        paid_amount: data.paidAmount ?? data.paid_amount ?? undefined,
        down_payment_method: data.downPaymentMethod ?? data.down_payment_method ?? undefined,
        items: data.items || [],
        soldAt: data.soldAt ?? undefined,
      };

      // Lo que llega por sincronización ya se cobró en la caja: se acepta y lo inusual queda por revisar.
      const sale = await salesService.createSale(payload, operationUserId, { nodeId, offline: true });

      results.push({
        idempotencyKey: effectiveIdempotencyKey,
        status: 'OK',
        code: null,
        reason: null,
        details: null,
        result: sale,
      });
    } catch (error) {
      const { status, code } = classifySyncError(error);
      results.push({
        idempotencyKey: effectiveIdempotencyKey,
        status,
        code,
        reason: error.message,
        details: { statusCode: error.statusCode || 500, entityType: 'SALE' },
        result: null,
      });
    }
  }

  const summary = results.reduce(
    (acc, entry) => {
      acc.processed += 1;
      if (entry.status === 'OK') acc.ok += 1;
      else if (entry.status === 'CONFLICT') acc.conflicts += 1;
      else if (entry.status === 'SKIPPED') acc.skipped += 1;
      else acc.errors += 1;
      return acc;
    },
    { processed: 0, ok: 0, conflicts: 0, errors: 0, skipped: 0 }
  );

  return { ...summary, results };
};

const listDiscrepancies = (companyId) =>
  prisma.syncDiscrepancy.findMany({
    where: { companyId, resolvedAt: null },
    include: {
      product: { select: { name: true, code: true } },
      sale: { select: { id: true, createdAt: true, node: { select: { name: true } } } },
    },
    orderBy: { createdAt: 'desc' },
  });

const resolveDiscrepancy = async (companyId, id, userId) => {
  const { count } = await prisma.syncDiscrepancy.updateMany({
    where: { id, companyId, resolvedAt: null },
    data: { resolvedAt: new Date(), resolvedById: userId },
  });
  if (!count) throw new AppError('La diferencia no existe o ya fue revisada', 404);
  return { id };
};

module.exports = {
  listDiscrepancies,
  resolveDiscrepancy,
  registerNode,
  createPairingCode,
  pairNode,
  proveIdentity,
  rotateNodeToken,
  authenticateNode,
  listNodes,
  heartbeatNode,
  queueSyncEvent,
  listPendingSyncQueue,
  processSyncQueue,
  submitSyncOperations,
};
