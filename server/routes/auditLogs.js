import { Router } from 'express';
import mongoose from 'mongoose';
import { z } from 'zod';
import { connectMongo, isMongoConnected } from '../db/mongo.js';
import { requireAdmin } from '../middleware/auth.js';
import { ApiError } from '../middleware/errorHandler.js';
import { AuditLog, sanitizeAuditMetadata } from '../models/AuditLog.js';

const ACTION_VALUES = [
  'INVOICE_UPLOADED',
  'DISCREPANCY_RESOLVED',
  'INVOICE_STATUS_UPDATED',
  'REPORT_EXPORTED',
  'COMPLIANCE_NOTE',
];

const ENTITY_VALUES = ['INVOICE', 'PURCHASE_ORDER', 'REPORT', 'WORKSPACE'];

const listQuerySchema = z.object({
  action: z.enum(['ALL', ...ACTION_VALUES]).default('ALL'),
  limit: z.coerce.number().int().min(1).max(100).default(30),
});

const createAuditSchema = z.object({
  action: z.enum(ACTION_VALUES).default('COMPLIANCE_NOTE'),
  entityType: z.enum(ENTITY_VALUES).default('WORKSPACE'),
  entityId: z.string().trim().max(120).optional().default(''),
  summary: z.string().trim().min(3, 'Summary must be at least 3 characters.').max(500),
  reviewNote: z.string().trim().max(500).optional().default(''),
  pinned: z.boolean().optional().default(false),
  metadata: z.record(z.string(), z.unknown()).optional().default({}),
});

const updateAuditSchema = z
  .object({
    summary: z.string().trim().min(3).max(500).optional(),
    reviewNote: z.string().trim().max(500).optional(),
    pinned: z.boolean().optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'Provide at least one field (summary, reviewNote, or pinned) to update.',
  });

async function ensureMongoConnected(_req, _res, next) {
  const ready = isMongoConnected() || (await connectMongo());
  if (!ready) {
    return next(
      new ApiError(
        503,
        'MongoDB is not connected. Set a valid MONGODB_URI in .env to use Audit Logs.'
      )
    );
  }
  return next();
}

export function createAuditLogsRouter() {
  const router = Router();
  router.use(requireAdmin);
  router.use(ensureMongoConnected);

  // READ: List audit logs isolated to req.user.companyId
  router.get('/', async (req, res, next) => {
    try {
      const { action, limit } = listQuerySchema.parse(req.query);
      const filter = {
        companyId: req.user.companyId,
        ...(action !== 'ALL' ? { action } : {}),
      };

      const logs = await AuditLog.find(filter)
        .sort({ pinned: -1, createdAt: -1 })
        .limit(limit)
        .lean();

      res.status(200).json({ logs, count: logs.length });
    } catch (err) {
      return next(err);
    }
  });

  // CREATE: Insert a validated company audit log or compliance note
  router.post('/', async (req, res, next) => {
    try {
      const data = createAuditSchema.parse(req.body);
      const created = await AuditLog.create({
        companyId: req.user.companyId,
        actorId: req.user.id,
        actorEmail: req.user.email,
        actorName: req.user.name,
        action: data.action,
        entityType: data.entityType,
        entityId: data.entityId,
        summary: data.summary,
        reviewNote: data.reviewNote,
        pinned: data.pinned,
        metadata: sanitizeAuditMetadata(data.metadata),
      });

      res.status(201).json({ log: created });
    } catch (err) {
      return next(err);
    }
  });

  // UPDATE: Verify company ownership before updating summary, reviewNote, or pinned state
  router.patch('/:id', async (req, res, next) => {
    try {
      if (!mongoose.isValidObjectId(req.params.id)) {
        return next(new ApiError(400, 'Invalid audit log ID format.'));
      }

      const updates = updateAuditSchema.parse(req.body);
      const updated = await AuditLog.findOneAndUpdate(
        { _id: req.params.id, companyId: req.user.companyId },
        { $set: updates },
        { new: true, runValidators: true }
      );

      if (!updated) {
        return next(new ApiError(404, 'Audit log not found in your company workspace.'));
      }

      res.status(200).json({ log: updated });
    } catch (err) {
      return next(err);
    }
  });

  // DELETE: Verify company ownership before deleting an audit log entry
  router.delete('/:id', async (req, res, next) => {
    try {
      if (!mongoose.isValidObjectId(req.params.id)) {
        return next(new ApiError(400, 'Invalid audit log ID format.'));
      }

      const deleted = await AuditLog.findOneAndDelete({
        _id: req.params.id,
        companyId: req.user.companyId,
      });

      if (!deleted) {
        return next(new ApiError(404, 'Audit log not found in your company workspace.'));
      }

      res.status(200).json({ message: 'Audit log entry removed.', id: req.params.id });
    } catch (err) {
      return next(err);
    }
  });

  return router;
}
