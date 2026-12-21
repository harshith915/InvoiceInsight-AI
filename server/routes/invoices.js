import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import prisma from '../db/prisma.js';
import { requireAdmin } from '../middleware/auth.js';
import { ApiError } from '../middleware/errorHandler.js';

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
    if (ALLOWED_MIME.has(file.mimetype)) {
      return cb(null, true);
    }
    return cb(new ApiError(400, 'Unsupported file type. Upload PDF, JPG, PNG, WEBP, TXT, CSV, or JSON.'));
  },
});

const uploadBodySchema = z.object({
  workflowType: z.enum(['DIRECT', 'VERIFIED_PO']).default('DIRECT'),
  invoiceNumber: z.string().trim().min(2, 'Invoice number is required.'),
  invoiceDate: z.string().trim().optional(),
  category: z.string().trim().optional().default('General Purchases'),
  supplierId: z.string().trim().optional().default(''),
  purchaseOrderId: z.string().trim().optional().default(''),
  taxableAmount: z.coerce.number().nonnegative('Taxable amount cannot be negative.').default(0),
  gstRate: z.coerce.number().min(0).max(28).default(18),
  notes: z.string().trim().optional().default(''),
});

export function createInvoicesRouter() {
  const router = Router();
  router.use(requireAdmin);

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
            _count: { select: { items: true, discrepancies: true } },
          },
          orderBy: { invoiceDate: 'desc' },
          skip: (page - 1) * limit,
          take: limit,
        }),
      ]);

      res.status(200).json({
        invoices,
        pagination: {
          page,
          limit,
          total,
          totalPages: Math.max(1, Math.ceil(total / limit)),
        },
      });
    } catch (err) {
      return next(err);
    }
  });

  router.post('/upload', upload.single('document'), async (req, res, next) => {
    try {
      if (!req.file) {
        return next(new ApiError(400, 'Please select an invoice file to upload (PDF, JPG, PNG, TXT, or CSV).'));
      }

      const data = uploadBodySchema.parse(req.body);
      const companyId = req.user.companyId;

      const duplicate = await prisma.invoice.findFirst({
        where: { companyId, invoiceNumber: data.invoiceNumber },
      });
      if (duplicate) {
        fs.unlink(req.file.path, () => {});
        return next(new ApiError(409, `Invoice "${data.invoiceNumber}" is already uploaded in your workspace.`));
      }

      let validSupplierId = null;
      if (data.supplierId) {
        const sup = await prisma.supplier.findFirst({ where: { id: data.supplierId, companyId } });
        if (!sup) {
          fs.unlink(req.file.path, () => {});
          return next(new ApiError(404, 'Selected supplier was not found in your company.'));
        }
        validSupplierId = sup.id;
      }

      let validPoId = null;
      if (data.workflowType === 'VERIFIED_PO' && data.purchaseOrderId) {
        const po = await prisma.purchaseOrder.findFirst({ where: { id: data.purchaseOrderId, companyId } });
        if (!po) {
          fs.unlink(req.file.path, () => {});
          return next(new ApiError(404, 'Selected Purchase Order was not found in your company.'));
        }
        validPoId = po.id;
        if (!validSupplierId) validSupplierId = po.supplierId;
      }

      const totalTax = Number(((data.taxableAmount * data.gstRate) / 100).toFixed(2));
      const cgst = Number((totalTax / 2).toFixed(2));
      const sgst = Number((totalTax - cgst).toFixed(2));
      const totalAmount = Number((data.taxableAmount + totalTax).toFixed(2));

      const parsedDate = data.invoiceDate ? new Date(data.invoiceDate) : new Date();
      const invoiceDate = Number.isNaN(parsedDate.getTime()) ? new Date() : parsedDate;

      const invoice = await prisma.invoice.create({
        data: {
          companyId,
          supplierId: validSupplierId,
          purchaseOrderId: validPoId,
          createdById: req.user.id,
          invoiceNumber: data.invoiceNumber,
          invoiceDate,
          workflowType: data.workflowType,
          category: data.category,
          status: data.workflowType === 'DIRECT' ? 'RECORDED' : 'NEEDS_REVIEW',
          originalFileName: req.file.originalname,
          storedFileName: req.file.filename,
          mimeType: req.file.mimetype,
          fileSize: req.file.size,
          taxableAmount: Number(data.taxableAmount.toFixed(2)),
          cgst,
          sgst,
          igst: 0,
          totalAmount,
          aiSummary:
            data.notes ||
            (data.workflowType === 'DIRECT'
              ? 'Direct invoice file uploaded into purchase ledger.'
              : 'Uploaded for Purchase Order verification.'),
        },
        include: {
          supplier: { select: { id: true, name: true } },
          purchaseOrder: { select: { id: true, poNumber: true } },
          _count: { select: { items: true, discrepancies: true } },
        },
      });

      res.status(201).json({
        message: 'Invoice uploaded and saved cleanly.',
        invoice,
      });
    } catch (err) {
      if (req.file?.path) fs.unlink(req.file.path, () => {});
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
