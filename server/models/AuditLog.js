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

const auditLogSchema = new mongoose.Schema(
  {
    companyId: {
      type: String,
      required: true,
      index: true,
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

// Calls hoisted helper sanitizeAuditMetadata declared below
export async function recordAuditEvent(payload) {
  try {
    const connected = isMongoConnected() || (await connectMongo());
    if (!connected) return null;

    return await AuditLog.create({
      companyId: payload.companyId,
      actorId: payload.actorId,
      actorEmail: payload.actorEmail,
      actorName: payload.actorName || 'Admin',
      action: payload.action,
      entityType: payload.entityType || 'WORKSPACE',
      entityId: payload.entityId || '',
      summary: String(payload.summary || '').slice(0, 500),
      reviewNote: String(payload.reviewNote || '').slice(0, 500),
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