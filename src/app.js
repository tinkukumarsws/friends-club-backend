import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import morgan from 'morgan';
import passport from './config/passport.js';
import { env } from './config/env.js';
import routes from './routes/index.js';
import { apiLimiter } from './middlewares/rateLimiter.js';
import { notFound } from './middlewares/notFound.js';
import { errorHandler } from './middlewares/errorHandler.js';

const app = express();

if (env.TRUST_PROXY) app.set('trust proxy', env.TRUST_PROXY);

/* ---------- security ---------- */
app.use(helmet());
app.use(
  cors({
    origin: env.CORS_ORIGIN,
    methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
  }),
);

/* ---------- parsing & logging ---------- */
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true, limit: '1mb' }));
if (env.NODE_ENV !== 'test') app.use(morgan(env.isProduction ? 'combined' : 'dev'));

/* ---------- auth ---------- */
app.use(passport.initialize());

/* ---------- routes ---------- */
app.use('/api', apiLimiter, routes);

/* ---------- errors (must be last) ---------- */
app.use(notFound);
app.use(errorHandler);

export default app;
