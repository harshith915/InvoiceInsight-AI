import { Router } from 'express';
import { z } from 'zod';
import { requireAdmin } from '../middleware/auth.js';
import { recordAuditEvent } from '../models/AuditLog.js';
import {
  buildExcelReportBuffer,
  buildPdfReportBuffer,
  getFullReportPayload,
} from '../services/reportService.js';

const reportFilterSchema = z.object({
  workflow: z.enum(['ALL', 'DIRECT', 'VERIFIED_PO']).default('ALL'),
  status: z.enum(['ALL', 'RECORDED', 'VERIFIED', 'NEEDS_REVIEW', 'DISCREPANCY', 'APPROVED', 'REJECTED']).default('ALL'),
  month: z.string().regex(/^(ALL|\d{4}-\d{2})$/).default('ALL'),
});

export function createReportsRouter() {
  const router = Router();
  router.use(requireAdmin);

  // GET /api/reports/analytics?workflow=ALL&status=ALL&month=ALL
  router.get('/analytics', async (req, res, next) => {
    try {
      const filters = reportFilterSchema.parse(req.query);
      const report = await getFullReportPayload(req.user.companyId, filters);
      res.status(200).json(report);
    } catch (err) {
      return next(err);
    }
  });

  // GET /api/reports/export/excel
  router.get('/export/excel', async (req, res, next) => {
    try {
      const filters = reportFilterSchema.parse(req.query);
      const report = await getFullReportPayload(req.user.companyId, filters);
      const buffer = await buildExcelReportBuffer(report);
      const stamp = new Date().toISOString().slice(0, 10);

      void recordAuditEvent({
        companyId: req.user.companyId,
        actorId: req.user.id,
        actorEmail: req.user.email,
        actorName: req.user.name,
        action: 'REPORT_EXPORTED',
        entityType: 'REPORT',
        entityId: `excel-${stamp}`,
        summary: `Exported Excel report (${report.totals.invoiceCount} invoices)`,
        metadata: {
          format: 'xlsx',
          workflow: filters.workflow,
          status: filters.status,
          month: filters.month,
          invoiceCount: report.totals.invoiceCount,
        },
      });

      res.setHeader(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      );
      res.setHeader('Content-Disposition', `attachment; filename="InvoiceInsight_Report_${stamp}.xlsx"`);
      res.status(200).send(buffer);
    } catch (err) {
      return next(err);
    }
  });

  // GET /api/reports/export/pdf
  router.get('/export/pdf', async (req, res, next) => {
    try {
      const filters = reportFilterSchema.parse(req.query);
      const report = await getFullReportPayload(req.user.companyId, filters);
      const buffer = await buildPdfReportBuffer(report);
      const stamp = new Date().toISOString().slice(0, 10);

      void recordAuditEvent({
        companyId: req.user.companyId,
        actorId: req.user.id,
        actorEmail: req.user.email,
        actorName: req.user.name,
        action: 'REPORT_EXPORTED',
        entityType: 'REPORT',
        entityId: `pdf-${stamp}`,
        summary: `Exported PDF report (${report.totals.invoiceCount} invoices)`,
        metadata: {
          format: 'pdf',
          workflow: filters.workflow,
          status: filters.status,
          month: filters.month,
          invoiceCount: report.totals.invoiceCount,
        },
      });

      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="InvoiceInsight_Report_${stamp}.pdf"`);
      res.status(200).send(buffer);
    } catch (err) {
      return next(err);
    }
  });

  return router;
}