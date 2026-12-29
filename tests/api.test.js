import { afterAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../server/app.js';
import prisma from '../server/db/prisma.js';

const app = createApp();
const runId = Date.now();
const companyAEmail = `vitest-a-${runId}@example.com`;
const companyBEmail = `vitest-b-${runId}@example.com`;

let tokenA = '';
let tokenB = '';
let companyAId = '';
let companyBId = '';

describe('API Integration Tests — Health, Auth, Isolation & RAG', () => {
  afterAll(async () => {
    const testIds = [companyAId, companyBId].filter(Boolean);
    if (testIds.length > 0) {
      await prisma.aiUsageLog.deleteMany({ where: { companyId: { in: testIds } } });
      await prisma.knowledgeChunk.deleteMany({ where: { companyId: { in: testIds } } });
      await prisma.supplier.deleteMany({ where: { companyId: { in: testIds } } });
      await prisma.user.deleteMany({ where: { companyId: { in: testIds } } });
      await prisma.company.deleteMany({ where: { id: { in: testIds } } });
    }
    await prisma.$disconnect();
  });

  it('GET /api/health returns 200 ok with SQLite connected', async () => {
    const res = await request(app).get('/api/health');

    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
    expect(res.body.database).toBe('connected');
  });

  it('blocks unauthenticated access to protected routes with 401', async () => {
    const [supRes, invRes, ragRes] = await Promise.all([
      request(app).get('/api/suppliers'),
      request(app).get('/api/invoices'),
      request(app).get('/api/rag/status'),
    ]);

    expect(supRes.status).toBe(401);
    expect(invRes.status).toBe(401);
    expect(ragRes.status).toBe(401);
  });

  it('POST /api/auth/register creates sanitized companies and issues JWTs', async () => {
    const resA = await request(app).post('/api/auth/register').send({
      companyName: '<script>alert(1)</script>Alpha Test Foods',
      industry: 'Food Processing',
      gstin: '27ALPHATEST1Z5',
      adminName: '<Ravi> Test',
      email: companyAEmail,
      password: 'Password@123',
    });

    expect(resA.status).toBe(201);
    expect(resA.body.token).toBeTruthy();
    expect(resA.body.user.company.name).toBe('Alpha Test Foods');
    expect(resA.body.user.name).toBe('Ravi Test');

    tokenA = resA.body.token;
    companyAId = resA.body.user.companyId;

    const resB = await request(app).post('/api/auth/register').send({
      companyName: 'Beta Isolated Corp',
      industry: 'Manufacturing',
      gstin: '27BETATEST1Z9',
      adminName: 'Meera Test',
      email: companyBEmail,
      password: 'Password@123',
    });

    expect(resB.status).toBe(201);
    tokenB = resB.body.token;
    companyBId = resB.body.user.companyId;
  });

  it('POST /api/auth/login rejects wrong passwords (401) and signs in valid admins (200)', async () => {
    const badLogin = await request(app).post('/api/auth/login').send({
      email: companyAEmail,
      password: 'WrongPassword99',
    });
    expect(badLogin.status).toBe(401);

    const goodLogin = await request(app).post('/api/auth/login').send({
      email: companyAEmail,
      password: 'Password@123',
    });
    expect(goodLogin.status).toBe(200);
    expect(goodLogin.body.token).toBeTruthy();
  });

  it('validates supplier payloads (400) and enforces strict company tenant isolation', async () => {
    const badSup = await request(app)
      .post('/api/suppliers')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        name: 'A', // too short
        gstin: '27GST',
        category: 'Grains',
        contactEmail: 'not-an-email',
      });
    expect(badSup.status).toBe(400);

    const createdSup = await request(app)
      .post('/api/suppliers')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        name: 'Vitest Agro Mills',
        gstin: '27AGROMILL1Z4',
        category: 'Raw Materials',
        contactEmail: 'billing@agromills.in',
        city: 'Pune',
      });
    expect(createdSup.status).toBe(201);
    expect(createdSup.body.supplier.companyId).toBe(companyAId);

    const companyBSuppliers = await request(app)
      .get('/api/suppliers')
      .set('Authorization', `Bearer ${tokenB}`);

    expect(companyBSuppliers.status).toBe(200);
    const leaked = companyBSuppliers.body.suppliers.some((s) => s.name === 'Vitest Agro Mills');
    expect(leaked).toBe(false);
  });

  it('POST /api/rag/index and /api/rag/ask validate questions and return vector citations', async () => {
    const indexRes = await request(app)
      .post('/api/rag/index')
      .set('Authorization', `Bearer ${tokenA}`);

    expect(indexRes.status).toBe(200);
    expect(indexRes.body.indexedCount).toBeGreaterThanOrEqual(2);

    const badAsk = await request(app)
      .post('/api/rag/ask')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ question: 'hi' });
    expect(badAsk.status).toBe(400);

    const askRes = await request(app)
      .post('/api/rag/ask')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ question: 'Which raw materials supplier is located in Pune?' });

    expect(askRes.status).toBe(200);
    expect(typeof askRes.body.answer).toBe('string');
    expect(Array.isArray(askRes.body.sources)).toBe(true);
    expect(askRes.body.sources.length).toBeGreaterThan(0);
  });
});