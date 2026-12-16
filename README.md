# Friends Club — Backend API

Node.js + Express 5 REST API with Passport (JWT) authentication, role-based access, Prisma 7 (PostgreSQL) and Zod validation.

## Getting started

Requirements: Node.js 22.18+ (24 recommended) and PostgreSQL.

```bash
npm install                              # also runs `prisma generate`
# 1. In .env, replace YOUR_PASSWORD in DATABASE_URL with your postgres password
npm run db:migrate                       # creates the tables from prisma/migrations
npm run db:seed                          # creates the first admin user
npm run dev                              # http://localhost:5000/api
```

The seed creates only one login: `admin@friendsclub.app` (ADMIN), with the password `SEED_ADMIN_PASSWORD` from `.env`. Everything else (more users, members) is added through the API.

### Data model notes

- **IDs** are auto-increment integers (`1, 2, 3…`) on every table.
- **`members.member_id`** is a unique, human-friendly ID made of the first 3 letters of the full name plus the last 4 digits of the mobile, e.g. `Deepak Joshi` + `9845011223` gives `DEE1223`.
  - On a clash it becomes `DEE1223-2`, `DEE1223-3`, and so on. Names shorter than 3 letters are padded with `X`.
  - It's set once on create, and doesn't change when the name or mobile is edited.
  - Clients can't set it. The logic is in `src/utils/memberId.js`.
- **`members.createdById`** is the ID of the user who added the member. It's set automatically from the logged-in user. Responses include `createdBy: { id, name }`.
- **Member fields** are grouped as follows:
  - **Personal:** `prefix` (Mr, Mrs, Ms, Miss, Dr, Prof), `firstName`, `lastName`, `dob`, `mobile`, `email`.
  - **Spouse:** `hasSpouse`, `spousePrefix`, `spouseName`, `spouseDob`, `marriageDate`, `spouseMobile`, `spouseEmail`. If `hasSpouse` is true, `spouseName` is required. If it's false, all spouse fields are cleared.
  - **Nominee:** `hasNominee`, `nomineePrefix`, `nomineeName`, `nomineeDob`, `nomineeMobile`, `nomineeEmail`. Same rules as the spouse: if `hasNominee` is true, `nomineeName` is required; if it's false, all nominee fields are cleared.
  - **Dependents (children):** the `member_dependents` table holds `{ name, dob? }`, up to 20 per member. Sending `dependents` replaces the whole list. Dependents are deleted with the member.
  - **Addresses:** residential `resAddress1`, `resAddress2`, `resCity`, `resPincode` and billing `billAddress1`, `billAddress2`, `billCity`, `billPincode`. Pincodes are 6 digits.
  - **Member info:** `resTel1`, `resTel2`, `officeTel1`, `fax`, `sex` (Male, Female, Other), `aadhaarNo` (unique, 12 digits; spaces and dashes are stripped), `joinDate`, `memberType` (Patron, LifeMember), `panNo` (unique, upper-cased, `ABCDE1234F`), `email2`, `status` (Active, Inactive).
  - **Dates** are sent as `YYYY-MM-DD`. Birth and marriage dates can't be in the future. `''` clears any optional field.
