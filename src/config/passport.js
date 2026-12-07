import passport from 'passport';
import { Strategy as LocalStrategy } from 'passport-local';
import { Strategy as JwtStrategy, ExtractJwt } from 'passport-jwt';
import { env } from './env.js';
import { JWT_ALGORITHM } from '../utils/jwt.js';
import { authService } from '../services/auth.service.js';
import { prisma } from '../lib/prisma.js';
import { userInclude } from '../lib/userSelect.js';

/**
 * "local": used only by POST /auth/login. Checks identifier (email or username) + password.
 * Runs after Zod validation, so req.body is already { identifier, password }.
 */
passport.use(
  'local',
  new LocalStrategy(
    { usernameField: 'identifier', passwordField: 'password', session: false },
    async (identifier, password, done) => {
      try {
        const user = await authService.verifyCredentials(identifier, password);
        if (!user) return done(null, false, { message: 'Invalid email/username or password' });
        return done(null, user);
      } catch (error) {
        return done(error);
      }
    },
  ),
);

/**
 * "jwt": runs on every protected route. Reads "Authorization: Bearer <token>",
 * verifies signature / expiry / issuer, then loads the user so a deleted or
 * deactivated account is rejected immediately (not only when the token expires).
 */
passport.use(
  'jwt',
  new JwtStrategy(
    {
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      secretOrKey: env.JWT_SECRET,
      issuer: env.JWT_ISSUER,
      algorithms: [JWT_ALGORITHM],
    },
    async (payload, done) => {
      try {
        const id = Number(payload.sub);
        if (!Number.isInteger(id)) return done(null, false, { message: 'Invalid token' });
        // Permissions come along so requirePermission() can check them without another query.
        const user = await prisma.user.findUnique({ where: { id }, include: userInclude });
        if (!user) return done(null, false, { message: 'Account no longer exists' });
        if (!user.isActive) return done(null, false, { message: 'Account is deactivated' });
        return done(null, user);
      } catch (error) {
        return done(error);
      }
    },
  ),
);

export default passport;
