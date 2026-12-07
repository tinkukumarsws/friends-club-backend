# Friends Club — Backend API

Node.js + Express 5 REST API with Passport (JWT) authentication, role-based access, Prisma 7 (PostgreSQL) and Zod validation.

## Getting started

Requirements: Node.js 22.18+ (24 recommended) and PostgreSQL.

```bash
npm install                              # also runs `prisma generate`
# 1. In .env, replace YOUR_PASSWORD in DATABASE_URL with your postgres password
npm run db:migrate -- --name init        # creates the friends_club DB + tables
npm run db:seed                          # admin, staff and sample members
npm run dev                              # http://localhost:5000/api
```

Seeded logins (the password is `SEED_ADMIN_PASSWORD` from `.env`):

| User | Email | Role |
| --- | --- | --- |
| admin | admin@friendsclub.app | ADMIN |
| staff | staff@friendsclub.app | EMP |

### Environment (`.env`, git-ignored)

The variables are validated at startup by `src/config/env.js`. The app exits with a clear message if any are wrong.

| Variable | Default | Notes |
| --- | --- | --- |
| `NODE_ENV` | `development` | `production` hides stack traces and internal error messages |
| `PORT` | `5000` | |
| `DATABASE_URL` | — | `postgresql://user:pass@host:5432/db?schema=public` |
| `JWT_SECRET` | — | At least 32 chars. Generate one with `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"` |
| `JWT_EXPIRES_IN` | `1d` | e.g. `15m`, `12h`, `7d` |
| `CORS_ORIGIN` | `http://localhost:3000` | Comma-separated list of allowed frontends |
| `BCRYPT_SALT_ROUNDS` | `10` | |
| `TRUST_PROXY` | `0` | Set to `1` behind a proxy / load balancer |
| `SEED_ADMIN_EMAIL`, `SEED_ADMIN_PASSWORD` | — | Used only by `npm run db:seed` |

## Scripts

| Script | What it does |
| --- | --- |
| `npm run dev` | Start with auto-restart (`node --watch`) |
| `npm start` | Start for production |
| `npm run lint` | ESLint |
| `npm run db:migrate -- --name <change>` | Create and apply a migration after editing `schema.prisma` |
| `npm run db:deploy` | Apply migrations in production |
| `npm run db:seed` | Seed data (safe to re-run) |
| `npm run db:reset` | Drop, re-migrate and re-seed (dev only) |
| `npm run db:studio` | Browse data in Prisma Studio |

## Structure

```
prisma/
  schema.prisma        models: User, Member; enums: Role, MemberPlan, MemberStatus
  seed.js
prisma.config.js       Prisma 7 config (datasource URL, seed command)
src/
  server.js            starts the server, DB connect, graceful shutdown
  app.js               express app: helmet, cors, parsers, logging, routes, error handler
  config/
    env.js             Zod-validated environment
    passport.js        "local" (login) and "jwt" (every protected route) strategies
  lib/prisma.js        shared Prisma client (password omitted from every query by default)
  routes/              URL -> middleware -> controller   (index.js decides public vs protected)
  controllers/         read request, call service, send response (thin)
  services/            business logic + database access
  validations/         Zod schemas for body / query / params
  middlewares/         authenticate, authorize, validate, errorHandler, notFound, rateLimiter
  utils/               ApiError, apiResponse, jwt, password, pagination, logger
  constants/roles.js   ROLES (from the Prisma enum)
  generated/prisma/    generated Prisma client (git-ignored)
```

Request flow: `route → authenticate → authorize(role) → validate(zod) → controller → service → prisma`. Any error at any step reaches the global `errorHandler`.

## Conventions

**Every route requires login by default.** `routes/index.js` registers the few public routes (`/health`, `POST /auth/login`) and then `router.use(authenticate)`. Every router mounted after that is protected automatically, so a new route can't be left open by mistake.

**Role-based access.** Use `authorize(...)` after authentication:
```js
router.use(authorize(ROLES.ADMIN));                       // whole router
router.delete('/:id', authorize(ROLES.ADMIN), controller.remove); // single route
```
The JWT strategy reloads the user on every request, so a role change or deactivation takes effect immediately.

**Validation.** Define Zod schemas per route and apply them with `validate({ body, query, params })`. Parsed values (trimmed, coerced, defaulted) are in `req.body`, `req.validated.query` and `req.validated.params`.

**Errors.** Throw `ApiError.notFound('User not found')` (or `badRequest`, `forbidden`, `conflict`, …) anywhere. Express 5 forwards async errors, so you don't need try/catch or an asyncHandler. The global handler also converts:
- Zod errors to 422, with a per-field `errors` list.
- Prisma errors: P2002 to 409 ("email already exists"), P2025 to 404, P1xxx (database down) to 503.
- Malformed JSON to 400, and an oversized body to 413.
- JWT problems to 401, with `TOKEN_EXPIRED` or `UNAUTHORIZED`.

## Response format

```jsonc
// success
{ "success": true, "message": "OK", "data": { ... }, "meta": { "page": 1, "limit": 10, "total": 42, "totalPages": 5 } }
// error
{ "success": false, "message": "Validation failed", "code": "VALIDATION_ERROR",
  "errors": [{ "field": "email", "message": "Enter a valid email address" }] }
```

## API

All routes are under `/api`. Send `Authorization: Bearer <accessToken>` on everything except the public routes.

| Method | Path | Access | Notes |
| --- | --- | --- | --- |
| GET | `/health` | public | |
| POST | `/auth/login` | public | `{ email \| username \| identifier, password }` returns `{ accessToken, tokenType, expiresIn, user }`. Rate-limited: 10 failed attempts per 15 min |
| GET | `/auth/me` | any logged-in user | |
| PATCH | `/auth/change-password` | any logged-in user | `{ currentPassword, newPassword }` |
| GET | `/users` | ADMIN | `?page&limit&search&userType&sortBy=name\|username\|createdAt&sortOrder=asc\|desc` |
| GET | `/users/:id` | ADMIN | |
| POST | `/users` | ADMIN | `{ name, username, email?, mobile?, password, userType?, isActive? }` |
| PATCH | `/users/:id` | ADMIN | Any subset of the fields. Admins can't change their own role, or deactivate or delete themselves |
| DELETE | `/users/:id` | ADMIN | |
| GET | `/members` | ADMIN, EMP | `?page&limit&search&plan&status&sortBy&sortOrder` |
| GET | `/members/:id` | ADMIN, EMP | |
| POST | `/members` | ADMIN, EMP | `{ name, email, phone, plan?, status? }` |
| PATCH | `/members/:id` | ADMIN, EMP | |
| DELETE | `/members/:id` | ADMIN | |

## Adding a resource

1. Add the model to `prisma/schema.prisma`, then run `npm run db:migrate -- --name add_<thing>`.
2. Create `validations/<thing>.validation.js`, `services/<thing>.service.js`, `controllers/<thing>.controller.js` and `routes/<thing>.routes.js`, copying the member files.
3. Mount the router in `routes/index.js` **below** `router.use(authenticate)`.
