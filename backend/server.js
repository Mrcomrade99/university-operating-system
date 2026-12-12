import { env } from './config/env.js';
import { connectDB, disconnectDB } from './config/db.js';
import { createApp } from './app.js';
import { startJobs, stopJobs } from './jobs/index.js';
import { logger } from './utils/logger.js';

async function main() {
  await connectDB();
  const app = createApp();
  const server = app.listen(env.PORT, () => logger.info(`UniversityOS API listening on http://localhost:${env.PORT} (docs: /api/docs)`));
  startJobs();

  const shutdown = async (signal) => {
    logger.info({ signal }, 'Shutting down');
    stopJobs();
    server.close(async () => {
      await disconnectDB();
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 10_000).unref();
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

process.on('unhandledRejection', (err) => logger.error({ err }, 'Unhandled promise rejection'));

main().catch((err) => {
  logger.fatal({ err: err.message }, 'Failed to start server');
  process.exit(1);
});
