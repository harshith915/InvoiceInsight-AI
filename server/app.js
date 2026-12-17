import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import env, { getActiveAiProvider } from './config/env.js';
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

  app.get('/api/health', (_req, res) => {
    res.status(200).json({
      status: 'ok',
      service: 'InvoiceInsight AI API',
      aiProvider: getActiveAiProvider(),
      environment: env.NODE_ENV,
      timestamp: new Date().toISOString(),
    });
  });

  app.use(notFound);
  app.use(errorHandler);

  return app;
}