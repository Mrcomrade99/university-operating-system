import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import request from 'supertest';

const here = path.dirname(fileURLToPath(import.meta.url));

/**
 * Starts a single-node in-memory REPLICA SET (transactions need one), seeds it with the real dataset by
 * running scripts/seed.js exactly as a user would, connects mongoose and builds the Express app.
 */
export async function startStack() {
  const replSet = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: 'wiredTiger' } });
  const uri = replSet.getUri('universityos_test');
  process.env.MONGODB_URI = uri;
  execFileSync(process.execPath, [path.resolve(here, '../../scripts/seed.js'), '--reset'], { env: { ...process.env, MONGODB_URI: uri }, stdio: 'pipe' });
  const { connectDB } = await import('../../config/db.js');
  await connectDB(uri);
  const { createApp } = await import('../../app.js');
  const app = createApp();
  return {
    app,
    async stop() {
      await mongoose.disconnect();
      await replSet.stop();
    }
  };
}

export async function login(app, identifier, password) {
  const res = await request(app).post('/api/auth/login').send({ identifier, password });
  if (res.status !== 200) throw new Error(`login ${identifier} failed: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body.data.accessToken;
}

export const as = (app, token) => ({
  get: (url) => request(app).get(url).set('Authorization', `Bearer ${token}`),
  post: (url, body) => request(app).post(url).set('Authorization', `Bearer ${token}`).send(body ?? {}),
  put: (url, body) => request(app).put(url).set('Authorization', `Bearer ${token}`).send(body ?? {}),
  patch: (url, body) => request(app).patch(url).set('Authorization', `Bearer ${token}`).send(body ?? {}),
  delete: (url) => request(app).delete(url).set('Authorization', `Bearer ${token}`)
});

export const PW = { student: 'Student@123', admin: 'Admin@123', teacher: 'Teacher@123' };
