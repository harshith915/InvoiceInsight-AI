import { Router } from 'express';
import { z } from 'zod';
import prisma from '../db/prisma.js';
import { ApiError } from '../middleware/errorHandler.js';
import {
  hashPassword,
  issueAccessToken,
  requireAdmin,
  verifyPassword,
} from '../middleware/auth.js';

const cleanTextField = (minLen, msg) =>
  z
    .string()
    .transform((val) => sanitizeText(val))
    .refine((val) => val.length >= minLen, { message: msg });

const safeEmailField = z
  .string()
  .transform((val) => sanitizeText(val).toLowerCase())
  .refine((val) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(val), {
    message: 'Enter a valid administrator email.',
  });

const registerSchema = z.object({
  companyName: cleanTextField(2, 'Company name must be at least 2 characters.'),
  industry: z
    .string()
    .optional()
    .default('Manufacturing')
    .transform((val) => sanitizeText(val) || 'Manufacturing'),
  gstin: z
    .string()
    .optional()
    .default('27NEWCO0000A1Z5')
    .transform((val) => sanitizeText(val).toUpperCase() || '27NEWCO0000A1Z5'),
  adminName: cleanTextField(2, 'Administrator name is required.'),
  email: safeEmailField,
  password: z
    .string()
    .min(8, 'Password must be at least 8 characters.')
    .refine((val) => typeof val === 'string', { message: 'Invalid password format.' }),
});

const loginSchema = z.object({
  email: safeEmailField,
  password: z.string().min(1, 'Password is required.'),
});

export function createAuthRouter() {
  const router = Router();

  router.post('/register', async (req, res, next) => {
    try {
      const { companyName, industry, gstin, adminName, email, password } = registerSchema.parse(req.body);
      const normalizedEmail = email.toLowerCase();

      const existing = await prisma.user.findUnique({ where: { email: normalizedEmail } });
      if (existing) {
        return next(new ApiError(409, 'An administrator account with this email already exists.'));
      }

      const cleanGstin = gstin.trim() || '27NEWCO0000A1Z5';
      const passwordHash = await hashPassword(password);

      const { company, user } = await prisma.$transaction(async (tx) => {
        const createdCompany = await tx.company.create({
          data: {
            name: companyName,
            industry,
            gstin: cleanGstin,
            stateCode: cleanGstin.slice(0, 2) || '27',
          },
        });
        const createdUser = await tx.user.create({
          data: {
            companyId: createdCompany.id,
            name: adminName,
            email: normalizedEmail,
            passwordHash,
            role: 'ADMIN',
          },
        });
        return { company: createdCompany, user: createdUser };
      });

      const token = issueAccessToken(user);
      return res.status(201).json({
        token,
        user: {
          id: user.id,
          name: user.name,
          email: user.email,
          role: user.role,
          companyId: company.id,
          company,
        },
      });
    } catch (err) {
      return next(err);
    }
  });

  router.post('/login', async (req, res, next) => {
    try {
      const { email, password } = loginSchema.parse(req.body);
      const user = await prisma.user.findUnique({
        where: { email: email.toLowerCase() },
        include: { company: true },
      });

      if (!user || !(await verifyPassword(password, user.passwordHash))) {
        return next(new ApiError(401, 'Invalid administrator email or password.'));
      }

      if (user.role !== 'ADMIN') {
        return next(new ApiError(403, 'Only a Company Administrator can sign in.'));
      }

      const token = issueAccessToken(user);
      return res.status(200).json({
        token,
        user: {
          id: user.id,
          name: user.name,
          email: user.email,
          role: user.role,
          companyId: user.companyId,
          company: user.company,
        },
      });
    } catch (err) {
      return next(err);
    }
  });

  router.get('/me', requireAdmin, (req, res) => {
    res.status(200).json({ user: req.user });
  });

  return router;
}

// Hoisted input sanitizer blocking script tags, angle brackets, and NoSQL operator prefixes
function sanitizeText(raw) {
  return String(raw || '')
    .replace(/<\s*script[^>]*>[\s\S]*?<\s*\/\s*script\s*>/gi, '')
    .replace(/[<>]/g, '')
    .replace(/javascript:/gi, '')
    .replace(/^\$+/g, '')
    .trim();
}