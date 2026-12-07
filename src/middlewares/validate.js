/**
 * Validate a request with Zod schemas before it reaches the controller.
 *
 *   router.post('/', validate({ body: createUserSchema }), controller.create);
 *   router.get('/:id', validate({ params: idParamSchema, query: listQuerySchema }), ...);
 *
 * Parsed (trimmed, coerced, defaulted) values replace the raw ones:
 *   - req.body             parsed body
 *   - req.validated.query  parsed query  (Express 5 makes req.query read-only)
 *   - req.validated.params parsed params
 *
 * A failure throws the ZodError; the global error handler turns it into a 422
 * with a per-field `errors` list.
 */
export const validate =
  ({ body, query, params } = {}) =>
  async (req, res, next) => {
    req.validated ??= {};
    if (params) req.validated.params = await params.parseAsync(req.params);
    if (query) req.validated.query = await query.parseAsync(req.query);
    if (body) req.body = await body.parseAsync(req.body ?? {});
    next();
  };
