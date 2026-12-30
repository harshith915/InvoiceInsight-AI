import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { createAuthRouter } from './routes/auth.js';
import { createDashboardRouter } from './routes/dashboard.js';
import { createProcurementRouter } from './routes/procurement.js';
import { createInvoicesRouter } from './routes/invoices.js';
import { createReportsRouter } from './routes/reports.js';
import { createAuditLogsRouter } from './routes/auditLogs.js';
import { createRagRouter } from './routes/rag.js';
import { isMongoConnected } from './db/mongo.js';
import cors from 'cors';
import helmet from 'helmet';
import env, { getActiveAiProvider } from './config/env.js';
import prisma from './db/prisma.js';
import { createSlidingWindowLimiter, sanitizeInputMiddleware } from './middleware/security.js';
import { errorHandler, notFound } from './middleware/errorHandler.js';

export function createApp() {
  const app = express();

  app.use(helmet({ contentSecurityPolicy: false }));
  app.use(
    cors({
      origin: env.CLIENT_ORIGIN.split(',').map((origin) => origin.trim()),
      credentials: true,
    })
  );
  app.use(express.json({ limit: '1mb' }));
  app.use(sanitizeInputMiddleware);

  const apiLimiter = createSlidingWindowLimiter({ windowMs: 15 * 60 * 1000, maxRequests: 300 });
  app.use('/api', apiLimiter);

  app.get('/api/health', async (_req, res) => {
    try {
      await prisma.$queryRaw`SELECT 1`;
      res.status(200).json({
        status: 'ok',
        service: 'InvoiceInsight AI API',
        database: 'connected',
        mongo: isMongoConnected() ? 'connected' : 'standby',
        aiProvider: getActiveAiProvider(),
        environment: env.NODE_ENV,
        timestamp: new Date().toISOString(),
      });
    } catch {
      res.status(503).json({
        status: 'error',
        service: 'InvoiceInsight AI API',
        database: 'disconnected',
      });
    }
    });
  app.use('/api/auth', createAuthRouter());
  app.use('/api/dashboard', createDashboardRouter());
  app.use('/api/invoices', createInvoicesRouter());
  app.use('/api/reports', createReportsRouter());
  app.use('/api/audit-logs', createAuditLogsRouter());
  app.use('/api/rag', createRagRouter());
  app.use('/api', createProcurementRouter());
    const distDir = path.resolve('dist');
  const distIndex = path.join(distDir, 'index.html');
  if (fs.existsSync(distIndex)) {
    app.use(express.static(distDir));
    app.get(/^(?!\/api(?:\/|$)).*/, (_req, res) => {
      res.sendFile(distIndex);
    });
  }
  app.use(notFound);
  app.use(errorHandler);

  return app;
}