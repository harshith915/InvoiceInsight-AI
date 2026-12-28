import fs from 'node:fs';
import prisma from '../db/prisma.js';
import { ApiError } from '../middleware/errorHandler.js';
import { recordAuditEvent } from '../models/AuditLog.js';
import { extractStructuredInvoice } from './aiProvider.js';
import {
  lookupPurchaseOrder,
  getSupplierPriceHistory,
  verifyTaxCalculations,
  detectLineItemDiscrepancies,
} from './aiTools.js';

export async function runInvoiceVerificationAgent({
  companyId,
  user,
  file,
  data,
  onProgress = () => {},
}) {
  // Promises vs Callbacks: inspect file stats via Promisified callback wrapper
  const fileStats = await inspectFileStatsPromise(file.path);

  let validSupplier = null;
  if (data.supplierId) {
    validSupplier = await prisma.supplier.findFirst({ where: { id: data.supplierId, companyId } });
    if (!validSupplier) {
      fs.unlink(file.path, () => {});
      throw new ApiError(404, 'Selected supplier was not found in your company.');
    }
  }

  let validPo = null;
  if (data.workflowType === 'VERIFIED_PO' && data.purchaseOrderId) {
    validPo = await prisma.purchaseOrder.findFirst({
      where: { id: data.purchaseOrderId, companyId },
      include: { supplier: true },
    });
    if (!validPo) {
      fs.unlink(file.path, () => {});
      throw new ApiError(404, 'Selected Purchase Order was not found in your company.');
    }
    if (!validSupplier && validPo.supplier) validSupplier = validPo.supplier;
  }

  // STAGE 1: AI Extraction (calls hoisted buildStepPayload declared below)
  onProgress(
    buildStepPayload(
      1,
      'EXTRACT',
      'running',
      `Reading "${file.originalname}" (${Math.max(1, Math.round(fileStats.size / 1024))} KB)...`
    )
  );
  await yieldToEventLoop(50);

  const aiResult = await extractStructuredInvoice({
    filePath: file.path,
    fileName: file.originalname,
    mimeType: file.mimetype,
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
    fs.unlink(file.path, () => {});
    throw new ApiError(409, `Invoice "${finalInvoiceNumber}" already exists in your workspace.`);
  }

  onProgress(
    buildStepPayload(
      1,
      'EXTRACT',
      'done',
      `Extracted ${ext.lineItems.length} item(s) for ${finalInvoiceNumber}`,
      `Engine: ${aiResult.provider.toUpperCase()} (${aiResult.latencyMs}ms)`
    )
  );
  await yieldToEventLoop(50);

  // STAGE 2: PO Lookup & Historical Price Check
  onProgress(
    buildStepPayload(
      2,
      'PO_LOOKUP',
      'running',
      data.workflowType === 'VERIFIED_PO'
        ? 'Matching against Purchase Orders & supplier price history...'
        : 'Direct Upload selected — skipping mandatory PO lookup...'
    )
  );
  await yieldToEventLoop(50);

  const toolTrace = [];
  let po = null;
  let priceHistory = [];

  if (data.workflowType === 'VERIFIED_PO') {
    po = await lookupPurchaseOrder(prisma, {
      companyId,
      purchaseOrderId: validPo?.id || null,
      poNumber: ext.poNumber,
      supplierName: ext.supplierName,
    });
    toolTrace.push({
      tool: 'lookupPurchaseOrder',
      input: { poNumber: ext.poNumber || null, supplierName: ext.supplierName },
      outputSummary: po ? `Matched ${po.poNumber} (${po.items.length} items)` : 'No matching PO found',
    });

    priceHistory = await getSupplierPriceHistory(prisma, {
      companyId,
      supplierId: po?.supplierId,
      itemNames: ext.lineItems.map((i) => i.itemName),
    });
    toolTrace.push({
      tool: 'getSupplierPriceHistory',
      input: { supplierId: po?.supplierId || null, items: ext.lineItems.map((i) => i.itemName) },
      outputSummary: `Found ${priceHistory.length} historical line-item prices`,
    });
  }

  onProgress(
    buildStepPayload(
      2,
      'PO_LOOKUP',
      'done',
      data.workflowType === 'VERIFIED_PO'
        ? po
          ? `Matched ${po.poNumber} (${priceHistory.length} price history rows)`
          : 'No open PO found — will flag missing PO'
        : 'Direct Upload workflow confirmed'
    )
  );
  await yieldToEventLoop(50);

  // STAGE 3: GST Math & Line-Item Variance Check
  onProgress(
    buildStepPayload(3, 'AUDIT_VERIFY', 'running', 'Verifying CGST/SGST/IGST math and line-item rates...')
  );
  await yieldToEventLoop(50);

  const taxCheck = verifyTaxCalculations(ext);
  toolTrace.push({
    tool: 'verifyTaxCalculations',
    input: { taxableAmount: ext.taxableAmount, totalAmount: ext.totalAmount },
    outputSummary: taxCheck.taxMathValid
      ? `Tax math verified (Rs ${taxCheck.computedGrandTotal})`
      : `Tax mismatch detected (diff Rs ${taxCheck.totalDiff})`,
  });

  let discrepancies = [];
  if (data.workflowType === 'VERIFIED_PO') {
    discrepancies = detectLineItemDiscrepancies({ po, extracted: ext });
    if (!taxCheck.taxMathValid) {
      discrepancies.push({
        itemName: 'Invoice Tax / Grand Total',
        type: 'GST_MISMATCH',
        severity: 'HIGH',
        expectedValue: `Rs ${taxCheck.computedGrandTotal}`,
        actualValue: `Rs ${ext.totalAmount}`,
        financialImpact: Number((ext.totalAmount - taxCheck.computedGrandTotal).toFixed(2)),
        note: `Subtotal + GST computes to Rs ${taxCheck.computedGrandTotal}, but invoice states Rs ${ext.totalAmount}.`,
      });
    }
    toolTrace.push({
      tool: 'detectLineItemDiscrepancies',
      input: { purchaseOrderId: po?.id || null },
      outputSummary: `Detected ${discrepancies.length} discrepancy finding(s)`,
    });
  }

  const linkedPoId = validPo?.id || po?.id || null;
  const linkedSupplierId = validSupplier?.id || po?.supplierId || null;

  let computedStatus = 'RECORDED';
  if (data.workflowType === 'VERIFIED_PO') {
    computedStatus = discrepancies.length > 0 ? 'DISCREPANCY' : 'VERIFIED';
  }

  onProgress(
    buildStepPayload(
      3,
      'AUDIT_VERIFY',
      'done',
      `Verification status: ${computedStatus}`,
      `${discrepancies.length} discrepancy finding(s)`
    )
  );
  await yieldToEventLoop(50);

  // STAGE 4: SQLite Transaction + MongoDB Audit Log
  onProgress(
    buildStepPayload(4, 'PERSIST', 'running', 'Saving SQL records, AI cost telemetry & MongoDB audit log...')
  );

  const parsedDate = new Date(data.invoiceDate || ext.invoiceDate);
  const invoiceDate = Number.isNaN(parsedDate.getTime()) ? new Date() : parsedDate;

  // Calls hoisted helpers declared below
  const mappedItems = mapInvoiceItems(ext.lineItems);
  const extractionMode = resolveExtractionMode(aiResult.provider);

  const invoice = await prisma.$transaction(async (tx) => {
    const created = await tx.invoice.create({
      data: {
        companyId,
        supplierId: linkedSupplierId,
        purchaseOrderId: linkedPoId,
        createdById: user.id,
        invoiceNumber: finalInvoiceNumber,
        invoiceDate,
        workflowType: data.workflowType,
        category: ext.category || data.category,
        status: computedStatus,
        originalFileName: file.originalname,
        storedFileName: file.filename,
        mimeType: file.mimetype,
        fileSize: file.size,
        taxableAmount: Number(ext.taxableAmount.toFixed(2)),
        cgst: Number(ext.cgst.toFixed(2)),
        sgst: Number(ext.sgst.toFixed(2)),
        igst: Number(ext.igst.toFixed(2)),
        totalAmount: Number(ext.totalAmount.toFixed(2)),
        discrepancyCount: discrepancies.length,
        extractionMode,
        aiSummary: data.notes || ext.summary || 'Structured invoice extracted and verified.',
        extractedJson: JSON.stringify(ext),
        toolTraceJson: JSON.stringify(toolTrace),
        items: { create: mappedItems },
        discrepancies: discrepancies.length ? { create: discrepancies } : undefined,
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
        data: { status: discrepancies.length > 0 ? 'DISCREPANCY' : 'MATCHED' },
      });
    }

    await tx.aiUsageLog.create({
      data: {
        companyId,
        userId: user.id,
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
    actorId: user.id,
    actorEmail: user.email,
    actorName: user.name,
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

  onProgress(
    buildStepPayload(4, 'PERSIST', 'done', `Saved ${invoice.invoiceNumber} & telemetry cleanly`)
  );

  return {
    invoice,
    telemetry: {
      provider: aiResult.provider,
      model: aiResult.model,
      totalTokens: aiResult.promptTokens + aiResult.completionTokens,
      estimatedCostInr: aiResult.estimatedCostInr,
      latencyMs: aiResult.latencyMs,
    },
  };
}

// --- Promises vs Callbacks (Traditional Callback + Promise Wrapper) ---
export function inspectFileStatsWithCallback(filePath, callback) {
  fs.stat(filePath, (err, stats) => {
    if (err) return callback(err, null);
    return callback(null, { size: stats.size, isFile: stats.isFile() });
  });
}

export function inspectFileStatsPromise(filePath) {
  return new Promise((resolve, reject) => {
    inspectFileStatsWithCallback(filePath, (err, stats) => {
      if (err) return reject(err);
      return resolve(stats);
    });
  });
}

// --- Event Loop (Microtask queueMicrotask -> Macrotask setTimeout) ---
export function yieldToEventLoop(delayMs = 40) {
  return new Promise((resolve) => {
    queueMicrotask(() => {
      setTimeout(resolve, delayMs);
    });
  });
}

// --- JavaScript Hoisting (Function declarations hoisted above to runInvoiceVerificationAgent) ---
function buildStepPayload(step, stage, status, message, detail = '') {
  return {
    step,
    totalSteps: 4,
    stage,
    status,
    message,
    detail,
    timestamp: new Date().toISOString(),
  };
}

function mapInvoiceItems(lineItems) {
  return lineItems.map((item) => {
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
}

function resolveExtractionMode(provider) {
  if (provider === 'gemini') return 'GEMINI';
  if (provider === 'openai') return 'OPENAI';
  return 'LOCAL_DETERMINISTIC';
}