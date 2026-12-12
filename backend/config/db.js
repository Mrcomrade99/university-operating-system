import mongoose from 'mongoose';
import { env } from './env.js';
import { logger } from '../utils/logger.js';

mongoose.set('strictQuery', true);
// NoSQL-injection protection is done at the edge (middleware/security.js strips $/. keys from all input and every
// body is validated with zod), so internal queries can safely use operators like $expr and $in.

export async function connectDB(uri = env.MONGODB_URI) {
  await mongoose.connect(uri, {
    maxPoolSize: 50, // connection pooling for registration-day bursts
    minPoolSize: 2,
    serverSelectionTimeoutMS: 8000
  });

  const hello = await mongoose.connection.db.admin().command({ hello: 1 });
  const isReplicaSet = Boolean(hello.setName);
  if (!isReplicaSet) {
    const msg =
      'MongoDB is running as a standalone server. Transactions (seat allocation, payment, waitlist promotion) ' +
      'require a replica set. See README "MongoDB setup" for the 3-step single-node replica set.';
    if (env.REQUIRE_REPLICA_SET) {
      logger.fatal(msg);
      throw new Error(msg);
    }
    logger.warn(msg + ' Continuing because REQUIRE_REPLICA_SET=false (NOT safe for concurrency).');
  }
  logger.info({ replicaSet: hello.setName || null }, 'MongoDB connected');
  return mongoose.connection;
}

export async function disconnectDB() {
  await mongoose.disconnect();
}
