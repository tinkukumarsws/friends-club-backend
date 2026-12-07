import { env } from '../config/env.js';

/**
 * Minimal logger. Swap for pino / winston later without touching callers.
 */
const write = (level, args) => {
  const time = new Date().toISOString();
  const fn = level === 'error' ? console.error : level === 'warn' ? console.warn : console.log;
  fn(`[${time}] ${level.toUpperCase()}:`, ...args);
};

export const logger = {
  info: (...args) => write('info', args),
  warn: (...args) => write('warn', args),
  error: (...args) => write('error', args),
  debug: (...args) => {
    if (!env.isProduction) write('debug', args);
  },
};
