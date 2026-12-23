export const AI_TOOL_DECLARATIONS = [
  {
    name: 'lookupPurchaseOrder',
    description: 'Find the matching Purchase Order and its line items by PO number or supplier name.',
    parameters: { poNumber: 'string', supplierName: 'string' },
  },
  {
    name: 'getSupplierPriceHistory',
    description: 'Fetch past unit prices billed by this supplier for items on the invoice.',
    parameters: { supplierId: 'string', itemNames: 'string[]' },
  },
  {
    name: 'verifyTaxCalculations',
    description: 'Validate line-item subtotals, CGST/SGST/IGST math, and grand total.',
    parameters: { lineItems: 'array', taxableAmount: 'number', cgst: 'number', sgst: 'number', igst: 'number', totalAmount: 'number' },
  },
  {
    name: 'detectLineItemDiscrepancies',
    description: 'Compare extracted invoice quantities, rates, and GST % against the Purchase Order.',
    parameters: { purchaseOrderId: 'string', extracted: 'object' },
  },
];

export async function lookupPurchaseOrder(prisma, { companyId, purchaseOrderId, poNumber, supplierName }) {
  if (purchaseOrderId) {
    const byId = await prisma.purchaseOrder.findFirst({
      where: { id: purchaseOrderId, companyId },
      include: { items: true, supplier: true },
    });
    if (byId) return byId;
  }

  if (poNumber) {
    const exact = await prisma.purchaseOrder.findFirst({
      where: { companyId, poNumber: poNumber.trim() },
      include: { items: true, supplier: true },
    });
    if (exact) return exact;
  }

  if (supplierName) {
    const suppliers = await prisma.supplier.findMany({ where: { companyId } });
    const normalized = supplierName.toLowerCase();
    const matched = suppliers.find(
      (s) => s.name.toLowerCase().includes(normalized) || normalized.includes(s.name.toLowerCase())
    );
    if (matched) {
      return prisma.purchaseOrder.findFirst({
        where: { companyId, supplierId: matched.id },
        orderBy: { orderDate: 'desc' },
        include: { items: true, supplier: true },
      });
    }
  }
  return null;
}

export async function getSupplierPriceHistory(prisma, { companyId, supplierId, itemNames }) {
  if (!supplierId || !itemNames?.length) return [];
  const pastItems = await prisma.invoiceItem.findMany({
    where: {
      invoice: { companyId, supplierId },
      itemName: { in: itemNames },
    },
    include: { invoice: { select: { invoiceNumber: true, invoiceDate: true } } },
    orderBy: { invoice: { invoiceDate: 'desc' } },
    take: 15,
  });

  return pastItems.map((row) => ({
    itemName: row.itemName,
    unitPrice: row.unitPrice,
    invoiceNumber: row.invoice.invoiceNumber,
    invoiceDate: row.invoice.invoiceDate.toISOString().slice(0, 10),
  }));
}

export function verifyTaxCalculations({ lineItems, taxableAmount, cgst, sgst, igst, totalAmount }) {
  const computedTaxable = Number(
    lineItems.reduce((sum, item) => sum + Number(item.invoicedQty) * Number(item.unitPrice), 0).toFixed(2)
  );
  const computedTax = Number(
    lineItems
      .reduce((sum, item) => sum + (Number(item.invoicedQty) * Number(item.unitPrice) * Number(item.gstRate ?? 18)) / 100, 0)
      .toFixed(2)
  );
  const declaredTax = Number((Number(cgst || 0) + Number(sgst || 0) + Number(igst || 0)).toFixed(2));
  const computedGrandTotal = Number((computedTaxable + computedTax).toFixed(2));

  const taxableDiff = Math.abs(computedTaxable - Number(taxableAmount || 0));
  const taxDiff = Math.abs(computedTax - declaredTax);
  const totalDiff = Math.abs(computedGrandTotal - Number(totalAmount || 0));

  return {
    computedTaxable,
    computedTax,
    declaredTax,
    computedGrandTotal,
    taxMathValid: taxableDiff <= 2 && taxDiff <= 2 && totalDiff <= 2,
    taxableDiff: Number(taxableDiff.toFixed(2)),
    taxDiff: Number(taxDiff.toFixed(2)),
    totalDiff: Number(totalDiff.toFixed(2)),
  };
}

