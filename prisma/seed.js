import prisma from '../server/db/prisma.js';
import { hashPassword } from '../server/middleware/auth.js';

async function seed() {
  const existing = await prisma.company.count();
  let bharat = await prisma.company.findFirst({
    where: { name: 'Bharat Precision Components Pvt Ltd' },
  });
  let freshMart = await prisma.company.findFirst({
    where: { name: 'FreshMart Supermarkets LLP' },
  });

  if (existing === 0) {
    // 1. Manufacturing Company (Workflow 2: Invoice verified against PO)
    bharat = await prisma.company.create({
      data: {
        name: 'Bharat Precision Components Pvt Ltd',
        industry: 'Manufacturing',
        gstin: '27AABCB1234F1Z5',
        stateCode: '27',
      },
    });

    const steelSupplier = await prisma.supplier.create({
      data: {
        companyId: bharat.id,
        name: 'Apex Steel & Alloys',
        gstin: '27AAACA8891M1Z2',
        category: 'Raw Materials',
        contactEmail: 'billing@apexsteel.in',
        city: 'Pune',
      },
    });

    const po = await prisma.purchaseOrder.create({
      data: {
        companyId: bharat.id,
        supplierId: steelSupplier.id,
        poNumber: 'PO-2026-101',
        orderDate: new Date('2026-12-10'),
        status: 'DISCREPANCY',
        subtotal: 50000,
        taxAmount: 9000,
        totalAmount: 59000,
        items: {
          create: [
            { itemName: 'SS304 Steel Rod', hsnCode: '7222', unit: 'kg', orderedQty: 250, unitPrice: 200, gstRate: 18 },
          ],
        },
      },
    });

    await prisma.invoice.create({
      data: {
        companyId: bharat.id,
        supplierId: steelSupplier.id,
        purchaseOrderId: po.id,
        invoiceNumber: 'INV-BP-901',
        invoiceDate: new Date('2026-12-15'),
        workflowType: 'VERIFIED_PO',
        category: 'Raw Materials',
        status: 'DISCREPANCY',
        originalFileName: 'apex_steel_inv901.pdf',
        storedFileName: 'seed_apex_901.pdf',
        mimeType: 'application/pdf',
        fileSize: 124500,
        taxableAmount: 55000,
        cgst: 4950,
        sgst: 4950,
        totalAmount: 64900,
        discrepancyCount: 1,
        aiSummary: 'Unit price billed at Rs 220/kg vs PO rate Rs 200/kg (+Rs 5,000 variance).',
        items: {
          create: [
            { itemName: 'SS304 Steel Rod', hsnCode: '7222', unit: 'kg', invoicedQty: 250, unitPrice: 220, gstRate: 18, taxAmount: 9900, lineTotal: 64900 },
          ],
        },
        discrepancies: {
          create: [
            {
              itemName: 'SS304 Steel Rod',
              type: 'RATE_MISMATCH',
              severity: 'HIGH',
              expectedValue: 'Rs 200 / kg',
              actualValue: 'Rs 220 / kg',
              financialImpact: 5900,
              note: 'Billed rate exceeds PO-2026-101 by Rs 20/kg plus GST.',
            },
          ],
        },
      },
    });

    // 2. Supermarket Company (Workflow 1: Direct Invoice Record without PO)
    freshMart = await prisma.company.create({
      data: {
        name: 'FreshMart Supermarkets LLP',
        industry: 'Retail & Supermarket',
        gstin: '29AAACF5512D1Z9',
        stateCode: '29',
      },
    });

    const dairySupplier = await prisma.supplier.create({
      data: {
        companyId: freshMart.id,
        name: 'Nandini Dairy Distributors',
        gstin: '29AABCN4421K1Z8',
        category: 'FMCG & Perishables',
        contactEmail: 'accounts@nandinidist.in',
        city: 'Bengaluru',
      },
    });

    await prisma.invoice.create({
      data: {
        companyId: freshMart.id,
        supplierId: dairySupplier.id,
        invoiceNumber: 'INV-FM-302',
        invoiceDate: new Date('2026-12-16'),
        workflowType: 'DIRECT',
        category: 'FMCG & Perishables',
        status: 'RECORDED',
        originalFileName: 'dairy_bill_dec16.pdf',
        storedFileName: 'seed_dairy_302.pdf',
        mimeType: 'application/pdf',
        fileSize: 89400,
        taxableAmount: 24000,
        cgst: 600,
        sgst: 600,
        totalAmount: 25200,
        discrepancyCount: 0,
        aiSummary: 'Direct supplier invoice logged for monthly purchase & GST summary.',
        items: {
          create: [
            { itemName: 'UHT Milk 1L Cartons', hsnCode: '0401', unit: 'case', invoicedQty: 40, unitPrice: 600, gstRate: 5, taxAmount: 1200, lineTotal: 25200 },
          ],
        },
      },
    });

    console.log('Seeded 2 companies, 2 suppliers, 1 PO, 2 invoices (DIRECT + VERIFIED_PO), and 1 discrepancy.');
  }

  const adminHash = await hashPassword('Password@123');
  if (bharat) {
    await prisma.user.upsert({
      where: { email: 'admin@bharatprecision.in' },
      update: {},
      create: {
        companyId: bharat.id,
        name: 'Rajesh Kulkarni',
        email: 'admin@bharatprecision.in',
        passwordHash: adminHash,
        role: 'ADMIN',
      },
    });
  }
  if (freshMart) {
    await prisma.user.upsert({
      where: { email: 'admin@freshmart.in' },
      update: {},
      create: {
        companyId: freshMart.id,
        name: 'Ananya Nair',
        email: 'admin@freshmart.in',
        passwordHash: adminHash,
        role: 'ADMIN',
      },
    });
  }
  console.log('Seeded Company Admin logins (password: Password@123).');
}

seed()
  .catch((err) => {
    console.error('Seed failed:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });