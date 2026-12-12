import jwt from 'jsonwebtoken';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../app.js';

/** HTTP-layer tests that need no database: auth guards, validation, CSRF, error shape, headers. */
const app = createApp();

describe('HTTP layer (no database required)', () => {
  it('health endpoint', async () => {
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe('ok');
  });

  it('sets security headers and a correlation id', async () => {
    const res = await request(app).get('/api/health');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-powered-by']).toBeUndefined();
    expect(res.headers['x-request-id']).toMatch(/[\w-]{8,}/);
  });

  it.each([
    ['get', '/api/users/me/dashboard'],
    ['get', '/api/admin/overview'],
    ['post', '/api/registrations'],
    ['post', '/api/fees/64b7f0f0f0f0f0f0f0f0f0f0/pay'],
    ['get', '/api/audit'],
    ['post', '/api/exams/online/64b7f0f0f0f0f0f0f0f0f0f0/start']
  ])('%s %s requires authentication', async (method, url) => {
    const res = await request(app)[method](url);
    expect(res.status).toBe(401);
    expect(res.body).toMatchObject({ success: false, error: { code: 'UNAUTHORIZED' } });
  });

  it('rejects forged / wrongly signed tokens', async () => {
    const forged = jwt.sign({ sub: '64b7f0f0f0f0f0f0f0f0f0f0', role: 'admin' }, 'not-the-server-secret-not-the-server-secret', { issuer: 'universityos' });
    const res = await request(app).get('/api/admin/overview').set('Authorization', `Bearer ${forged}`);
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('INVALID_TOKEN');
  });

  it('rejects "alg: none" tokens', async () => {
    const none = jwt.sign({ sub: 'x', role: 'admin' }, '', { algorithm: 'none', issuer: 'universityos' });
    const res = await request(app).get('/api/admin/overview').set('Authorization', `Bearer ${none}`);
    expect(res.status).toBe(401);
  });

  it('validates login input before touching the database', async () => {
    const res = await request(app).post('/api/auth/login').send({ identifier: '', password: '' });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(res.body.error.details.map((d) => d.field)).toEqual(expect.arrayContaining(['identifier', 'password']));
  });

  it('strips NoSQL operator injection from input', async () => {
    const res = await request(app).post('/api/auth/login').send({ identifier: { $ne: null }, password: { $gt: '' } });
    expect(res.status).toBe(400); // operators removed → objects fail string validation
  });

  it('refresh and logout require a CSRF token', async () => {
    expect((await request(app).post('/api/auth/refresh')).status).toBe(403);
    const res = await request(app).post('/api/auth/logout').set('Cookie', 'uos_csrf=abc').set('X-CSRF-Token', 'abd');
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('CSRF_FAILED');
  });

  it('issues a CSRF cookie', async () => {
    const res = await request(app).get('/api/auth/csrf');
    expect(res.headers['set-cookie'].join(';')).toMatch(/uos_csrf=/);
  });

  it('returns a consistent 404 for unknown routes', async () => {
    const res = await request(app).get('/api/nope');
    expect(res.status).toBe(404);
    expect(res.body).toMatchObject({ success: false, error: { code: 'ROUTE_NOT_FOUND' } });
  });

  it('rejects malformed JSON with 400', async () => {
    const res = await request(app).post('/api/auth/login').set('Content-Type', 'application/json').send('{"identifier":');
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('INVALID_JSON');
  });

  it('serves OpenAPI documentation', async () => {
    const res = await request(app).get('/api/openapi.json');
    expect(res.status).toBe(200);
    expect(Object.keys(res.body.paths).length).toBeGreaterThan(60);
  });
});
