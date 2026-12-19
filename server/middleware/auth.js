import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import env from '../config/env.js';
import prisma from '../db/prisma.js';
import { ApiError } from './errorHandler.js';

const BCRYPT_ROUNDS = 10;

export async function hashPassword(plainText) {
  return bcrypt.hash(plainText, BCRYPT_ROUNDS);
}

export async function verifyPassword(plainText, hash) {
  return bcrypt.compare(plainText, hash);
}

export function issueAccessToken(user) {
  return jwt.sign(
    {
      sub: user.id,
      companyId: user.companyId,
      role: user.role,
      email: user.email,
      name: user.name,
    },
    env.JWT_SECRET,
    { expiresIn: env.JWT_EXPIRES_IN }
  );
}

export function verifyAccessToken(token) {
  return jwt.verify(token, env.JWT_SECRET);
}

export async function requireAdmin(req, _res, next) {
  try {
    const authHeader = req.headers.authorization || '';
    const queryToken = typeof req.query.token === 'string' ? req.query.token : '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : queryToken;

    if (!token) {
      return next(new ApiError(401, 'Missing authentication token. Please sign in.'));
    }

    let payload;
    try {
      payload = verifyAccessToken(token);
    } catch {
      return next(new ApiError(401, 'Invalid or expired session. Please sign in again.'));
    }

    const user = await prisma.user.findUnique({
      where: { id: payload.sub },
      include: { company: true },
    });

    if (!user) {
      return next(new ApiError(401, 'Administrator account no longer exists.'));
    }

    if (user.role !== 'ADMIN') {
      return next(new ApiError(403, 'Only a Company Administrator can access this workspace.'));
    }

    req.user = {
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      companyId: user.companyId,
      company: user.company,
    };
    return next();
  } catch (err) {
    return next(err);
  }
}