import { z } from 'zod';

export const extractedLineItemSchema = z.object({
  itemName: z.string().trim().min(1),
  hsnCode: z.string().trim().optional().default('2106'),
  unit: z.string().trim().optional().default('pcs'),
  invoicedQty: z.coerce.number().positive(),
  unitPrice: z.coerce.number().nonnegative(),
  gstRate: z.coerce.number().min(0).max(28).default(18),
  taxAmount: z.coerce.number().nonnegative().optional(),
  lineTotal: z.coerce.number().nonnegative().optional(),
});

export const invoiceExtractionSchema = z.object({
  supplierName: z.string().trim().min(1).default('Direct Vendor'),
  supplierGstin: z.string().trim().optional().default(''),
  poNumber: z.string().trim().optional().default(''),
  invoiceNumber: z.string().trim().min(1),
  invoiceDate: z.string().trim().min(1),
  category: z.string().trim().optional().default('General Purchases'),
  currency: z.literal('INR').default('INR'),
  lineItems: z.array(extractedLineItemSchema).min(1),
  taxableAmount: z.coerce.number().nonnegative(),
  cgst: z.coerce.number().nonnegative().default(0),
  sgst: z.coerce.number().nonnegative().default(0),
  igst: z.coerce.number().nonnegative().default(0),
  totalAmount: z.coerce.number().nonnegative(),
  summary: z.string().trim().optional().default(''),
});