- **`user_permissions`** holds one row per user per module (`USERS`, `MEMBERS`), with `canView`, `canCreate`, `canUpdate` and `canDelete`. See "Access control" below.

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
| `UPLOAD_DIR` | `uploads` | Folder for uploaded files (bills' signed copies), relative to the backend folder or absolute. Back it up with the database; don't serve it as a public folder |
| `SEED_ADMIN_EMAIL`, `SEED_ADMIN_PASSWORD` | — | Used only by `npm run db:seed` |

## Scripts

| Script | What it does |
| --- | --- |
| `npm run dev` | Start with auto-restart (`node --watch`) |
| `npm start` | Start for production |
| `npm run lint` | ESLint |
| `npm run db:migrate -- --name <change>` | Create and apply a migration after editing `schema.prisma`, then regenerate the client |
| `npm run db:deploy` | Apply migrations in production |
| `npm run db:seed` | Create the admin user (safe to re-run) |
| `npm run db:reset` | **Deletes all data**, re-applies migrations, regenerates and re-seeds (dev only) |
| `npm run db:studio` | Browse data in Prisma Studio |

## Structure

```
prisma/
  schema.prisma        models: User, UserPermission, Member, MemberDependent
                       enums: Role, Module, NamePrefix, MemberType, MemberStatus
  seed.js
prisma.config.js       Prisma 7 config (datasource URL, seed command)
src/
  server.js            starts the server, DB connect, graceful shutdown
  app.js               express app: helmet, cors, parsers, logging, routes, error handler
  config/
    env.js             Zod-validated environment
    passport.js        "local" (login) and "jwt" (every protected route) strategies
  lib/prisma.js        shared Prisma client (password omitted from every query by default)
  lib/userSelect.js    `userInclude`: loads a user's permissions with it
  routes/              URL -> middleware -> controller   (index.js decides public vs protected)
  controllers/         read request, call service, send response (thin)
  services/            business logic + database access
  validations/         Zod schemas for body / query / params
  middlewares/         authenticate, requirePermission, authorize, validate, errorHandler, notFound, rateLimiter
  utils/               ApiError, apiResponse, jwt, password, pagination, logger, memberId
  constants/           roles.js (ROLES), permissions.js (MODULES, ACTIONS, hasPermission)
  generated/prisma/    generated Prisma client (git-ignored)
```

Request flow: `route → authenticate → requirePermission(module, action) → validate(zod) → controller → service → prisma`. Any error at any step reaches the global `errorHandler`.

## Conventions

**Every route requires login by default.** `routes/index.js` registers the few public routes (`/health`, `POST /auth/login`) and then `router.use(authenticate)`. Every router mounted after that is protected automatically, so a new route can't be left open by mistake.

**Access control (per-user module access).**
- `ADMIN` users can do everything.
- Every other user (`EMP`) gets per-module permissions that the admin sets when creating or editing the user. `canCreate`, `canUpdate` or `canDelete` automatically turns on `canView`.
- Routes check them with `requirePermission`:
  ```js
  router.post('/', requirePermission(MODULES.MEMBERS, 'create'), validate(schema), controller.create);
  ```
  It returns 403 `You don't have permission to create members` when the permission is missing.
- Use `hasPermission(user, module, action)` from `constants/permissions.js` for checks inside services.
- `authorize(...roles)` is still available for role-only checks.
- **Escalation rules** (enforced in `user.service.js`):
  - Only an ADMIN can create, edit or delete ADMIN users, or assign the ADMIN role.
  - A non-admin with USERS access can only grant permissions they hold themselves.
  - Nobody can change their own permissions or role, or deactivate or delete themselves.
  - ADMIN users don't keep permission rows. Promoting someone to ADMIN clears theirs.
- **Takes effect immediately:** the JWT strategy reloads the user and their permissions on every request, so a change to permissions, role or active status applies at once.
- **Login response:** `POST /auth/login` and `GET /auth/me` return `user.permissions`, which the frontend uses to build menus and buttons.

**Adding a module:** add it to `enum Module` in `schema.prisma`, migrate, then use `requirePermission(MODULES.<NEW>, …)` on its routes.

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
| GET | `/auth/me` | any logged-in user | Includes `permissions` |
| PATCH | `/auth/me` | any logged-in user | Update your own profile: `{ name?, email?, mobile? }` |
| PATCH | `/auth/change-password` | any logged-in user | `{ currentPassword, newPassword }` |
| GET | `/users` | USERS view | `?page&limit&search&userType&sortBy=name\|username\|createdAt&sortOrder=asc\|desc`. Each user includes `permissions` |
| GET | `/users/:id` | USERS view | |
| POST | `/users` | USERS create | `{ name, username, email?, mobile?, password, userType?, isActive?, permissions? }`. `permissions: [{ module, canView?, canCreate?, canUpdate?, canDelete? }]`, one entry per module |
| PATCH | `/users/:id` | USERS update | Any subset of the fields. Sending `permissions` replaces the whole set. See the escalation rules |
| DELETE | `/users/:id` | USERS delete | |
| GET | `/members` | MEMBERS view | `?page&limit&search&memberType&status&sortBy=memberId\|firstName\|joinDate\|createdAt&sortOrder`. `search` matches memberId, names, mobile, email and PAN. Rows include `_count.dependents` |
| GET | `/members/:id` | MEMBERS view | Includes `dependents` |
| POST | `/members` | MEMBERS create | Required: `prefix, firstName, lastName, mobile, joinDate, memberType`. Everything else is optional (see Member fields). The server sets `memberId` and `createdById` |
| PATCH | `/members/:id` | MEMBERS update | Any subset of the fields. Sending `dependents` replaces the list |
| DELETE | `/members/:id` | MEMBERS delete | Also deletes the dependents |

"ADMIN" passes every check in the Access column.

## Adding a resource

1. Add the model to `prisma/schema.prisma`, then run `npm run db:migrate -- --name add_<thing>`.
2. Create `validations/<thing>.validation.js`, `services/<thing>.service.js`, `controllers/<thing>.controller.js` and `routes/<thing>.routes.js`, copying the member files.
3. Mount the router in `routes/index.js` **below** `router.use(authenticate)`.
