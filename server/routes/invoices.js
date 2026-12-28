import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import prisma from '../db/prisma.js';
import { requireAdmin } from '../middleware/auth.js';
import { ApiError } from '../middleware/errorHandler.js';
import { recordAuditEvent } from '../models/AuditLog.js';
import { runInvoiceVerificationAgent } from '../services/verificationAgent.js';

const UPLOAD_DIR = path.resolve('server/uploads');
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const ALLOWED_MIME = new Set([
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
  'text/plain',
  'application/json',
  'text/csv',
]);

const upload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, UPLOAD_DIR),
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname).toLowerCase() || '.bin';
      cb(null, `${randomUUID()}${ext}`);
    },
  }),
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (ALLOWED_MIME.has(file.mimetype)) return cb(null, true);
    return cb(new ApiError(400, 'Unsupported file type. Upload PDF, JPG, PNG, WEBP, TXT, CSV, or JSON.'));
  },
});

const uploadBodySchema = z.object({
  workflowType: z.enum(['DIRECT', 'VERIFIED_PO']).default('DIRECT'),
  invoiceNumber: z.string().trim().optional().default(''),
  invoiceDate: z.string().trim().optional().default(''),
  category: z.string().trim().optional().default('General Purchases'),
  supplierId: z.string().trim().optional().default(''),
  purchaseOrderId: z.string().trim().optional().default(''),
  taxableAmount: z.string().optional().default(''),
  gstRate: z.coerce.number().min(0).max(28).default(18),
  notes: z.string().trim().optional().default(''),
});

const patchInvoiceSchema = z.object({
  status: z.enum(['RECORDED', 'VERIFIED', 'NEEDS_REVIEW', 'DISCREPANCY', 'APPROVED', 'REJECTED']).optional(),
  aiSummary: z.string().trim().max(1000).optional(),
});

