import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config();

const envSchema = z.object({
  PORT: z.coerce.number().int().positive().default(5000),
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  CLIENT_ORIGIN: z.string().default('http://localhost:5000,http://localhost:5173'),
  JWT_SECRET: z.string().min(8).default('invoiceinsight-dev-secret-key-2026'),
  JWT_SECRET: z.string().min(8).default('invoiceinsight-dev-secret-key-2026'),
  JWT_EXPIRES_IN: z.string().default('7d'),
  AI_PROVIDER: z.enum(['auto', 'gemini', 'openai', 'deterministic']).default('auto'),
  GEMINI_API_KEY: z.string().optional().default(''),
  OPENAI_API_KEY: z.string().optional().default(''),
  GEMINI_MODEL: z.string().default('gemini-2.5-flash'),
  OPENAI_MODEL: z.string().default('gpt-4o-mini'),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error('Invalid environment configuration:', parsed.error.flatten().fieldErrors);
  process.exit(1);
}

const env = parsed.data;

if (env.NODE_ENV === 'production' && env.JWT_SECRET === 'invoiceinsight-dev-secret-key-2026') {
  throw new Error('Production deployment requires a custom JWT_SECRET.');
}

export function getActiveAiProvider() {
  if (env.AI_PROVIDER === 'gemini' && env.GEMINI_API_KEY) return 'gemini';
  if (env.AI_PROVIDER === 'openai' && env.OPENAI_API_KEY) return 'openai';
  if (env.AI_PROVIDER === 'deterministic') return 'deterministic';
  if (env.GEMINI_API_KEY) return 'gemini';
  if (env.OPENAI_API_KEY) return 'openai';
  return 'deterministic';
}

export default env;