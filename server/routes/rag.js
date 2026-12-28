import { Router } from 'express';
import { z } from 'zod';
import { requireAdmin } from '../middleware/auth.js';
import {
  answerRagQuestion,
  getRagIndexStatus,
  indexCompanyKnowledge,
} from '../services/ragService.js';

const askSchema = z.object({
  question: z
    .string()
    .trim()
    .min(3, 'Enter a question with at least 3 characters.')
    .max(500, 'Question cannot exceed 500 characters.'),
});

export function createRagRouter() {
  const router = Router();
  router.use(requireAdmin);

  // GET /api/rag/status — Count indexed vector chunks for active company
  router.get('/status', async (req, res, next) => {
    try {
      const status = await getRagIndexStatus(req.user.companyId);
      res.status(200).json(status);
    } catch (err) {
      return next(err);
    }
  });

  // POST /api/rag/index — Rebuild vector embeddings from Suppliers, POs, Invoices & GST rules
  router.post('/index', async (req, res, next) => {
    try {
      const result = await indexCompanyKnowledge(req.user.companyId);
      res.status(200).json({
        message: `Indexed ${result.indexedCount} knowledge chunk(s) cleanly.`,
        ...result,
      });
    } catch (err) {
      return next(err);
    }
  });

  // POST /api/rag/ask — Retrieve top-K company chunks by cosine similarity and generate answer
  router.post('/ask', async (req, res, next) => {
    try {
      const { question } = askSchema.parse(req.body);
      const response = await answerRagQuestion({
        companyId: req.user.companyId,
        userId: req.user.id,
        question,
      });
      res.status(200).json(response);
    } catch (err) {
      return next(err);
    }
  });

  return router;
}