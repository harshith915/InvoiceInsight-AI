import mongoose from 'mongoose';
import { connectMongo, isMongoConnected } from '../db/mongo.js';

const SENSITIVE_META_KEYS = new Set([
  'password',
  'passwordhash',
  'token',
  'secret',
  'apikey',
  'gemini_api_key',
  'openai_api_key',
  'authorization',
  'extractedjson',
  'rawtext',
]);

// EMBEDDING: Actor snapshot stored directly inside each AuditLog (fast single-read display)
const actorSnapshotSchema = new mongoose.Schema(
  {
    userId: { type: String, required: true },
    name: { type: String, default: 'Admin', trim: true, maxlength: 120 },
    email: { type: String, required: true, trim: true, lowercase: true },
  },
  { _id: false }
);

// EMBEDDING: Inline revision trail capturing reviewer note edits inside the parent document
const auditRevisionSchema = new mongoose.Schema(
  {
    note: { type: String, required: true, trim: true, maxlength: 500 },
    updatedBy: { type: String, required: true, trim: true, lowercase: true },
    updatedAt: { type: Date, default: Date.now },
  },
  { _id: false }
);

const auditLogSchema = new mongoose.Schema(
  {
    // REFERENCING: Foreign key reference back to Prisma SQL Company.id (1-to-many)
    companyId: {
      type: String,
      required: true,
      index: true,
    },
    // REFERENCING (MongoDB ObjectId ref): Optional parent audit log for follow-up chains (.populate())
    parentLogId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'AuditLog',
      default: null,
    },
    actorId: {
      type: String,
      required: true,
    },
    actorEmail: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
    },
    actorName: {
      type: String,
      default: 'Admin',
      trim: true,
      maxlength: 120,
    },
    actor: {
      type: actorSnapshotSchema,
      default: undefined,
    },
    action: {
      type: String,
      enum: [
        'INVOICE_UPLOADED',
        'DISCREPANCY_RESOLVED',
        'INVOICE_STATUS_UPDATED',
        'REPORT_EXPORTED',
        'COMPLIANCE_NOTE',
      ],
      required: true,
    },
    entityType: {
      type: String,
      enum: ['INVOICE', 'PURCHASE_ORDER', 'REPORT', 'WORKSPACE'],
      default: 'WORKSPACE',
    },
    entityId: {
      type: String,
      default: '',
      trim: true,
      maxlength: 120,
    },
    summary: {
      type: String,
      required: true,
      trim: true,
      maxlength: 500,
    },
    reviewNote: {
      type: String,
      default: '',
      trim: true,
      maxlength: 500,
    },
    revisions: {
      type: [auditRevisionSchema],
      default: [],
    },
    pinned: {
      type: Boolean,
      default: false,
    },
    metadata: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },
  },
  {
    timestamps: true,
    collection: 'audit_logs',
  }
);

auditLogSchema.index({ companyId: 1, createdAt: -1 });
auditLogSchema.index({ companyId: 1, pinned: -1, createdAt: -1 });

export const AuditLog =
  mongoose.models.AuditLog || mongoose.model('AuditLog', auditLogSchema);

// MongoDB Aggregation Pipeline: count & summarize activity per action for one company
export async function getAuditStatsPipeline(companyId) {
  const breakdown = await AuditLog.aggregate([
    { $match: { companyId } },
    {
      $group: {
        _id: '$action',
        totalCount: { $sum: 1 },
        pinnedCount: { $sum: { $cond: ['$pinned', 1, 0] } },
        latestAt: { $max: '$createdAt' },
      },
    },
    {
      $project: {
        _id: 0,
        action: '$_id',
        totalCount: 1,
        pinnedCount: 1,
        latestAt: 1,
      },
    },
    { $sort: { totalCount: -1, action: 1 } },
  ]);

  const totalLogs = breakdown.reduce((sum, row) => sum + row.totalCount, 0);
  return { totalLogs, breakdown };
}

// Calls hoisted helper sanitizeAuditMetadata declared below
export async function recordAuditEvent(payload) {
  try {
    const connected = isMongoConnected() || (await connectMongo());
    if (!connected) return null;

    const noteText = String(payload.reviewNote || '').slice(0, 500);
    return await AuditLog.create({
      companyId: payload.companyId,
      parentLogId: payload.parentLogId || null,
      actorId: payload.actorId,
      actorEmail: payload.actorEmail,
      actorName: payload.actorName || 'Admin',
      actor: {
        userId: payload.actorId,
        name: payload.actorName || 'Admin',
        email: payload.actorEmail,
      },
      action: payload.action,
      entityType: payload.entityType || 'WORKSPACE',
      entityId: payload.entityId || '',
      summary: String(payload.summary || '').slice(0, 500),
      reviewNote: noteText,
      revisions: noteText ? [{ note: noteText, updatedBy: payload.actorEmail }] : [],
      pinned: Boolean(payload.pinned),
      metadata: sanitizeAuditMetadata(payload.metadata),
    });
  } catch (err) {
    console.warn('[MongoDB] Audit log skipped:', err.message);
    return null;
  }
}

export function sanitizeAuditMetadata(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const clean = {};
  for (const [key, val] of Object.entries(raw)) {
    if (SENSITIVE_META_KEYS.has(key.toLowerCase())) continue;
    if (typeof val === 'string') {
      clean[key] = val.slice(0, 160);
    } else if (typeof val === 'number' || typeof val === 'boolean') {
      clean[key] = val;
    }
  }
  return clean;
}