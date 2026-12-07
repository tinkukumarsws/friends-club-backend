import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';

export const JWT_ALGORITHM = 'HS256';

/**
 * Sign an access token for a user. The payload is kept small: the JWT strategy
 * re-loads the user from the database on every request, so role changes and
 * deactivations take effect immediately.
 */
export const signAccessToken = (user) =>
  jwt.sign({ role: user.userType }, env.JWT_SECRET, {
    subject: String(user.id), // JWT "sub" must be a string
    expiresIn: env.JWT_EXPIRES_IN,
    issuer: env.JWT_ISSUER,
    algorithm: JWT_ALGORITHM,
  });

/** Seconds until the token expires (handy for the frontend). */
export const getTokenExpiry = (token) => {
  const { exp } = jwt.decode(token) ?? {};
  return exp ? exp - Math.floor(Date.now() / 1000) : null;
};
