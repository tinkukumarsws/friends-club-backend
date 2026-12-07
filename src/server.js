import app from './app.js';
import { env } from './config/env.js';
import { prisma } from './lib/prisma.js';
import { logger } from './utils/logger.js';

let server;

async function start() {
  try {
    await prisma.$connect();
    logger.info('Database connected');
  } catch (error) {
    logger.error('Could not connect to the database. Check DATABASE_URL in .env and that PostgreSQL is running.');
    logger.error(error.message);
    process.exit(1);
  }

  server = app.listen(env.PORT, () => {
    logger.info(`API running on http://localhost:${env.PORT}/api (${env.NODE_ENV})`);
  });
}

/** Stop accepting requests, finish in-flight ones, close the DB pool, exit. */
async function shutdown(signal, exitCode = 0) {
  logger.info(`${signal} received, shutting down...`);
  const forceExit = setTimeout(() => process.exit(1), 10_000).unref();
  try {
    if (server) await new Promise((resolve) => server.close(resolve));
    await prisma.$disconnect();
  } finally {
    clearTimeout(forceExit);
    process.exit(exitCode);
  }
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

// Programming errors outside a request: log and restart cleanly rather than run in a bad state.
process.on('unhandledRejection', (reason) => {
  logger.error('Unhandled promise rejection:', reason);
  shutdown('unhandledRejection', 1);
});
process.on('uncaughtException', (error) => {
  logger.error('Uncaught exception:', error);
  shutdown('uncaughtException', 1);
});

start();
