import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import prisma from '../db/prisma.js';
import { requireAdmin } from '../middleware/auth.js';
import { ApiError } from '../middleware/errorHandler.js';
import { extractStructuredInvoice } from '../services/aiProvider.js';
import { runVerificationTools } from '../services/aiTools.js';
import { recordAuditEvent } from '../models/AuditLog.js';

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

  router.post('/upload', upload.single('document'), async (req, res, next) => {
    try {
      if (!req.file) {
        return next(new ApiError(400, 'Please select an invoice file to upload.'));
      }

      const data = uploadBodySchema.parse(req.body);
      const companyId = req.user.companyId;

      let validSupplier = null;
      if (data.supplierId) {
        validSupplier = await prisma.supplier.findFirst({ where: { id: data.supplierId, companyId } });
        if (!validSupplier) {
          fs.unlink(req.file.path, () => {});
          return next(new ApiError(404, 'Selected supplier was not found in your company.'));
        }
      }

      let validPo = null;
      if (data.workflowType === 'VERIFIED_PO' && data.purchaseOrderId) {
        validPo = await prisma.purchaseOrder.findFirst({
          where: { id: data.purchaseOrderId, companyId },
          include: { supplier: true },
        });
        if (!validPo) {
          fs.unlink(req.file.path, () => {});
          return next(new ApiError(404, 'Selected Purchase Order was not found in your company.'));
        }
        if (!validSupplier && validPo.supplier) validSupplier = validPo.supplier;
      }

      const aiResult = await extractStructuredInvoice({
        filePath: req.file.path,
        fileName: req.file.originalname,
        mimeType: req.file.mimetype,
        workflowType: data.workflowType,
        hints: {
          invoiceNumber: data.invoiceNumber || undefined,
          invoiceDate: data.invoiceDate || undefined,
          category: data.category,
          supplierName: validSupplier?.name,
          supplierGstin: validSupplier?.gstin,
          poNumber: validPo?.poNumber,
          taxableAmount: data.taxableAmount ? Number(data.taxableAmount) : undefined,
          gstRate: data.gstRate,
        },
      });

      const ext = aiResult.extracted;
      const finalInvoiceNumber = (data.invoiceNumber || ext.invoiceNumber).trim();

      const duplicate = await prisma.invoice.findFirst({
        where: { companyId, invoiceNumber: finalInvoiceNumber },
      });
      if (duplicate) {
        fs.unlink(req.file.path, () => {});
        return next(new ApiError(409, `Invoice "${finalInvoiceNumber}" already exists in your workspace.`));
      }

      const verifyResult = await runVerificationTools(prisma, {
        companyId,
        workflowType: data.workflowType,
        purchaseOrderId: validPo?.id || null,
        extracted: ext,
      });

      const linkedPoId = validPo?.id || verifyResult.po?.id || null;
      const linkedSupplierId = validSupplier?.id || verifyResult.po?.supplierId || null;

      let computedStatus = 'RECORDED';
      if (data.workflowType === 'VERIFIED_PO') {
        computedStatus = verifyResult.discrepancies.length > 0 ? 'DISCREPANCY' : 'VERIFIED';
      }

      const parsedDate = new Date(data.invoiceDate || ext.invoiceDate);
      const invoiceDate = Number.isNaN(parsedDate.getTime()) ? new Date() : parsedDate;

      const mappedItems = ext.lineItems.map((item) => {
        const lineBase = Number(item.invoicedQty) * Number(item.unitPrice);
        const taxAmount = item.taxAmount ?? Number(((lineBase * item.gstRate) / 100).toFixed(2));
        const lineTotal = item.lineTotal ?? Number((lineBase + taxAmount).toFixed(2));
        return {
          itemName: item.itemName,
          hsnCode: item.hsnCode || '2106',
          unit: item.unit || 'pcs',
          invoicedQty: Number(item.invoicedQty),
          unitPrice: Number(item.unitPrice),
          gstRate: Number(item.gstRate),
          taxAmount,
          lineTotal,
        };
      });

      const extractionMode =
        aiResult.provider === 'gemini'
          ? 'GEMINI'
          : aiResult.provider === 'openai'
            ? 'OPENAI'
            : 'LOCAL_DETERMINISTIC';

      const invoice = await prisma.$transaction(async (tx) => {
        const created = await tx.invoice.create({
          data: {
            companyId,
            supplierId: linkedSupplierId,
            purchaseOrderId: linkedPoId,
            createdById: req.user.id,
            invoiceNumber: finalInvoiceNumber,
            invoiceDate,
            workflowType: data.workflowType,
            category: ext.category || data.category,
            status: computedStatus,
            originalFileName: req.file.originalname,
            storedFileName: req.file.filename,
            mimeType: req.file.mimetype,
            fileSize: req.file.size,
            taxableAmount: Number(ext.taxableAmount.toFixed(2)),
            cgst: Number(ext.cgst.toFixed(2)),
            sgst: Number(ext.sgst.toFixed(2)),
            igst: Number(ext.igst.toFixed(2)),
            totalAmount: Number(ext.totalAmount.toFixed(2)),
            discrepancyCount: verifyResult.discrepancies.length,
            extractionMode,
            aiSummary: data.notes || ext.summary || 'Structured invoice extracted and verified.',
            extractedJson: JSON.stringify(ext),
            toolTraceJson: JSON.stringify(verifyResult.toolTrace),
            items: { create: mappedItems },
            discrepancies: verifyResult.discrepancies.length
              ? { create: verifyResult.discrepancies }
              : undefined,
          },
          include: {
            supplier: { select: { id: true, name: true } },
            purchaseOrder: { select: { id: true, poNumber: true } },
            items: true,
            discrepancies: true,
            _count: { select: { items: true, discrepancies: true } },
          },
        });

        if (linkedPoId && data.workflowType === 'VERIFIED_PO') {
          await tx.purchaseOrder.update({
            where: { id: linkedPoId },
            data: { status: verifyResult.discrepancies.length > 0 ? 'DISCREPANCY' : 'MATCHED' },
          });
        }

        await tx.aiUsageLog.create({
          data: {
            companyId,
            userId: req.user.id,
            invoiceId: created.id,
            operation: 'INVOICE_EXTRACTION',
            provider: aiResult.provider,
            model: aiResult.model,
            promptTokens: aiResult.promptTokens,
            completionTokens: aiResult.completionTokens,
            totalTokens: aiResult.promptTokens + aiResult.completionTokens,
            estimatedCostInr: aiResult.estimatedCostInr,
            latencyMs: aiResult.latencyMs,
          },
        });

        return created;
      });

      void recordAuditEvent({
        companyId,
        actorId: req.user.id,
        actorEmail: req.user.email,
        actorName: req.user.name,
        action: 'INVOICE_UPLOADED',
        entityType: 'INVOICE',
        entityId: invoice.id,
        summary: `Uploaded ${invoice.invoiceNumber} (${invoice.workflowType} -> ${invoice.status})`,
        metadata: {
          invoiceNumber: invoice.invoiceNumber,
          workflowType: invoice.workflowType,
          status: invoice.status,
          discrepancyCount: invoice.discrepancyCount,
          provider: aiResult.provider,
          latencyMs: aiResult.latencyMs,
        },
      });

      res.status(201).json({
        message: 'Invoice uploaded, extracted, and verified.',
        invoice,
        telemetry: {
          provider: aiResult.provider,
          model: aiResult.model,
          totalTokens: aiResult.promptTokens + aiResult.completionTokens,
          estimatedCostInr: aiResult.estimatedCostInr,
          latencyMs: aiResult.latencyMs,
        },
      });
    } catch (err) {
      if (req.file?.path) fs.unlink(req.file.path, () => {});
      return next(err);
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