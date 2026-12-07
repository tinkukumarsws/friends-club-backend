/** Turn validated { page, limit } into Prisma's { skip, take }. */
export const toPrismaPage = ({ page, limit }) => ({
  skip: (page - 1) * limit,
  take: limit,
});

/** Pagination info returned with list responses. */
export const buildMeta = ({ page, limit }, total) => ({
  page,
  limit,
  total,
  totalPages: Math.max(1, Math.ceil(total / limit)),
});