export function createInvoicesRouter() {
  const router = Router();
  router.use(requireAdmin);

  router.get('/ai-usage', async (req, res, next) => {
    try {
      const agg = await prisma.aiUsageLog.aggregate({
        where: { companyId: req.user.companyId },
        _count: { id: true },
        _sum: { totalTokens: true, estimatedCostInr: true },
        _avg: { latencyMs: true },
      });
      res.status(200).json({
        runs: agg._count.id || 0,
        totalTokens: agg._sum.totalTokens || 0,
        totalCostInr: Number((agg._sum.estimatedCostInr || 0).toFixed(4)),
        avgLatencyMs: Math.round(agg._avg.latencyMs || 0),
      });
    } catch (err) {
      return next(err);
    }
  });

  router.get('/', async (req, res, next) => {
    try {
      const companyId = req.user.companyId;
      const search = String(req.query.search || '').trim();
      const workflowType = String(req.query.workflowType || 'ALL').trim();
      const page = Math.max(1, Number.parseInt(String(req.query.page || '1'), 10) || 1);
      const limit = Math.min(50, Math.max(1, Number.parseInt(String(req.query.limit || '10'), 10) || 10));

      const where = {
        companyId,
        ...(workflowType === 'DIRECT' || workflowType === 'VERIFIED_PO' ? { workflowType } : {}),
        ...(search
          ? {
              OR: [
                { invoiceNumber: { contains: search } },
                { originalFileName: { contains: search } },
                { category: { contains: search } },
                { supplier: { name: { contains: search } } },
              ],
            }
          : {}),
      };

      const [total, invoices] = await Promise.all([
        prisma.invoice.count({ where }),
        prisma.invoice.findMany({
          where,
          include: {
            supplier: { select: { id: true, name: true } },
            purchaseOrder: { select: { id: true, poNumber: true } },
            items: true,
            discrepancies: true,
            _count: { select: { items: true, discrepancies: true } },
          },
          orderBy: { invoiceDate: 'desc' },
          skip: (page - 1) * limit,
          take: limit,
        }),
      ]);

      res.status(200).json({
        invoices,
        pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
      });
    } catch (err) {
      return next(err);
    }
  });

  router.get('/:id', async (req, res, next) => {
    try {
      const invoice = await prisma.invoice.findFirst({
        where: { id: req.params.id, companyId: req.user.companyId },
        include: {
          supplier: true,
          purchaseOrder: { include: { items: true } },
          items: true,
          discrepancies: { orderBy: { createdAt: 'asc' } },
          aiUsageLogs: { orderBy: { createdAt: 'desc' }, take: 5 },
        },
      });
      if (!invoice) {
        return next(new ApiError(404, 'Invoice not found in your company workspace.'));
      }
      res.status(200).json({ invoice });
    } catch (err) {
      return next(err);
    }
  });

  // Standard single-response upload endpoint (used by API clients/tests)
  router.post('/upload', upload.single('document'), async (req, res, next) => {
    try {
      if (!req.file) {
        return next(new ApiError(400, 'Please select an invoice file to upload.'));
      }

      const data = uploadBodySchema.parse(req.body);
      const result = await runInvoiceVerificationAgent({
        companyId: req.user.companyId,
        user: req.user,
        file: req.file,
        data,
      });

      res.status(201).json({
        message: 'Invoice uploaded, extracted, and verified.',
        ...result,
      });
    } catch (err) {
      if (req.file?.path) fs.unlink(req.file.path, () => {});
      return next(err);
    }
  });

  // Real-time Server-Sent Events (SSE) multi-step verification stream
  router.post('/upload-stream', upload.single('document'), async (req, res, next) => {
    let data;
    try {
      if (!req.file) {
        return next(new ApiError(400, 'Please select an invoice file to upload.'));
      }
      data = uploadBodySchema.parse(req.body);
    } catch (err) {
      if (req.file?.path) fs.unlink(req.file.path, () => {});
      return next(err);
    }

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    let clientClosed = false;
    const sendSse = (eventName, payload) => {
      if (!clientClosed && !res.writableEnded) {
        res.write(formatSseFrame(eventName, payload));
      }
    };

    // Event loop macrotask keepalive cleared cleanly on stream finish/close
    const heartbeat = setInterval(() => {
      if (!clientClosed && !res.writableEnded) {
        res.write(': keepalive\n\n');
      }
    }, 10_000);

    req.on('close', () => {
      clientClosed = true;
      clearInterval(heartbeat);
    });

    try {
      const result = await runInvoiceVerificationAgent({
        companyId: req.user.companyId,
        user: req.user,
        file: req.file,
        data,
        onProgress: (stepPayload) => sendSse('step', stepPayload),
      });

      sendSse('complete', {
        message: 'Invoice uploaded, extracted, and verified.',
        ...result,
      });
    } catch (err) {
      if (req.file?.path) fs.unlink(req.file.path, () => {});
      sendSse('error', {
        error: err?.message || 'Invoice verification stream failed.',
      });
    } finally {
      clearInterval(heartbeat);
      if (!res.writableEnded) res.end();
    }
  });

  router.patch('/:id', async (req, res, next) => {
    try {
      const updates = patchInvoiceSchema.parse(req.body);
      const existing = await prisma.invoice.findFirst({
        where: { id: req.params.id, companyId: req.user.companyId },
      });
      if (!existing) {
        return next(new ApiError(404, 'Invoice not found in your company workspace.'));
      }

      const invoice = await prisma.invoice.update({
        where: { id: existing.id },
        data: {
          ...(updates.status ? { status: updates.status } : {}),
          ...(updates.aiSummary !== undefined ? { aiSummary: updates.aiSummary } : {}),
        },
        include: {
          supplier: true,
          purchaseOrder: { include: { items: true } },
          items: true,
          discrepancies: { orderBy: { createdAt: 'asc' } },
          aiUsageLogs: { orderBy: { createdAt: 'desc' }, take: 5 },
        },
      });

      void recordAuditEvent({
        companyId: req.user.companyId,
        actorId: req.user.id,
        actorEmail: req.user.email,
        actorName: req.user.name,
        action: 'INVOICE_STATUS_UPDATED',
        entityType: 'INVOICE',
        entityId: invoice.id,
        summary: `Updated invoice ${invoice.invoiceNumber} status to ${invoice.status}`,
        metadata: { invoiceNumber: invoice.invoiceNumber, status: invoice.status },
      });

      res.status(200).json({ invoice });
    } catch (err) {
      return next(err);
    }
  });

  router.patch('/:id/discrepancies/:discId/resolve', async (req, res, next) => {
    try {
      const companyId = req.user.companyId;
      const invoice = await prisma.invoice.findFirst({
        where: { id: req.params.id, companyId },
      });
      if (!invoice) {
        return next(new ApiError(404, 'Invoice not found in your workspace.'));
      }

      const disc = await prisma.discrepancy.findFirst({
        where: { id: req.params.discId, invoiceId: invoice.id },
      });
      if (!disc) {
        return next(new ApiError(404, 'Discrepancy record not found.'));
      }

      const updated = await prisma.$transaction(async (tx) => {
        await tx.discrepancy.update({
          where: { id: disc.id },
          data: {
            resolved: true,
            resolvedBy: req.user.name,
            resolvedAt: new Date(),
          },
        });

        const remaining = await tx.discrepancy.count({
          where: { invoiceId: invoice.id, resolved: false },
        });

        const nextStatus = remaining === 0 && invoice.status === 'DISCREPANCY' ? 'VERIFIED' : invoice.status;
        const savedInvoice = await tx.invoice.update({
          where: { id: invoice.id },
          data: { status: nextStatus },
          include: {
            supplier: true,
            purchaseOrder: { include: { items: true } },
            items: true,
            discrepancies: { orderBy: { createdAt: 'asc' } },
            aiUsageLogs: { orderBy: { createdAt: 'desc' }, take: 5 },
          },
        });

        if (remaining === 0 && invoice.purchaseOrderId) {
          await tx.purchaseOrder.update({
            where: { id: invoice.purchaseOrderId },
            data: { status: 'MATCHED' },
          });
        }

        return savedInvoice;
      });

      void recordAuditEvent({
        companyId,
        actorId: req.user.id,
        actorEmail: req.user.email,
        actorName: req.user.name,
        action: 'DISCREPANCY_RESOLVED',
        entityType: 'INVOICE',
        entityId: updated.id,
        summary: `Resolved ${disc.type} (${disc.itemName}) on ${updated.invoiceNumber} -> ${updated.status}`,
        metadata: {
          invoiceNumber: updated.invoiceNumber,
          discrepancyType: disc.type,
          financialImpact: disc.financialImpact,
          nextStatus: updated.status,
        },
      });

      res.status(200).json({ invoice: updated });
    } catch (err) {
      return next(err);
    }
  });

  router.delete('/:id', async (req, res, next) => {
    try {
      const existing = await prisma.invoice.findFirst({
        where: { id: req.params.id, companyId: req.user.companyId },
      });
      if (!existing) {
        return next(new ApiError(404, 'Invoice not found in your workspace.'));
      }

      await prisma.invoice.delete({ where: { id: existing.id } });
      if (existing.storedFileName) {
        fs.unlink(path.join(UPLOAD_DIR, existing.storedFileName), () => {});
      }

      res.status(200).json({ message: 'Invoice removed.' });
    } catch (err) {
      return next(err);
    }
  });

  return router;
}

// Hoisted SSE formatter declared below router
function formatSseFrame(eventName, payload) {
  return `event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`;
}