export function detectLineItemDiscrepancies({ po, extracted }) {
  const discrepancies = [];

  if (!po) {
    discrepancies.push({
      itemName: 'Purchase Order Reference',
      type: 'MISSING_PO',
      severity: 'MEDIUM',
      expectedValue: 'Valid company Purchase Order',
      actualValue: extracted.poNumber || 'None provided',
      financialImpact: 0,
      note: 'No matching Purchase Order found in workspace; finance review required.',
    });
    return discrepancies;
  }

  for (const invItem of extracted.lineItems) {
    const poItem = po.items.find(
      (p) => p.itemName.toLowerCase().trim() === invItem.itemName.toLowerCase().trim()
    );

    if (!poItem) {
      const impact = Number((invItem.invoicedQty * invItem.unitPrice).toFixed(2));
      discrepancies.push({
        itemName: invItem.itemName,
        type: 'UNORDERED_ITEM',
        severity: 'HIGH',
        expectedValue: 'Not on PO',
        actualValue: `${invItem.invoicedQty} ${invItem.unit} @ Rs ${invItem.unitPrice}`,
        financialImpact: impact,
        note: `Item "${invItem.itemName}" billed on invoice is not present on PO ${po.poNumber}.`,
      });
      continue;
    }

    if (Math.abs(invItem.invoicedQty - poItem.orderedQty) > 0.001) {
      const qtyDiff = invItem.invoicedQty - poItem.orderedQty;
      const impact = Number((qtyDiff * poItem.unitPrice).toFixed(2));
      discrepancies.push({
        itemName: invItem.itemName,
        type: 'QTY_MISMATCH',
        severity: Math.abs(qtyDiff) > 2 || qtyDiff > 0 ? 'HIGH' : 'MEDIUM',
        expectedValue: `${poItem.orderedQty} ${poItem.unit}`,
        actualValue: `${invItem.invoicedQty} ${invItem.unit}`,
        financialImpact: impact,
        note: `Billed quantity (${invItem.invoicedQty}) differs from PO ordered quantity (${poItem.orderedQty}).`,
      });
    }

    if (Math.abs(invItem.unitPrice - poItem.unitPrice) > 0.01) {
      const rateDiff = invItem.unitPrice - poItem.unitPrice;
      const impact = Number((rateDiff * invItem.invoicedQty).toFixed(2));
      discrepancies.push({
        itemName: invItem.itemName,
        type: 'RATE_MISMATCH',
        severity: rateDiff > 0 ? 'HIGH' : 'MEDIUM',
        expectedValue: `Rs ${poItem.unitPrice}/${poItem.unit}`,
        actualValue: `Rs ${invItem.unitPrice}/${invItem.unit}`,
        financialImpact: impact,
        note: `Unit rate Rs ${invItem.unitPrice} differs from PO contracted rate Rs ${poItem.unitPrice}.`,
      });
    }

    if (Math.abs((invItem.gstRate ?? 18) - poItem.gstRate) > 0.01) {
      discrepancies.push({
        itemName: invItem.itemName,
        type: 'GST_MISMATCH',
        severity: 'MEDIUM',
        expectedValue: `${poItem.gstRate}% GST`,
        actualValue: `${invItem.gstRate}% GST`,
        financialImpact: 0,
        note: `Invoice GST (${invItem.gstRate}%) differs from PO GST (${poItem.gstRate}%).`,
      });
    }
  }

  return discrepancies;
}

export async function runVerificationTools(prisma, { companyId, workflowType, purchaseOrderId, extracted }) {
  const toolTrace = [];

  // Workflow 1 (Direct Upload): verify tax math only, skip mandatory PO checks
  if (workflowType === 'DIRECT') {
    const taxCheck = verifyTaxCalculations(extracted);
    toolTrace.push({
      tool: 'verifyTaxCalculations',
      input: { taxableAmount: extracted.taxableAmount, totalAmount: extracted.totalAmount },
      outputSummary: taxCheck.taxMathValid
        ? `Tax math verified (Rs ${taxCheck.computedGrandTotal})`
        : `Tax mismatch detected (diff Rs ${taxCheck.totalDiff})`,
    });
    return { po: null, priceHistory: [], taxCheck, discrepancies: [], toolTrace };
  }

  // Workflow 2 (PO Verification): execute all 4 reconciliation tools
  const po = await lookupPurchaseOrder(prisma, {
    companyId,
    purchaseOrderId,
    poNumber: extracted.poNumber,
    supplierName: extracted.supplierName,
  });
  toolTrace.push({
    tool: 'lookupPurchaseOrder',
    input: { poNumber: extracted.poNumber || null, supplierName: extracted.supplierName },
    outputSummary: po ? `Matched ${po.poNumber} (${po.items.length} items)` : 'No matching PO found',
  });

  const priceHistory = await getSupplierPriceHistory(prisma, {
    companyId,
    supplierId: po?.supplierId,
    itemNames: extracted.lineItems.map((i) => i.itemName),
  });
  toolTrace.push({
    tool: 'getSupplierPriceHistory',
    input: { supplierId: po?.supplierId || null, items: extracted.lineItems.map((i) => i.itemName) },
    outputSummary: `Found ${priceHistory.length} historical line-item prices`,
  });

  const taxCheck = verifyTaxCalculations(extracted);
  toolTrace.push({
    tool: 'verifyTaxCalculations',
    input: { taxableAmount: extracted.taxableAmount, totalAmount: extracted.totalAmount },
    outputSummary: taxCheck.taxMathValid
      ? `Tax math verified (Rs ${taxCheck.computedGrandTotal})`
      : `Tax mismatch detected (diff Rs ${taxCheck.totalDiff})`,
  });

  const discrepancies = detectLineItemDiscrepancies({ po, extracted });
  if (!taxCheck.taxMathValid) {
    discrepancies.push({
      itemName: 'Invoice Tax / Grand Total',
      type: 'GST_MISMATCH',
      severity: 'HIGH',
      expectedValue: `Rs ${taxCheck.computedGrandTotal}`,
      actualValue: `Rs ${extracted.totalAmount}`,
      financialImpact: Number((extracted.totalAmount - taxCheck.computedGrandTotal).toFixed(2)),
      note: `Subtotal + GST computes to Rs ${taxCheck.computedGrandTotal}, but invoice states Rs ${extracted.totalAmount}.`,
    });
  }
  toolTrace.push({
    tool: 'detectLineItemDiscrepancies',
    input: { purchaseOrderId: po?.id || null },
    outputSummary: `Detected ${discrepancies.length} discrepancy finding(s)`,
  });

  return { po, priceHistory, taxCheck, discrepancies, toolTrace };
}