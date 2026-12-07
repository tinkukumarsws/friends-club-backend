/**
 * What to load with a user everywhere (auth, /me, user management):
 * their module permissions, without row ids.
 */
export const userInclude = {
  permissions: {
    select: { module: true, canView: true, canCreate: true, canUpdate: true, canDelete: true },
    orderBy: { module: 'asc' },
  },
};
