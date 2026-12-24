import ExcelJS from 'exceljs';
import PDFDocument from 'pdfkit';
import prisma from '../db/prisma.js';

function toNum(value) {
  return Number(value || 0);
}

function formatInrText(value) {
  return `Rs ${toNum(value).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export async function getCompanyProfile(companyId) {
  return prisma.company.findUnique({
    where: { id: companyId },
    select: { id: true, name: true, industry: true, gstin: true, stateCode: true },
  });
}

export async function getSupplierAnalytics(companyId) {
  // Explicit LEFT JOINs across Supplier, Invoice, and pre-aggregated Discrepancy rows
  const rows = await prisma.$queryRaw`
    SELECT
      s.id AS supplierId,
      s.name AS supplierName,
      s.gstin AS gstin,
      s.city AS city,
      COUNT(i.id) AS invoiceCount,
      COALESCE(SUM(i.taxableAmount), 0) AS taxableSpend,
      COALESCE(SUM(i.cgst + i.sgst + i.igst), 0) AS gstSpend,
      COALESCE(SUM(i.totalAmount), 0) AS totalSpend,
      COALESCE(SUM(COALESCE(d.openImpact, 0)), 0) AS openDiscrepancyValue
    FROM Supplier s
    LEFT JOIN Invoice i
      ON i.supplierId = s.id AND i.companyId = ${companyId}
    LEFT JOIN (
      SELECT
        invoiceId,
        SUM(CASE WHEN resolved = 0 THEN financialImpact ELSE 0 END) AS openImpact
      FROM Discrepancy
      GROUP BY invoiceId
    ) d ON d.invoiceId = i.id
    WHERE s.companyId = ${companyId}
    GROUP BY s.id, s.name, s.gstin, s.city
    ORDER BY totalSpend DESC, s.name ASC
  `;

  return rows.map((r) => ({
    supplierId: r.supplierId,
    supplierName: r.supplierName,
    gstin: r.gstin,
    city: r.city,
    invoiceCount: toNum(r.invoiceCount),
    taxableSpend: Number(toNum(r.taxableSpend).toFixed(2)),
    gstSpend: Number(toNum(r.gstSpend).toFixed(2)),
    totalSpend: Number(toNum(r.totalSpend).toFixed(2)),
    openDiscrepancyValue: Number(toNum(r.openDiscrepancyValue).toFixed(2)),
  }));
}

export async function getMonthlyGstSummary(companyId) {
  // Explicit INNER JOIN between Invoice and Company grouped by YYYY-MM month
  const rows = await prisma.$queryRaw`
    SELECT
      CASE
        WHEN typeof(i.invoiceDate) IN ('integer', 'real')
          THEN strftime('%Y-%m', i.invoiceDate / 1000, 'unixepoch')
        ELSE substr(i.invoiceDate, 1, 7)
      END AS monthKey,
      COUNT(i.id) AS invoiceCount,
      COALESCE(SUM(CASE WHEN i.workflowType = 'DIRECT' THEN 1 ELSE 0 END), 0) AS directCount,
      COALESCE(SUM(CASE WHEN i.workflowType = 'VERIFIED_PO' THEN 1 ELSE 0 END), 0) AS verifiedPoCount,
      COALESCE(SUM(i.taxableAmount), 0) AS taxableAmount,
      COALESCE(SUM(i.cgst), 0) AS cgst,
      COALESCE(SUM(i.sgst), 0) AS sgst,
      COALESCE(SUM(i.igst), 0) AS igst,
      COALESCE(SUM(i.totalAmount), 0) AS totalAmount
    FROM Invoice i
    INNER JOIN Company c ON c.id = i.companyId
    WHERE i.companyId = ${companyId}
    GROUP BY monthKey
    ORDER BY monthKey DESC
  `;

  return rows.map((r) => ({
    monthKey: r.monthKey || 'Unknown',
    invoiceCount: toNum(r.invoiceCount),
    directCount: toNum(r.directCount),
    verifiedPoCount: toNum(r.verifiedPoCount),
    taxableAmount: Number(toNum(r.taxableAmount).toFixed(2)),
    cgst: Number(toNum(r.cgst).toFixed(2)),
    sgst: Number(toNum(r.sgst).toFixed(2)),
    igst: Number(toNum(r.igst).toFixed(2)),
    totalAmount: Number(toNum(r.totalAmount).toFixed(2)),
  }));
}

export async function getCategoryBreakdown(companyId) {
  const rows = await prisma.$queryRaw`
    SELECT
      i.category AS category,
      i.workflowType AS workflowType,
      COUNT(i.id) AS invoiceCount,
      COALESCE(SUM(i.totalAmount), 0) AS totalSpend,
      COALESCE(SUM(i.cgst + i.sgst + i.igst), 0) AS gstTotal
    FROM Invoice i
    INNER JOIN Company c ON c.id = i.companyId
    WHERE i.companyId = ${companyId}
    GROUP BY i.category, i.workflowType
    ORDER BY totalSpend DESC
  `;

  return rows.map((r) => ({
    category: r.category,
    workflowType: r.workflowType,
    invoiceCount: toNum(r.invoiceCount),
    totalSpend: Number(toNum(r.totalSpend).toFixed(2)),
    gstTotal: Number(toNum(r.gstTotal).toFixed(2)),
  }));
}

export async function getJoinedInvoiceLedger(companyId, { workflow = 'ALL', status = 'ALL', month = 'ALL' } = {}) {
  const rows = await prisma.$queryRaw`
    SELECT
      i.id AS id,
      i.invoiceNumber AS invoiceNumber,
      CASE
        WHEN typeof(i.invoiceDate) IN ('integer', 'real')
          THEN strftime('%Y-%m-%d', i.invoiceDate / 1000, 'unixepoch')
        ELSE substr(i.invoiceDate, 1, 10)
      END AS invoiceDate,
      CASE
        WHEN typeof(i.invoiceDate) IN ('integer', 'real')
          THEN strftime('%Y-%m', i.invoiceDate / 1000, 'unixepoch')
        ELSE substr(i.invoiceDate, 1, 7)
      END AS monthKey,
      COALESCE(s.name, 'Direct Vendor') AS supplierName,
      COALESCE(po.poNumber, '-') AS poNumber,
      i.workflowType AS workflowType,
      i.category AS category,
      i.status AS status,
      i.taxableAmount AS taxableAmount,
      i.cgst AS cgst,
      i.sgst AS sgst,
      i.igst AS igst,
      i.totalAmount AS totalAmount,
      i.discrepancyCount AS discrepancyCount
    FROM Invoice i
    INNER JOIN Company c ON c.id = i.companyId
    LEFT JOIN Supplier s ON s.id = i.supplierId
    LEFT JOIN PurchaseOrder po ON po.id = i.purchaseOrderId
    WHERE i.companyId = ${companyId}
      AND (${workflow === 'ALL' ? 1 : 0} = 1 OR i.workflowType = ${workflow})
      AND (${status === 'ALL' ? 1 : 0} = 1 OR i.status = ${status})
      AND (
        ${month === 'ALL' ? 1 : 0} = 1 OR
        (CASE
          WHEN typeof(i.invoiceDate) IN ('integer', 'real')
            THEN strftime('%Y-%m', i.invoiceDate / 1000, 'unixepoch')
          ELSE substr(i.invoiceDate, 1, 7)
        END) = ${month}
      )
    ORDER BY invoiceDate DESC, i.createdAt DESC
  `;

  return rows.map((r) => ({
    id: r.id,
    invoiceNumber: r.invoiceNumber,
    invoiceDate: r.invoiceDate || '-',
    monthKey: r.monthKey || '-',
    supplierName: r.supplierName,
    poNumber: r.poNumber,
    workflowType: r.workflowType,
    category: r.category,
    status: r.status,
    taxableAmount: Number(toNum(r.taxableAmount).toFixed(2)),
    cgst: Number(toNum(r.cgst).toFixed(2)),
    sgst: Number(toNum(r.sgst).toFixed(2)),
    igst: Number(toNum(r.igst).toFixed(2)),
    totalAmount: Number(toNum(r.totalAmount).toFixed(2)),
    discrepancyCount: toNum(r.discrepancyCount),
  }));
}

export async function getFullReportPayload(companyId, filters = {}) {
  const [company, monthlyGst, supplierAnalytics, categoryBreakdown, ledger] = await Promise.all([
    getCompanyProfile(companyId),
    getMonthlyGstSummary(companyId),
    getSupplierAnalytics(companyId),
    getCategoryBreakdown(companyId),
    getJoinedInvoiceLedger(companyId, filters),
  ]);

  const totals = ledger.reduce(
    (acc, row) => ({
      invoiceCount: acc.invoiceCount + 1,
      taxableAmount: Number((acc.taxableAmount + row.taxableAmount).toFixed(2)),
      gstAmount: Number((acc.gstAmount + row.cgst + row.sgst + row.igst).toFixed(2)),
      totalAmount: Number((acc.totalAmount + row.totalAmount).toFixed(2)),
    }),
    { invoiceCount: 0, taxableAmount: 0, gstAmount: 0, totalAmount: 0 }
  );

  return {
    company,
    filters,
    totals,
    monthlyGst,
    supplierAnalytics,
    categoryBreakdown,
    ledger,
  };
}

function styleHeaderRow(row) {
  row.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F2447' } };
    cell.alignment = { vertical: 'middle', horizontal: 'left' };
  });
  row.height = 22;
}

export async function buildExcelReportBuffer(report) {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'InvoiceInsight AI';
  workbook.created = new Date();

  const ledgerSheet = workbook.addWorksheet('Purchase Ledger');
  ledgerSheet.columns = [
    { header: 'Invoice #', key: 'invoiceNumber', width: 18 },
    { header: 'Date', key: 'invoiceDate', width: 14 },
    { header: 'Supplier', key: 'supplierName', width: 28 },
    { header: 'PO #', key: 'poNumber', width: 16 },
    { header: 'Workflow', key: 'workflowType', width: 15 },
    { header: 'Category', key: 'category', width: 18 },
    { header: 'Status', key: 'status', width: 15 },
    { header: 'Taxable (INR)', key: 'taxableAmount', width: 15 },
    { header: 'CGST (INR)', key: 'cgst', width: 13 },
    { header: 'SGST (INR)', key: 'sgst', width: 13 },
    { header: 'IGST (INR)', key: 'igst', width: 13 },
    { header: 'Total (INR)', key: 'totalAmount', width: 16 },
  ];
  styleHeaderRow(ledgerSheet.getRow(1));
  report.ledger.forEach((row) => ledgerSheet.addRow(row));

  const supplierSheet = workbook.addWorksheet('Supplier Analytics');
  supplierSheet.columns = [
    { header: 'Supplier Name', key: 'supplierName', width: 28 },
    { header: 'GSTIN', key: 'gstin', width: 18 },
    { header: 'City', key: 'city', width: 15 },
    { header: 'Invoices', key: 'invoiceCount', width: 11 },
    { header: 'Taxable Spend', key: 'taxableSpend', width: 16 },
    { header: 'GST Spend', key: 'gstSpend', width: 15 },
    { header: 'Total Spend', key: 'totalSpend', width: 16 },
    { header: 'Open Alert Impact', key: 'openDiscrepancyValue', width: 18 },
  ];
  styleHeaderRow(supplierSheet.getRow(1));
  report.supplierAnalytics.forEach((row) => supplierSheet.addRow(row));

  const gstSheet = workbook.addWorksheet('Monthly GST Summary');
  gstSheet.columns = [
    { header: 'Month', key: 'monthKey', width: 14 },
    { header: 'Invoices', key: 'invoiceCount', width: 11 },
    { header: 'Direct Bills', key: 'directCount', width: 13 },
    { header: 'PO Verified', key: 'verifiedPoCount', width: 13 },
    { header: 'Taxable (INR)', key: 'taxableAmount', width: 16 },
    { header: 'CGST (INR)', key: 'cgst', width: 14 },
    { header: 'SGST (INR)', key: 'sgst', width: 14 },
    { header: 'IGST (INR)', key: 'igst', width: 14 },
    { header: 'Total Spend', key: 'totalAmount', width: 16 },
  ];
  styleHeaderRow(gstSheet.getRow(1));
  report.monthlyGst.forEach((row) => gstSheet.addRow(row));

  const arrayBuffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(arrayBuffer);
}

export function buildPdfReportBuffer(report) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 40 });
    const chunks = [];
    doc.on('data', (chunk) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    doc.rect(0, 0, doc.page.width, 76).fill('#0F2447');
    doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(18)
      .text('InvoiceInsight AI — Purchase & GST Report', 40, 20);
    doc.font('Helvetica').fontSize(10).fillColor('#CBD5E1')
      .text(
        `${report.company?.name || 'Workspace'} | GSTIN: ${report.company?.gstin || 'N/A'} | Generated ${new Date().toISOString().slice(0, 10)}`,
        40,
        46
      );

    doc.y = 94;
    doc.fillColor('#0F172A').font('Helvetica-Bold').fontSize(12).text('1. Filtered Purchase Totals');
    doc.moveDown(0.3);
    doc.font('Helvetica').fontSize(10).fillColor('#334155')
      .text(
        `Invoices: ${report.totals.invoiceCount}   |   Taxable: ${formatInrText(report.totals.taxableAmount)}   |   GST: ${formatInrText(report.totals.gstAmount)}   |   Grand Total: ${formatInrText(report.totals.totalAmount)}`
      );

    doc.moveDown(1);
    doc.fillColor('#0F172A').font('Helvetica-Bold').fontSize(12).text('2. Monthly GST & Spend Summary (SQL GROUP BY)');
    doc.moveDown(0.3);
    if (report.monthlyGst.length === 0) {
      doc.font('Helvetica').fontSize(9.5).text('No monthly invoice records found.');
    } else {
      report.monthlyGst.forEach((m) => {
        doc.font('Helvetica').fontSize(9.5).fillColor('#1E293B').text(
          `${m.monthKey}  |  Bills: ${m.invoiceCount} (Direct: ${m.directCount}, PO: ${m.verifiedPoCount})  |  CGST: ${formatInrText(m.cgst)}  |  SGST: ${formatInrText(m.sgst)}  |  IGST: ${formatInrText(m.igst)}  |  Total: ${formatInrText(m.totalAmount)}`
        );
      });
    }

    doc.moveDown(1);
    doc.fillColor('#0F172A').font('Helvetica-Bold').fontSize(12).text('3. Supplier-Wise Purchase Analytics (SQL LEFT JOIN)');
    doc.moveDown(0.3);
    if (report.supplierAnalytics.length === 0) {
      doc.font('Helvetica').fontSize(9.5).text('No supplier records found.');
    } else {
      report.supplierAnalytics.forEach((s) => {
        doc.font('Helvetica').fontSize(9.5).fillColor('#1E293B').text(
          `${s.supplierName} (${s.city})  |  Invoices: ${s.invoiceCount}  |  Total Spend: ${formatInrText(s.totalSpend)}  |  Open Alert Impact: ${formatInrText(s.openDiscrepancyValue)}`
        );
      });
    }

    doc.moveDown(1);
    doc.fillColor('#0F172A').font('Helvetica-Bold').fontSize(12).text('4. Joined Purchase Ledger');
    doc.moveDown(0.3);
    report.ledger.slice(0, 25).forEach((inv) => {
      doc.font('Helvetica').fontSize(9).fillColor('#334155').text(
        `${inv.invoiceDate} | ${inv.invoiceNumber} | ${inv.supplierName} | PO: ${inv.poNumber} | ${inv.workflowType} | ${inv.status} | ${formatInrText(inv.totalAmount)}`
      );
    });

    doc.end();
  });
}