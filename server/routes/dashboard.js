import { Router } from 'express';
import prisma from '../db/prisma.js';
import { requireAdmin } from '../middleware/auth.js';

export function createDashboardRouter() {
  const router = Router();
  router.use(requireAdmin);

  router.get('/summary', async (req, res, next) => {
    try {
      const companyId = req.user.companyId;

      const [
        totalInvoices,
        directCount,
        discrepancyInvoices,
        openPoCount,
        spendAgg,
        recentInvoices,
        openDiscrepancies,
      ] = await Promise.all([
        prisma.invoice.count({ where: { companyId } }),
        prisma.invoice.count({ where: { companyId, workflowType: 'DIRECT' } }),
        prisma.invoice.count({ where: { companyId, status: 'DISCREPANCY' } }),
        prisma.purchaseOrder.count({ where: { companyId } }),
        prisma.invoice.aggregate({
          where: { companyId },
          _sum: { totalAmount: true, taxableAmount: true, cgst: true, sgst: true, igst: true },
        }),
        prisma.invoice.findMany({
          where: { companyId },
          include: { supplier: { select: { name: true } } },
          orderBy: { invoiceDate: 'desc' },
          take: 5,
        }),
        prisma.discrepancy.findMany({
          where: { resolved: false, invoice: { companyId } },
          include: { invoice: { select: { invoiceNumber: true } } },
          orderBy: { createdAt: 'desc' },
          take: 5,
        }),
      ]);

      const sums = spendAgg._sum;
      const totalGst = (sums.cgst || 0) + (sums.sgst || 0) + (sums.igst || 0);

      res.status(200).json({
        kpis: {
          totalInvoices,
          directCount,
          verifiedPoCount: totalInvoices - directCount,
          discrepancyInvoices,
          openPoCount,
          totalSpend: sums.totalAmount || 0,
          totalTaxable: sums.taxableAmount || 0,
          totalGst,
        },
        recentInvoices,
        openDiscrepancies,
      });
    } catch (err) {
      return next(err);
    }
  });

  return router;
}