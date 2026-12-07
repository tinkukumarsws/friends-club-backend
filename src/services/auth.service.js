import { prisma } from '../lib/prisma.js';
import { userInclude } from '../lib/userSelect.js';
import { ApiError } from '../utils/ApiError.js';
import { comparePassword, hashPassword } from '../utils/password.js';
import { signAccessToken, getTokenExpiry } from '../utils/jwt.js';

// Compared against when the user doesn't exist, so "unknown user" and
// "wrong password" take equally long (no user enumeration by timing).
const DUMMY_HASH = await hashPassword('timing-safe-placeholder');

const withoutPassword = ({ password: _password, ...user }) => user;

export const authService = {
  /**
   * Used by the passport local strategy.
   * @returns the user (without password) or null if the credentials are wrong.
   */
  async verifyCredentials(identifier, password) {
    const value = identifier.trim();
    const user = await prisma.user.findFirst({
      where: {
        OR: [{ email: value.toLowerCase() }, { username: { equals: value, mode: 'insensitive' } }],
      },
      omit: { password: false },
      include: userInclude, // login response carries permissions for the frontend menu
    });

    const valid = await comparePassword(password, user?.password ?? DUMMY_HASH);
    if (!user || !valid || !user.isActive) return null;
    return withoutPassword(user);
  },

  /** Issue a token for an already-verified user. */
  login(user) {
    const accessToken = signAccessToken(user);
    return { accessToken, tokenType: 'Bearer', expiresIn: getTokenExpiry(accessToken), user };
  },

  /** Duplicate email -> 409 via the error handler. */
  updateProfile(userId, data) {
    return prisma.user.update({ where: { id: userId }, data, include: userInclude });
  },

  async changePassword(userId, { currentPassword, newPassword }) {
    const user = await prisma.user.findUnique({ where: { id: userId }, omit: { password: false } });
    if (!user) throw ApiError.notFound('User not found');

    const valid = await comparePassword(currentPassword, user.password);
    if (!valid) {
      throw ApiError.badRequest('Current password is incorrect', {
        errors: [{ field: 'currentPassword', message: 'Current password is incorrect' }],
      });
    }

    await prisma.user.update({ where: { id: userId }, data: { password: await hashPassword(newPassword) } });
  },
};
