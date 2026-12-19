import { Router } from 'express';
import { z } from 'zod';
import prisma from '../db/prisma.js';
import { requireAdmin } from '../middleware/auth.js';
import { ApiError } from '../middleware/errorHandler.js';

const createSupplierSchema = z.object({
  name: z.string().trim().min(2, 'Supplier name must be at least 2 characters.'),
  gstin: z.string().trim().min(5, 'Enter a valid GSTIN or tax ID.'),
  category: z.string().trim().min(2, 'Category is required.'),
  contactEmail: z.string().trim().email('Enter a valid supplier contact email.'),
  paymentTerms: z.string().trim().optional().default('Net 30'),
  city: z.string().trim().optional().default('Mumbai'),
});

const poItemSchema = z.object({
  itemName: z.string().trim().min(1, 'Item name is required.'),
  hsnCode: z.string().trim().optional().default('2106'),
  unit: z.string().trim().optional().default('kg'),
  orderedQty: z.coerce.number().positive('Quantity must be greater than 0.'),
  unitPrice: z.coerce.number().nonnegative('Unit price cannot be negative.'),
  gstRate: z.coerce.number().min(0).max(28).default(18),
});

const createPoSchema = z.object({
  supplierId: z.string().trim().min(1, 'Select a supplier.'),
  poNumber: z.string().trim().min(2, 'PO number is required.'),
  orderDate: z.string().trim().optional(),
  notes: z.string().trim().optional().default(''),
  items: z.array(poItemSchema).min(1, 'Add at least one line item to the Purchase Order.'),
});

export function createProcurementRouter() {
  const router = Router();

  router.get('/suppliers', requireAdmin, async (req, res, next) => {
    try {
      const search = String(req.query.search || '').trim();
      const suppliers = await prisma.supplier.findMany({
        where: {
          companyId: req.user.companyId,
          ...(search
            ? {
                OR: [
                  { name: { contains: search } },
                  { category: { contains: search } },
                  { city: { contains: search } },
                ],
              }
            : {}),
        },
        include: {
          _count: { select: { purchaseOrders: true, invoices: true } },
        },
        orderBy: { createdAt: 'desc' },
      });

      res.status(200).json({ suppliers });
    } catch (err) {
      return next(err);
    }
  });

  router.post('/suppliers', requireAdmin, async (req, res, next) => {
    try {
      const data = createSupplierSchema.parse(req.body);
      const duplicate = await prisma.supplier.findFirst({
        where: { companyId: req.user.companyId, name: data.name },
      });
      if (duplicate) {
        return next(new ApiError(409, `Supplier "${data.name}" already exists in your company.`));
      }

      const supplier = await prisma.supplier.create({
        data: {
          ...data,
          companyId: req.user.companyId,
        },
        include: {
          _count: { select: { purchaseOrders: true, invoices: true } },
        },
      });

      res.status(201).json({ supplier });
    } catch (err) {
      return next(err);
    }
  });

  router.get('/purchase-orders', requireAdmin, async (req, res, next) => {
    try {
      const purchaseOrders = await prisma.purchaseOrder.findMany({
        where: { companyId: req.user.companyId },
        include: {
          supplier: { select: { id: true, name: true, gstin: true } },
          items: true,
          _count: { select: { invoices: true } },
        },
        orderBy: { orderDate: 'desc' },
      });

      res.status(200).json({ purchaseOrders });
    } catch (err) {
      return next(err);
    }
  });

  router.post('/purchase-orders', requireAdmin, async (req, res, next) => {
    try {
      const data = createPoSchema.parse(req.body);

      const supplier = await prisma.supplier.findFirst({
        where: { id: data.supplierId, companyId: req.user.companyId },
      });
      if (!supplier) {
        return next(new ApiError(404, 'Selected supplier was not found in your workspace.'));
      }

      const duplicatePo = await prisma.purchaseOrder.findFirst({
        where: { companyId: req.user.companyId, poNumber: data.poNumber },
      });
      if (duplicatePo) {
        return next(new ApiError(409, `Purchase Order "${data.poNumber}" already exists.`));
      }

      let subtotal = 0;
      let taxAmount = 0;
      for (const item of data.items) {
        const lineBase = item.orderedQty * item.unitPrice;
        subtotal += lineBase;
        taxAmount += (lineBase * item.gstRate) / 100;
      }
      subtotal = Number(subtotal.toFixed(2));
      taxAmount = Number(taxAmount.toFixed(2));
      const totalAmount = Number((subtotal + taxAmount).toFixed(2));

      const parsedDate = data.orderDate ? new Date(data.orderDate) : new Date();
      const orderDate = Number.isNaN(parsedDate.getTime()) ? new Date() : parsedDate;

      const purchaseOrder = await prisma.purchaseOrder.create({
        data: {
          companyId: req.user.companyId,
          supplierId: supplier.id,
          poNumber: data.poNumber,
          orderDate,
          status: 'OPEN',
          subtotal,
          taxAmount,
          totalAmount,
          notes: data.notes || null,
          items: { create: data.items },
        },
        include: {
          supplier: { select: { id: true, name: true, gstin: true } },
          items: true,
          _count: { select: { invoices: true } },
        },
      });

      res.status(201).json({ purchaseOrder });
    } catch (err) {
      return next(err);
    }
  });

  return router;
}
