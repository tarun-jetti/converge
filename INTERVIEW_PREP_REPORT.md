# Converge — Complete Codebase Inspection & Interview Preparation Guide

> **Purpose:** This document is a full, code-verified technical reference covering every technology, library, web development concept, module, function, hook, API endpoint, and architectural decision in the **Converge** project. Every file path, symbol name, and behavior below was verified directly against the workspace source files.

---

## Table of Contents

1. [Project Overview & Architecture](#1-project-overview--architecture)
2. [Technologies, Frameworks & Libraries Inventory](#2-technologies-frameworks--libraries-inventory)
3. [Database Schema & Data Modeling (PostgreSQL + Prisma)](#3-database-schema--data-modeling-postgresql--prisma)
4. [Backend Deep Dive (`backend/src/`)](#4-backend-deep-dive-backendsrc)
5. [Frontend Deep Dive (`app/`, `hooks/`, `lib/`, `components/`)](#5-frontend-deep-dive-app-hooks-lib-components)
6. [Web Development Concepts Cheat Sheet (Mapped to Your Code)](#6-web-development-concepts-cheat-sheet-mapped-to-your-code)
7. [Interview Questions, Trade-Offs & Honest Code Critique](#7-interview-questions-trade-offs--honest-code-critique)

---

## 1. Project Overview & Architecture

**Converge** is a full-stack, real-time collaborative rich-text document workspace (similar to Notion / Google Docs). It pairs a **Next.js 16 (React 19)** frontend using **TipTap / ProseMirror** and **Yjs CRDTs** with a **Node.js / TypeScript** backend running **Express 5** (REST API), **Hocuspocus** (WebSocket CRDT relay), **Prisma ORM** (**PostgreSQL**), and optional **Redis Pub/Sub** (`ioredis`).

### High-Level System Architecture

```text
+-------------------------------------------------------------------+
|                        Browser (Next.js 16)                       |
|                                                                   |
|  [WorkspaceView] (/ )             [DocumentEditor] (/documents/id)|
|   - Auth (useAuth)                 - TipTap + ProseMirror         |
|   - Doc CRUD (useDocuments)        - Yjs (Y.Doc)                  |
|   - Template Gallery               - HocuspocusProvider (WS)      |
+-----------------+-------------------------------+-----------------+
                  | HTTP + JSON (Bearer JWT)      | Binary WebSocket (Yjs + Awareness)
                  v                               v
+-------------------------------------------------------------------+
|                   Backend Server (backend/src/)                   |
|                                                                   |
|  Mode A (Dev): Express on :4000       Hocuspocus WS on :4001      |
|  Mode B (PaaS): Express attached to Hocuspocus httpServer on PORT |
|                                                                   |
|  [Express 5 REST API]                 [Hocuspocus Server]         |
|   - CORS + express.json()              - onAuthenticate (JWT+ACL) |
|   - Zod validate() middleware          - onLoadDocument (Yjs bin) |
|   - requireAuth() JWT middleware       - onStoreDocument (debounced)|
|   - Routes -> Controllers -> Services  - Optional Redis Extension |
|   - Typed EventBus (EventEmitter)                                 |
+-----------------+-------------------------------+-----------------+
                  | Prisma ORM                    | ioredis Pub/Sub
                  v                               v
          [PostgreSQL (Neon)]             [Redis (Optional)]
           - users                         - Multi-instance sync
           - documents (ydocData: Bytes)
```

### Dual Boot Mode (`backend/src/index.ts`)
- **Local Development Mode (`HOCUSPOCUS_PORT` set and `!== PORT`):** Express HTTP API listens on `PORT` (default `4000`) and Hocuspocus WebSocket server listens separately on `HOCUSPOCUS_PORT` (default `4001`). Run concurrently from root via `npm run dev`.
- **Single-Port PaaS Mode (`HOCUSPOCUS_PORT` unset or `=== PORT`):** Designed for platforms like Railway/Render/Fly.io that expose a single port. It creates the Hocuspocus server on `PORT`, calls `hocuspocus.httpServer.removeAllListeners('request')`, and attaches Express via `hocuspocus.httpServer.on('request', app)` so HTTP requests and WebSocket upgrades share the same TCP port.

```ts
// backend/src/index.ts
if (HOCUSPOCUS_PORT && HOCUSPOCUS_PORT !== PORT) {
  // Local dev mode: Express HTTP on PORT, Hocuspocus WS on HOCUSPOCUS_PORT
  const hocuspocus = createHocuspocusServer(HOCUSPOCUS_PORT);
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`[Converge HTTP API] Server running on http://localhost:${PORT}`);
  });
  hocuspocus.listen().then(() => {
    console.log(`[Converge Hocuspocus WS] Running on ${hocuspocus.webSocketURL}`);
  });
} else {
  // Single-port PaaS mode (Railway / Render / Fly.io): Express HTTP + Hocuspocus WS share PORT
  const hocuspocus = createHocuspocusServer(PORT);
  hocuspocus.httpServer.removeAllListeners('request');
  hocuspocus.httpServer.on('request', app);

  hocuspocus.listen().then(() => {
    console.log(`[Converge Unified Server] HTTP + WebSocket running on port ${PORT}`);
  });
}
```

---

## 2. Technologies, Frameworks & Libraries Inventory

### Frontend (`package.json`)

| Library / Tool | Version | Role & Where Used |
|---|---|---|
| **Next.js** | `16.3.4` | App Router (`app/layout.tsx`, `app/(home)/page.tsx`, `app/documents/[documentId]/page.tsx`), `next/font/google`, `next/link`, `next/navigation` (`useRouter`). |
| **React / React DOM** | `19.2.8` | UI runtime, hooks (`useState`, `useEffect`, `useMemo`, `useCallback`, `useRef`). |
| **TypeScript** | `^5` | Static typing across frontend (`strict: true`, path alias `@/* -> ./*`). |
| **TipTap (`@tiptap/react`, `@tiptap/pm`, `@tiptap/starter-kit`)** | `^3.31.3` | Headless rich-text editor framework built on ProseMirror. `useEditor`, `EditorContent`, `BubbleMenu` (`@tiptap/react/menus`), `Extension.create` (`@tiptap/core`). |
| **TipTap Extensions** | `^3.31.3` | `collaboration`, `collaboration-caret`, `bubble-menu`, `underline`, `text-align`, `placeholder`, `table`, `table-row`, `table-cell`, `table-header`, `image`, `text-style`, `font-family`, `task-list`, `task-item`, `link`, `highlight`, `color` (+ custom `FontSize` in `app/extentions/font-size.tsx`). |
| **Yjs** | `^13.6.33` | State-based CRDT (`Y.Doc`, `ydoc.getXmlFragment('default')`, `ydoc.clientID`) enabling lock-free concurrent editing and offline merging. |
| **@hocuspocus/provider** | `^4.10.0` | WebSocket client (`HocuspocusProvider`) syncing `Y.Doc` binary updates and Awareness state with the backend. |
| **Tailwind CSS v4 & `@tailwindcss/postcss`** | `^4` | Utility-first styling via `@import "tailwindcss";` in `app/globals.css` and `postcss.config.mjs`. |
| **tw-animate-css** | `^1.4.0` | CSS animation utilities (`animate-in`, `fade-in`, `zoom-in-95`, `slide-in-from-left`). |
| **@base-ui/react** | `^1.8.0` | Unstyled accessible headless UI primitives powering shadcn `base-nova` components (`Dialog`, `Menu`, `Button`, `Input`). |
| **shadcn (`shadcn`, `@shadcn/react`)** | `^4.21.0` / `^0.3.1` | Component scaffolding (`components.json` `"style": "base-nova"`). Actively used UI components: `button`, `input`, `label`, `dialog`, `dropdown-menu`, `skeleton`. |
| **class-variance-authority (`cva`)** | `^0.7.1` | Declarative Tailwind variant styling in `components/ui/button.tsx` (`variant`, `size`). |
| **cn** | `^0.2.6` | Classname merging utility re-exported in `lib/utils.ts` (`export { cn } from "cn"`). |
| **lucide-react** | `^1.42.0` | Crisp SVG icon library used across workspace, toolbar, modals, and sidebar. |
| **date-fns** | `^4.4.0` | `formatDistanceToNow` in `DocumentCard`, `DocumentRow`, and `WorkspaceView` for relative timestamps. |
| **concurrently** | `^10.0.5` | Runs Next.js frontend and Express/Hocuspocus backend in parallel (`npm run dev`). |
| **ESLint (`eslint`, `eslint-config-next`)** | `^9` / `16.3.4` | Linting with `core-web-vitals` and TypeScript rules (`eslint.config.mjs`). |

> **Honest Interview Note on Unused/Scaffolded Packages:** Root `package.json` and `components/ui/` contain additional shadcn-scaffolded components (`accordion`, `calendar`, `chart`, `carousel`, `command`, `resizable`, `input-otp`, etc.) and their backing libraries (`recharts`, `embla-carousel-react`, `cmdk`, `react-day-picker`, `react-resizable-panels`, `input-otp`, `zod`, `jsdom`) that are **not** imported by application routes. Only `button`, `input`, `label`, `dialog`, `dropdown-menu`, and `skeleton` are actively used in `components/workspace/`. Also `@tiptap/extension-list` is in `package.json` while `TaskList`/`TaskItem` and `StarterKit` handle lists. Knowing what is active vs scaffolded prevents getting caught off guard if an interviewer reads your `package.json`.

### Backend (`backend/package.json`)

| Library / Tool | Version | Role & Where Used |
|---|---|---|
| **Express** | `^5.2.1` | HTTP REST server, routing (`Router`), middleware chaining, JSON parsing (`express.json()`), error middleware. |
| **@hocuspocus/server** | `^4.7.0` | Production WebSocket server for Yjs CRDT synchronization (`Server`, `onAuthenticate`, `onLoadDocument`, `onStoreDocument`). |
| **@hocuspocus/extension-redis** & **ioredis** | `^4.7.0` / `^6.0.0` | Optional Redis Pub/Sub extension enabling horizontal scaling across multiple Hocuspocus instances when `REDIS_URL` is configured. |
| **Yjs** | `^13.6.32` | Server-side CRDT binary serialization (`Y.applyUpdate`, `Y.encodeStateAsUpdate`). |
| **Prisma (`prisma`, `@prisma/client`)** | `^6.19.3` | Type-safe PostgreSQL ORM, schema modeling, migrations/push (`db:push`), relational queries. |
| **Zod** | `^4.6.2` | Runtime request validation (`params`, `query`, `body`) + static TypeScript type inference (`z.infer`). |
| **jsonwebtoken** | `^9.0.3` | Stateless JWT creation (`jwt.sign`, 7-day expiry) and verification (`jwt.verify`). |
| **bcryptjs** | `^3.0.3` | Salted password hashing (`bcrypt.hash` with 10 salt rounds) and constant-time comparison (`bcrypt.compare`). |
| **cors** | `^2.8.6` | Cross-Origin Resource Sharing middleware with multi-origin allowlist (`FRONTEND_ORIGIN`). |
| **dotenv** | `^17.4.2` | Loads `.env` environment variables at startup (`backend/src/index.ts`). |
| **TypeScript (`typescript`, `tsx`)** | `^5.9.3` / `^4.23.13` | `NodeNext` ESM-compatible TypeScript compilation (`tsc`) and live dev runner (`tsx watch src/index.ts`). |

> **Honest Interview Note:** `@upstash/redis` (`^1.38.4`) is listed in `backend/package.json`, while `backend/src/hocuspocus.ts` connects to Redis using `ioredis` (`RedisClient`) + `@hocuspocus/extension-redis` (which works with Upstash Redis via its `REDIS_URL` TLS/TCP endpoint).

---

## 3. Database Schema & Data Modeling (PostgreSQL + Prisma)

File: `backend/prisma/schema.prisma`

### Models & Fields
1. **`User` (mapped to table `"users"` via `@@map("users")`)**
   - `id`: `String @id @default(uuid())` — UUID primary key.
   - `email`: `String @unique` — Unique login identifier (normalized to lowercase in Zod & service).
   - `password`: `String` — Bcrypt-hashed password (never exposed in API responses).
   - `name`: `String?` — Optional display name.
   - `avatarUrl`: `String?` — Optional avatar URL.
   - `ownedDocuments`: `Document[] @relation("DocumentOwner")` — 1-to-Many relationship (documents created by user).
   - `workedDocuments`: `Document[] @relation("DocumentCollaborators")` — Implicit Many-to-Many relationship (documents user can collaborate on).
   - `createdAt` / `updatedAt`: Automatic timestamps (`@default(now())`, `@updatedAt`).

2. **`Document` (mapped to table `"documents"` via `@@map("documents")`)**
   - `id`: `String @id @default(uuid())` — Also used as the Hocuspocus `documentName` (WebSocket room ID).
   - `title`: `String @default("Untitled Document")`.
   - `ydocData`: `Bytes?` — PostgreSQL `BYTEA` binary column storing the compacted Yjs CRDT state (`Y.encodeStateAsUpdate`).
   - `ownerId`: `String` — Foreign key to `User.id` with `onDelete: Cascade` (deleting a user deletes their owned documents).
   - `collaborators`: `User[] @relation("DocumentCollaborators")` — Implicit join table managed by Prisma.
   - `@@index([ownerId])` — B-tree index on `ownerId` to speed up `getUserDocuments` lookups.

### Prisma Schema & Client Singleton (`backend/prisma/schema.prisma`, `backend/src/lib/prisma.ts`)

```prisma
// backend/prisma/schema.prisma
model User {
  id              String     @id @default(uuid())
  email           String     @unique
  password        String
  name            String?
  avatarUrl       String?
  ownedDocuments  Document[] @relation("DocumentOwner")
  workedDocuments Document[] @relation("DocumentCollaborators")
  createdAt       DateTime   @default(now())
  updatedAt       DateTime   @updatedAt
  @@map("users")
}

model Document {
  id            String   @id @default(uuid())
  title         String   @default("Untitled Document")
  ydocData      Bytes?
  ownerId       String
  owner         User     @relation("DocumentOwner", fields: [ownerId], references: [id], onDelete: Cascade)
  collaborators User[]   @relation("DocumentCollaborators")
  createdAt     DateTime @default(now())
  updatedAt     DateTime @updatedAt
  @@index([ownerId])
  @@map("documents")
}
```

- Attaches `PrismaClient` to `global` in non-production environments (`globalForPrisma.prisma`) so hot-reloading (`tsx watch`) does not spawn new database connection pools on every file save.
- Configures logging: `['error', 'warn']` in development, `['error']` in production.

```ts
// backend/src/lib/prisma.ts
const globalForPrisma = global as unknown as { prisma: PrismaClient };

export const prisma =
  globalForPrisma.prisma ||
  new PrismaClient({
    log: process.env.NODE_ENV === 'development' ? ['error', 'warn'] : ['error'],
  });

if (process.env.NODE_ENV !== 'production') globalForPrisma.prisma = prisma;
```

---

## 4. Backend Deep Dive (`backend/src/`)

The backend follows a **3-Layer Architecture** (**Routes → Controllers → Services**) plus dedicated **Middleware**, **Schemas**, **Events**, and **Libraries**.

### 4.1 Express Application & CORS (`backend/src/app.ts`)
- `createApp()` builds and returns the Express instance:
  1. Calls `registerEventHandlers()` to wire up the in-process event bus.
  2. Parses `process.env.FRONTEND_ORIGIN` (comma-separated, defaulting to `http://localhost:3000`) into `allowedOrigins`. Uses a dynamic `cors({ origin: (origin, callback) => ..., credentials: true })` function that allows requests with no `Origin` header (e.g., curl/server-to-server) or origins present in `allowedOrigins`.
  3. Mounts `express.json()` to parse JSON bodies.
  4. Exposes `GET /health` returning `{ status: 'ok', service: 'converge-backend', timestamp }`.
  5. Mounts `/api/auth` (`authRoutes`) and `/api/documents` (`documentRoutes`).
  6. Registers `errorHandler` **last** (Express requires 4-argument error middleware at the end of the stack).

```ts
// backend/src/app.ts
const allowedOrigins = (process.env.FRONTEND_ORIGIN ?? 'http://localhost:3000')
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean);

app.use(
  cors({
    origin: (origin, callback) => {
      if (!origin || allowedOrigins.includes(origin)) {
        callback(null, true);
      } else {
        callback(new Error(`Origin ${origin} not allowed by CORS`));
      }
    },
    credentials: true,
  })
);
app.use(express.json());
```

### 4.2 Authentication & JWT Utilities (`backend/src/lib/auth.ts`, `backend/src/middleware/auth.ts`)
- **Fail-fast config:** Throws `FATAL: JWT_SECRET environment variable is missing.` at module load if `JWT_SECRET` is unset.
- `hashPassword(password)`: Uses `bcryptjs` with `SALT_ROUNDS = 10` to generate a salted hash asynchronously.
- `comparePassword(password, hash)`: Constant-time hash verification.
- `signToken(payload: AuthTokenPayload)`: Signs `{ userId, email }` with `JWT_SECRET` and `expiresIn: '7d'`.
- `verifyToken(token)`: Verifies signature & expiry; returns `AuthTokenPayload` or `null` on failure.
- `requireAuth(req, res, next)` (`backend/src/middleware/auth.ts`):
  - Extracts `Authorization: Bearer <token>` header.
  - Returns `401 UNAUTHORIZED` if missing/malformed or if `verifyToken` returns `null`.
  - Attaches `req.user = decoded` (`AuthenticatedRequest`) and calls `next()`.

```ts
// backend/src/lib/auth.ts
export async function hashPassword(password: string): Promise<string> {
  return await bcrypt.hash(password, SALT_ROUNDS);
}

export function signToken(payload: AuthTokenPayload): string {
  return jwt.sign(payload, JWT_SECRET as string, { expiresIn: '7d' });
}

export function verifyToken(token: string): AuthTokenPayload | null {
  try {
    return jwt.verify(token, JWT_SECRET as string) as AuthTokenPayload;
  } catch {
    return null;
  }
}

// backend/src/middleware/auth.ts
export function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'Authentication token required' } });
    return;
  }
  const token = authHeader.split(' ')[1];
  const decoded = verifyToken(token);
  if (!decoded) {
    res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'Invalid or expired token' } });
    return;
  }
  req.user = decoded;
  next();
}
```

### 4.3 Zod Validation Middleware (`backend/src/middleware/validate.ts`, `backend/src/schemas/*.ts`)
- **`validate(schemas: ValidationTarget)`**: A higher-order middleware factory accepting optional `{ body, params, query }` Zod schemas.
  - Runs `parseAsync` sequentially on `params`, `query`, and `body`, reassigning sanitized/transformed values (e.g., trimmed & lowercased emails) back onto `req`.
  - Catches `ZodError` and returns `400 VALIDATION_ERROR` with the first human-readable message and `error.flatten().fieldErrors` as `details`.
- **Auth Schemas (`backend/src/schemas/auth.ts`):**
  - `registerSchema`: `name` (trimmed string, 2–80 chars), `email` (trimmed, lowercased, valid email), `password` (8–50 chars).
  - `loginSchema`: `email` (trimmed, lowercased, valid email), `password` (min 1 char).
  - Exports inferred types `RegisterInput`, `LoginInput`.
- **Document Schemas (`backend/src/schemas/document.ts`):**
  - `createDocumentSchema`: optional `title` (trimmed, 1–120 chars).
  - `updateDocumentSchema`: required `title` (trimmed, 1–120 chars).
  - `documentIdParamSchema`: `id` must be a valid UUID (`z.string().uuid()`).
  - `addCollaboratorSchema`: `email` (trimmed, valid email).
  - `collaboratorParamSchema`: both `id` and `userId` must be valid UUIDs.

```ts
// backend/src/middleware/validate.ts
export function validate(schemas: ValidationTarget) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (schemas.params) req.params = (await schemas.params.parseAsync(req.params)) as any;
      if (schemas.query) req.query = (await schemas.query.parseAsync(req.query)) as any;
      if (schemas.body) req.body = await schemas.body.parseAsync(req.body);
      next();
    } catch (error) {
      if (error instanceof ZodError) {
        const firstMessage = error.issues[0]?.message || 'Invalid request payload';
        res.status(400).json({
          error: {
            code: 'VALIDATION_ERROR',
            message: firstMessage,
            details: error.flatten().fieldErrors,
          },
        });
        return;
      }
      next(error);
    }
  };
}
```

### 4.4 Centralized Error Handling (`backend/src/lib/errors.ts`, `backend/src/middleware/error.ts`)
- **`AppError`**: Custom operational error extending `Error` with `statusCode`, `code`, and optional `details`. Calls `Object.setPrototypeOf(this, new.target.prototype)` so `err instanceof AppError` works reliably across TypeScript compilation targets.
- **`errorHandler(err, _req, res, _next)`**:
  1. If `err instanceof AppError`: responds with `err.statusCode` and `{ error: { code, message, details? } }`.
  2. If `err instanceof SyntaxError && 'status' in err && err.status === 400`: catches malformed JSON from `express.json()` and returns `400 INVALID_JSON`.
  3. Otherwise: logs `[Unhandled Server Error]` and returns generic `500 INTERNAL_SERVER_ERROR` without leaking stack traces to clients.

```ts
// backend/src/lib/errors.ts
export class AppError extends Error {
  public statusCode: number;
  public code: string;
  public details?: any;

  constructor(message: string, statusCode = 500, code = 'INTERNAL_ERROR', details?: any) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

// backend/src/middleware/error.ts
export function errorHandler(err: Error, _req: Request, res: Response, _next: NextFunction): void {
  if (err instanceof AppError) {
    res.status(err.statusCode).json({
      error: { code: err.code, message: err.message, ...(err.details && { details: err.details }) },
    });
    return;
  }
  if (err instanceof SyntaxError && 'status' in err && (err as { status: number }).status === 400) {
    res.status(400).json({ error: { code: 'INVALID_JSON', message: 'Malformed JSON payload in request body' } });
    return;
  }
  console.error('[Unhandled Server Error]:', err);
  res.status(500).json({ error: { code: 'INTERNAL_SERVER_ERROR', message: 'An unexpected internal server error occurred.' } });
}
```

### 4.5 Typed In-Process Event Bus (`backend/src/events/event-bus.ts`, `backend/src/events/handlers/index.ts`)
- **`TypedEventEmitter`** extends Node's `EventEmitter` with a generic `EventMap` type:
  - `'user.registered'`: `{ userId, email, name? }`
  - `'document.created'`: `{ documentId, ownerId, title }`
  - `'document.deleted'`: `{ documentId, ownerId }`
  - Overloads `emit<K extends keyof EventMap>` and `on<K extends keyof EventMap>` for compile-time payload safety.
- **`registerEventHandlers()`**:
  - Logs `user.registered` and `document.deleted`.
  - On `'document.created'`, asynchronously runs `prisma.document.update` to `connect` `data.ownerId` into `collaborators` (wrapped in `try/catch` so async event errors don't crash the process).

```ts
// backend/src/events/event-bus.ts
export type EventMap = {
  'user.registered': { userId: string; email: string; name?: string | null };
  'document.created': { documentId: string; ownerId: string; title: string };
  'document.deleted': { documentId: string; ownerId: string };
};

class TypedEventEmitter extends EventEmitter {
  emit<K extends keyof EventMap>(event: K, payload: EventMap[K]): boolean {
    return super.emit(event, payload);
  }
  on<K extends keyof EventMap>(event: K, listener: (payload: EventMap[K]) => void): this {
    return super.on(event, listener);
  }
}

export const eventBus = new TypedEventEmitter();
```

### 4.6 Auth & Document Services, Controllers & Routes

| Endpoint | Route Middleware | Controller → Service Method | Behavior & Access Control |
|---|---|---|---|
| `POST /api/auth/register` | `validate({ body: registerSchema })` | `authController.register` → `authService.register` | Checks duplicate email (`409 USER_ALREADY_EXISTS`), hashes password, creates user with `select` (no password), signs 7d JWT, emits `user.registered`, returns `201`. |
| `POST /api/auth/login` | `validate({ body: loginSchema })` | `authController.login` → `authService.login` | Finds user by email, verifies bcrypt hash; throws uniform `401 INVALID_CREDENTIALS` for both missing user and wrong password (prevents email enumeration), returns `200` + JWT. |
| `GET /api/auth/me` | `requireAuth` | `authController.me` → `authService.getMe` | Looks up `req.user!.userId` via safe `select`; throws `404 USER_NOT_FOUND` if missing. |
| `GET /api/documents` | `requireAuth` (router-level) | `docController.list` → `documentService.getUserDocuments` | Queries `OR: [{ ownerId: userId }, { collaborators: { some: { id: userId } } }]`, ordered by `updatedAt: 'desc'`. |
| `POST /api/documents` | `requireAuth`, `validate(createDocumentSchema)` | `docController.create` → `documentService.createDocument` | Creates document owned by `userId`, emits `document.created`, returns `201`. |
| `GET /api/documents/:id` | `requireAuth`, `validate(documentIdParamSchema)` | `docController.get` → `documentService.getDocumentById` | Fetches doc + owner + collaborators (`404` if missing). Checks `isOwner \|\| isCollaborator`; throws `403 FORBIDDEN` otherwise. |
| `PATCH /api/documents/:id` | `requireAuth`, `validate(params + body)` | `docController.updateTitle` → `documentService.updateDocument` | **Owner-only** (`doc.ownerId !== userId` → `403 FORBIDDEN`). Updates `title`. |
| `DELETE /api/documents/:id` | `requireAuth`, `validate(documentIdParamSchema)` | `docController.deleteDoc` → `documentService.deleteDocument` | **Owner-only**. Deletes document and emits `document.deleted`. |
| `POST /api/documents/:id/collaborators` | `requireAuth`, `validate(params + body)` | `docController.addCollaborator` → `documentService.addCollaborator` | **Owner-only**. Finds target user by lowercased email (`404 USER_NOT_FOUND` if unregistered), connects them to `collaborators`, returns updated `collaborators`. |
| `DELETE /api/documents/:id/collaborators/:userId` | `requireAuth`, `validate(collaboratorParamSchema)` | `docController.removeCollaborator` → `documentService.removeCollaborator` | **Owner-only**. Rejects removing owner (`400 BAD_REQUEST`), disconnects collaborator from relation. |

Sample ACL + Prisma query pattern from `backend/src/services/document.service.ts`:

```ts
// List owned OR collaborated documents
async getUserDocuments(userId: string) {
  return await prisma.document.findMany({
    where: {
      OR: [
        { ownerId: userId },
        { collaborators: { some: { id: userId } } },
      ],
    },
    orderBy: { updatedAt: 'desc' },
  });
}

// Enforce Owner-or-Collaborator access check
const isOwner = doc.ownerId === userId;
const isCollaborator = doc.collaborators.some((c) => c.id === userId);
if (!isOwner && !isCollaborator) {
  throw new AppError('Access denied to this document', 403, 'FORBIDDEN');
}
```

### 4.7 Hocuspocus Real-Time Collaboration Server (`backend/src/hocuspocus.ts`)
`createHocuspocusServer(port?)` configures a `Server<CollabContext>` with:
- **`debounce: 2000`, `maxDebounce: 10000`**: Batches rapid keystrokes before calling `onStoreDocument`, guaranteeing a database write at least every 10 seconds during continuous editing, or 2 seconds after edits pause (and on last client disconnect).
- **`buildExtensions()`**: If `process.env.REDIS_URL` is set, registers `@hocuspocus/extension-redis` with `ioredis` (`maxRetriesPerRequest: null`, `enableReadyCheck: false`) so multiple backend instances broadcast Yjs updates and Awareness states via Redis Pub/Sub. Falls back cleanly to single-instance mode if unset.
- **Lifecycle Hooks:**
  1. `onAuthenticate({ token, documentName })`: Rejects missing/invalid JWT (`verifyToken`), fetches `doc` from Prisma, checks `isOwner || isCollaborator` (`Access denied` if neither), and returns `{ userId, email }` into `data.context`.
  2. `onLoadDocument({ document, documentName })`: Reads `ydocData` (`Bytes`) from PostgreSQL and merges it into the in-memory `Y.Doc` using `Y.applyUpdate(document, new Uint8Array(ydocData.ydocData))`.
  3. `onStoreDocument({ document, documentName })`: Encodes the entire CRDT state into a binary `Uint8Array` via `Y.encodeStateAsUpdate(document)` and persists `Buffer.from(state)` into `document.ydocData`.
  4. `onConnect` / `onDisconnect`: Logs room connections and remaining client counts.

```ts
// backend/src/hocuspocus.ts
async onAuthenticate({ token, documentName }) {
  if (!token) throw new Error('Unauthorized');
  const payload = verifyToken(token);
  if (!payload) throw new Error('Unauthorized');

  const doc = await prisma.document.findUnique({
    where: { id: documentName },
    select: { ownerId: true, collaborators: { select: { id: true } } },
  });
  if (!doc) throw new Error('Document not found');

  const isOwner = doc.ownerId === payload.userId;
  const isCollaborator = doc.collaborators.some((collab) => collab.id === payload.userId);
  if (!isOwner && !isCollaborator) throw new Error('Access denied');

  return { userId: payload.userId, email: payload.email };
},

async onLoadDocument({ document, documentName }) {
  const ydocData = await prisma.document.findUnique({
    where: { id: documentName },
    select: { ydocData: true },
  });
  if (ydocData?.ydocData) {
    Y.applyUpdate(document, new Uint8Array(ydocData.ydocData));
  }
},

async onStoreDocument({ document, documentName }) {
  const state = Y.encodeStateAsUpdate(document);
  await prisma.document.update({
    where: { id: documentName },
    data: { ydocData: Buffer.from(state) },
  });
}
```

---

## 5. Frontend Deep Dive (`app/`, `hooks/`, `lib/`, `components/`)

### 5.1 App Router Pages & Root Layout
- **`app/layout.tsx`**:
  - Loads `Geist` and `Geist_Mono` via `next/font/google` exposing CSS variables `--font-geist-sans` and `--font-geist-mono`.
  - Exports Next.js `Metadata` (`title`, `description`).
  - Uses Next.js 16 typed `LayoutProps<"/">`.
- **`app/(home)/page.tsx`**:
  - Client Component (`'use client'`). Uses a `mounted` state guard (`useEffect(() => setMounted(true), [])`) that renders an identical static header + pulse skeleton on initial SSR/hydration before rendering `<WorkspaceView />`, preventing React hydration mismatches caused by `localStorage` auth reads.
- **`app/documents/[documentId]/page.tsx`**:
  - Async **Server Component** using Next.js 15/16 async `params: Promise<{ documentId: string }>` and `searchParams: Promise<{ template?: string }>`. Awaits both and passes `documentId` and `initialTemplateId` to the Client Component `<TextEditor />` (`app/documents/[documentId]/editor.tsx`).

```tsx
// app/documents/[documentId]/page.tsx
interface DocumentProps {
  params: Promise<{ documentId: string }>;
  searchParams: Promise<{ template?: string }>;
}

export default async function DocumentIDpage({ params, searchParams }: DocumentProps) {
  const { documentId } = await params;
  const { template } = await searchParams;

  return (
    <div className="min-h-screen bg-slate-50/60 selection:bg-indigo-500/15">
      <TextEditor documentId={documentId} initialTemplateId={template} />
    </div>
  );
}
```

### 5.2 API Client, Auth Storage & Global Hooks
- **`lib/api.ts` (`apiFetch<T>` & `ApiClientError`)**:
  - Wraps native `fetch` against `NEXT_PUBLIC_API_URL` (fallback `http://localhost:4000`).
  - Auto-injects `Content-Type: application/json` and `Authorization: Bearer <token>` from `getAuthToken()` unless overridden.
  - Detects network/connection failures (`TypeError` / network message) and surfaces a descriptive `NETWORK_ERROR` (`statusCode: 0`).
  - On `!response.ok`, parses `{ error: { code, message, details } }`, unwraps Zod's `details` field errors if `message === 'Invalid request payload'`, and automatically calls `clearAuth()` on HTTP `401`.
  - Returns `{}` on `204 No Content`.

```ts
// lib/api.ts
export async function apiFetch<T>(endpoint: string, options: FetchOptions = {}): Promise<T> {
  const { token, headers: customHeaders, ...restOptions } = options;
  const authToken = token !== undefined ? token : getAuthToken();
  const url = endpoint.startsWith('http') ? endpoint : `${API_BASE_URL}${endpoint}`;

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
    ...(customHeaders as Record<string, string>),
  };

  const response = await fetch(url, { headers, ...restOptions });
  if (!response.ok) {
    // ...parses errorData, unwraps Zod fieldErrors
    if (response.status === 401) clearAuth();
    throw new ApiClientError(message, response.status, code, details);
  }
  if (response.status === 204) return {} as T;
  return response.json() as Promise<T>;
}
```
- **`lib/auth-storage.ts`**:
  - Safely reads/writes `converge_token` and `converge_user` in `localStorage` with `typeof window === 'undefined'` SSR guards.
  - Emits a custom DOM event `window.dispatchEvent(new CustomEvent('converge:auth-change', ...))` on `setAuth`/`clearAuth`.
  - `onAuthChange(callback)` subscribes to **both** `converge:auth-change` (same-tab reactive updates) and the native `'storage'` event (cross-tab synchronization), returning an unsubscribe cleanup function.

```ts
// lib/auth-storage.ts
export function setAuth(token: string, user: User): void {
  if (typeof window === 'undefined') return;
  localStorage.setItem(TOKEN_KEY, token);
  localStorage.setItem(USER_KEY, JSON.stringify(user));
  window.dispatchEvent(new CustomEvent(AUTH_CHANGE_EVENT, { detail: { token, user } }));
}

export function onAuthChange(callback: (auth: { token: string | null; user: User | null }) => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const handler = () => callback({ token: getAuthToken(), user: getAuthUser() });
  window.addEventListener(AUTH_CHANGE_EVENT, handler);
  window.addEventListener('storage', handler);
  return () => {
    window.removeEventListener(AUTH_CHANGE_EVENT, handler);
    window.removeEventListener('storage', handler);
  };
}
```
- **`hooks/use-auth.ts`**:
  - Uses lazy initializers (`useState(() => getAuthUser())`) to read cached auth state once on mount.
  - Subscribes to `onAuthChange` in `useEffect`.
  - Re-validates the JWT against `GET /api/auth/me` whenever `token` changes, using an `active` boolean flag in `useEffect` cleanup to prevent stale promise resolutions from updating state after unmount or token change.
  - Provides `login`, `register`, `logout`, `refreshUser`, and `demoLogin` (attempts login as `tarun@example.com` and automatically registers the demo account if `INVALID_CREDENTIALS` is returned).
- **`hooks/use-documents.ts`**:
  - Fetches `GET /api/documents` when `isAuthenticated` becomes true (also uses `active` cleanup flag and clears documents on logout).
  - Computes `filteredDocuments` via `useMemo` based on `searchQuery`.
  - `createDocument`, `updateDocumentTitle`, and `deleteDocument` call the REST API and update local React state immediately upon resolution.
- **`hooks/use-mobile.ts`**:
  - `useIsMobile()` uses `window.matchMedia('(max-width: 767px)')` with a `'change'` listener and cleanup.

### 5.3 Real-Time Collaboration & Editor Hooks (`app/documents/[documentId]/hooks/`)
- **`use-collaboration.ts`**:
  - `useMemo(() => new Y.Doc(), [documentId])`: Instantiates one `Y.Doc` per `documentId` and calls `ydoc.destroy()` in cleanup.
  - Connects `new HocuspocusProvider({ url: COLLAB_WS_URL, name: documentId, document: ydoc, token, ... })` inside `useEffect` (skips if `documentId === 'default-doc'` or no JWT token).
  - Tracks `connectionStatus` (`connected` / `connecting` / `offline`), `isSynced`, `hasUnsyncedChanges` (`number > 0`), `authError`, and `remotePeers`.
  - `onAwarenessChange`: Filters out local client (`state.clientId !== ydoc.clientID`) and maps remote user metadata (`id`, `name`, `avatarText`, `color`).
  - `getColorForUser(seed)`: Deterministic polynomial hash (`hash * 31 + charCode`) indexing into 7 `PEER_COLORS`.
  - `getAvatarText(name, email)`: Generates 2-letter uppercase initials.

```ts
// app/documents/[documentId]/hooks/use-collaboration.ts
const ydoc = useMemo(() => new Y.Doc(), [documentId]);

useEffect(() => {
  const token = getAuthToken();
  if (!documentId || documentId === 'default-doc' || !token) {
    setConnectionStatus('offline');
    return;
  }

  const collabProvider = new HocuspocusProvider({
    url: COLLAB_WS_URL,
    name: documentId,
    document: ydoc,
    token,
    onStatus: ({ status }) =>
      setConnectionStatus(status === 'connected' ? 'connected' : status === 'connecting' ? 'connecting' : 'offline'),
    onSynced: ({ state }) => setIsSynced(state),
    onUnsyncedChanges: ({ number }) => setHasUnsyncedChanges(number > 0),
    onAwarenessChange: ({ states }) => {
      const remoteStates = states.filter((s) => s.clientId !== ydoc.clientID && s.user);
      setRemotePeers(remoteStates.map((s) => ({
        id: `${s.user!.id || 'peer'}-${s.clientId}`,
        name: String(s.user!.name || s.user!.email || 'Collaborator'),
        avatarText: getAvatarText(s.user!.name, s.user!.email),
        role: 'editor' as const,
        color: s.user!.color || getColorForUser(s.user!.id || String(s.clientId)),
      })));
    },
  });

  setProvider(collabProvider);
  return () => {
    collabProvider.destroy();
    setProvider(null);
  };
}, [documentId, ydoc, currentUser?.id]);
```

- **`use-editor-events.ts`**:
  - ProseMirror/TipTap mutates internal editor state rather than triggering React re-renders automatically. This hook subscribes to `editor.on('transaction' | 'selectionUpdate' | 'update', ...)` and increments a `tick` counter.
  - Recomputes `canUndo`, `canRedo`, `activeState` (14 boolean flags for bold, italic, underline, strike, code, alignments, lists, blockquote, table, link), `currentFont`, and `currentFontSize` via `useMemo` keyed on `[editor, tick]`.

```ts
// app/documents/[documentId]/hooks/use-editor-events.ts
const [tick, setTick] = useState(0);

useEffect(() => {
  if (!editor) return;
  const handleUpdate = () => setTick((prev) => prev + 1);
  editor.on('transaction', handleUpdate);
  editor.on('selectionUpdate', handleUpdate);
  editor.on('update', handleUpdate);
  return () => {
    editor.off('transaction', handleUpdate);
    editor.off('selectionUpdate', handleUpdate);
    editor.off('update', handleUpdate);
  };
}, [editor]);
```
- **`use-document-storage.ts`**:
  - Legacy/local-draft hook (debounces 600ms on `editor.on('update')` to write `editor.getHTML()` to `localStorage`). Note: `editor.tsx` currently derives `saveStatus` from Hocuspocus (`hasUnsyncedChanges` / `isSynced` / `connectionStatus`) rather than this hook.

### 5.4 TipTap Editor Core & Custom Extension
- **`app/extentions/font-size.tsx`**:
  - Custom TipTap `Extension.create({ name: 'fontSize' })`.
  - Uses TypeScript **module augmentation** (`declare module "@tiptap/core" { interface Commands<ReturnType> { ... } }`) so `editor.commands.setFontSize(...)` is typed.
  - `addGlobalAttributes()`: Attaches `fontSize` attribute to `textStyle` marks, parsing `element.style.fontSize` and rendering inline `style="font-size: ..."`.
  - `addCommands()`: Defines `setFontSize(fontSize)` (`chain().setMark('textStyle', { fontSize }).run()`) and `unsetFontSize()` (`setMark('textStyle', { fontSize: null }).removeEmptyTextStyle().run()`).

```ts
// app/extentions/font-size.tsx
declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    fontSize: {
      setFontSize: (fontSize: string) => ReturnType;
      unsetFontSize: () => ReturnType;
    };
  }
}

export const FontSize = Extension.create({
  name: "fontSize",
  addOptions() { return { types: ["textStyle"] }; },
  addGlobalAttributes() {
    return [{
      types: this.options.types,
      attributes: {
        fontSize: {
          default: null,
          parseHTML: (element) => element.style.fontSize || null,
          renderHTML: (attributes) => attributes.fontSize ? { style: `font-size: ${attributes.fontSize}` } : {},
        },
      },
    }];
  },
  addCommands() {
    return {
      setFontSize: (fontSize: string) => ({ chain }) =>
        chain().setMark("textStyle", { fontSize }).run(),
      unsetFontSize: () => ({ chain }) =>
        chain().setMark("textStyle", { fontSize: null }).removeEmptyTextStyle().run(),
    };
  },
});
```

- **`app/documents/[documentId]/editor.tsx`**:
  - Fetches document metadata (`GET /api/documents/${documentId}`) on mount to populate `documentTitle`, `ownerId`, and `collaborators`.
  - `handleTitleChange` updates local title optimistically and fires `PATCH /api/documents/${documentId}`.
  - Initializes `useEditor` with `immediatelyRender: false` (prevents TipTap SSR hydration errors in Next.js) and dependency array `[ydoc, provider]`.
  - Configures `StarterKit` with `undoRedo: false` (because `Collaboration` provides CRDT-safe distributed history via Yjs `UndoManager`), `link: false`, and `underline: false` (configured explicitly via `Link` and `Underline` extensions).
  - Conditionally mounts `CollaborationCaret.configure({ provider, user })` once `provider` is ready.
  - **Template Seeding Guard:** Once `editor && isSynced && initialTemplate && !hasSeededTemplateRef.current`, checks `ydoc.getXmlFragment('default').length === 0` before calling `editor.commands.setContent(initialTemplate.content)` so opening an already-populated collaborative doc with `?template=` never overwrites existing content.
  - **Live Awareness Updates:** Syncs `provider.awareness.setLocalStateField('user', ...)` whenever `currentUser` (`id`, `name`, `color`) changes (e.g., via `ProfileModal`).

```tsx
// app/documents/[documentId]/editor.tsx
const editor = useEditor({
  immediatelyRender: false,
  extensions: [
    StarterKit.configure({ heading: { levels: [1, 2, 3] }, undoRedo: false, link: false, underline: false }),
    Collaboration.configure({ document: ydoc }),
    ...(provider ? [CollaborationCaret.configure({ provider, user: { id: currentUser.id, name: currentUser.name, color: currentUser.color } })] : []),
    // ...Underline, TextAlign, Table, Image, TaskList, Link, TextStyle, Color, FontFamily, FontSizeExtension, Highlight
  ],
}, [ydoc, provider]);

// Seed initial template once after sync if the Yjs document is still empty
useEffect(() => {
  if (!editor || !isSynced || !initialTemplate || hasSeededTemplateRef.current) return;
  if (ydoc.getXmlFragment('default').length === 0) {
    editor.commands.setContent(initialTemplate.content);
  }
  hasSeededTemplateRef.current = true;
}, [editor, isSynced, initialTemplate, ydoc]);
```

### 5.5 Editor UI Components (`app/documents/[documentId]/components/`)

| Component | Key Functions, APIs & Web Dev Techniques |
|---|---|
| `header/document-header.tsx` | Sticky frosted header (`backdrop-blur-md`). Inline click-to-edit title input (`autoFocus`, `Enter` commits, `Escape` reverts, `onBlur` commits). Save status badge (`Saving...` ping vs `Synced`). Layout mode switcher (`canvas` / `paginated` / `wide`). |
| `header/presence-bar.tsx` | Displays connection status (`Live` + `simulatedLatency`) and overlapping avatar stack (`[currentUser, ...remotePeers]`) with color rings and click-to-open `ProfileModal`. |
| `toolbar/editor-toolbar.tsx` | Floating toolbar using **`onMouseDown={(e) => e.preventDefault()}`** on every button so clicking formatting controls never steals focus or collapses the text selection inside ProseMirror. |
| `toolbar/color-picker-popover.tsx` | Text color & highlight popovers. Saves ProseMirror selection range (`savedSelectionRef`) on `mousedown`, closes on outside click (`document.addEventListener('mousedown', ...)` + `ref.current.contains`), and restores selection with `setTextSelection` before applying `setColor` / `setHighlight`. |
| `toolbar/table-grid-popover.tsx` | Interactive 6×6 hover matrix (`MAX_ROWS = 6`, `MAX_COLS = 6`) for inserting tables. Attempts `insertTable({ rows, cols, withHeaderRow: true })`, falls back to `splitBlock().setParagraph().insertTable(...)`, and finally raw HTML fallback. |
| `toolbar/font-family-select.tsx` | Native `<select>` styled with `appearance-none` calling `setFontFamily` / `unsetFontFamily`. |
| `toolbar/font-size-select.tsx` | Stepper (`-2px` / `+2px` clamped `8–72px`) + dropdown (`12px–48px`) calling custom `setFontSize` command. |
| `toolbar/heading-select.tsx` | Switches between `paragraph` and `h1`–`h3`. |
| `bubble-menu/editor-bubble-menu.tsx` | Uses TipTap's `<BubbleMenu>` (`@tiptap/react/menus`) appearing on text selection with inline marks, `extendMarkRange('link').setLink(...)`, highlight, and `unsetAllMarks().clearNodes()`. |
| `slash-command/slash-menu.tsx` & `slash-commands.ts` | Custom `/` command palette. Hooks into `editor.setOptions({ editorProps: { handleKeyDown } })`, queries cursor screen coordinates via `view.coordsAtPos(from)`, filters `SLASH_COMMANDS`, handles `ArrowUp`/`ArrowDown`/`Enter`/`Escape`/`Backspace`, and removes `/query` via `doc.textBetween(...)` + `deleteRange(...)` before running the command. |
| `table-actions/table-floating-bar.tsx` | Fixed bottom contextual bar rendered only when `activeState.isTable` is true (`addRowBefore`, `addRowAfter`, `deleteRow`, `addColumnBefore`, `addColumnAfter`, `deleteColumn`, `toggleHeaderRow`, `deleteTable`). |
| `sidebar/editor-sidebar.tsx` | Slide-in drawer with 3 tabs: **Outline** (traverses `editor.state.doc.descendants` for `heading` nodes and scrolls via `editor.view.nodeDOM(pos)` + `scrollIntoView({ behavior: 'smooth', block: 'start' })`), **Stats** (words, chars, non-empty paragraphs, reading time at 200 WPM), and **Templates** (insert below or confirm-replace). |
| `canvas/editor-canvas.tsx` & `remote-cursors.tsx` | Applies dynamic max-width (`max-w-[850px]` / `max-w-[816px]` / `max-w-5xl`) and CSS zoom (`transform: scale(${zoomLevel / 100})`, `transformOrigin: 'top center'`). `RemoteCursors` is rendered with `remoteCursors={[]}` because live carets are rendered inline by TipTap `CollaborationCaret`. |
| `footer/editor-footer.tsx` | Live word/character count (`editor.getText()`), zoom controls (`50%–150%`), fullscreen toggle. |
| `modals/export-modal.tsx` & `utils/json-to-markdown.ts` | Client-side multi-format export: **PDF** (`window.print()` paired with `@media print` CSS), **Markdown** (custom recursive AST serializer `tiptapJsonToMarkdown(editor.getJSON())` handling headings, marks, nested/task lists, code blocks, images, and GFM tables with pipe escaping), **HTML** (styled standalone HTML5 doc), **Plain Text**, and **Clipboard** (`navigator.clipboard.writeText`). Downloads use `Blob` → `URL.createObjectURL` → programmatic `<a download>` click → `URL.revokeObjectURL`. |
| `modals/share-modal.tsx` | Owner-gated collaborator management (`POST /api/documents/:id/collaborators`, `DELETE /api/documents/:id/collaborators/:userId`), role badges (`Owner` / `Editor`), Escape-key close handler, and room URL copy. |
| `modals/template-picker-modal.tsx` | Split-pane modal with category tabs, search filter, preview panel, and Replace/Append actions. |
| `modals/profile-modal.tsx` | Lets user customize local display name and cursor presence color (8 presets), propagating live via Yjs Awareness. |
| `app/documents/templates.ts` | Defines 6 rich HTML `TEMPLATES` (`resume`, `leave-letter`, `software-rfc`, `meeting-notes`, `weekly-report`, `blank`) + `TEMPLATE_ALIASES` (`spec -> software-rfc`, `meeting -> meeting-notes`, etc.) used by `getTemplateById`. |

#### Highlighted Frontend Patterns (Sample Code)

**1. Preserving Editor Selection on Toolbar/Popover Clicks (`color-picker-popover.tsx`)**
```tsx
const saveSelection = () => {
  if (editor?.state) {
    const { from, to } = editor.state.selection;
    savedSelectionRef.current = { from, to };
  }
};

const applyColor = (hex: string) => {
  setShowTextColor(false);
  const chain = editor.chain().focus();
  if (savedSelectionRef.current && savedSelectionRef.current.from !== savedSelectionRef.current.to) {
    chain.setTextSelection(savedSelectionRef.current);
  }
  hex === '#0f172a' ? (chain as any).unsetColor().run() : (chain as any).setColor(hex).run();
};
```

**2. Slash Menu Caret Positioning & Text Deletion (`slash-menu.tsx`)**
```tsx
// Position popup near cursor using ProseMirror coordinates
const { from } = editor.state.selection;
const start = view.coordsAtPos(from);
setCoords({ x: start.left, y: start.bottom + 6 });

// Strip "/query" before executing block command
const textBefore = editor.state.doc.textBetween(Math.max(0, from - 20), from, '\n');
const slashIndex = textBefore.lastIndexOf('/');
if (slashIndex !== -1) {
  const deleteLength = textBefore.length - slashIndex;
  editor.chain().focus().deleteRange({ from: from - deleteLength, to: from }).run();
}
command.action(editor);
```

**3. ProseMirror AST Traversal for Outline & Scroll-to-Heading (`editor-sidebar.tsx`)**
```tsx
const headings = useMemo<TableOfContentsHeading[]>(() => {
  if (!editor) return [];
  const items: TableOfContentsHeading[] = [];
  editor.state.doc.descendants((node, pos) => {
    if (node.type.name === 'heading') {
      items.push({ id: `heading-${pos}`, text: node.textContent || 'Untitled Heading', level: node.attrs.level || 1, pos });
    }
  });
  return items;
}, [editor, editor?.state.doc]);

const scrollToPos = (pos: number) => {
  editor?.commands.focus(pos);
  const domNode = editor?.view.nodeDOM(pos);
  if (domNode instanceof HTMLElement) domNode.scrollIntoView({ behavior: 'smooth', block: 'start' });
};
```

**4. Client-Side Blob File Download (`export-modal.tsx`) & JSON-to-Markdown (`json-to-markdown.ts`)**
```ts
// export-modal.tsx
const downloadFile = (filename: string, content: string, mimeType: string) => {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
};
```

### 5.6 Workspace Dashboard & Styling (`components/workspace/*`, `components/ui/*`, `app/globals.css`)
- **Active Workspace (`components/workspace/workspace-view.tsx`)**: Rendered by `app/(home)/page.tsx`. Combines navbar, search bar, guest welcome card + 1-click demo login, 5 quick-start template cards, document cards with dropdown actions (Open, Copy link, Rename, Delete), and inline shadcn `Dialog` modals for Auth, Rename, and Delete. Uses `suppressHydrationWarning` on relative timestamps (`formatDistanceToNow`).
- **Modular Workspace Components (also in `components/workspace/`)**: `workspace-shell.tsx`, `workspace-navbar.tsx` (adds global `/` keyboard shortcut to focus search), `guest-landing.tsx`, `template-gallery.tsx`, `document-controls.tsx`, `document-grid.tsx`, `document-card.tsx`, `document-table.tsx`, `document-row.tsx`, `document-empty-state.tsx`, `auth-dialog.tsx`, `rename-dialog.tsx` (uses `key={document.id}` on inner `RenameForm` to reset form state cleanly when switching documents!), `delete-dialog.tsx`, `workspace-skeleton.tsx`.
- **UI Primitives (`components/ui/*`)**: Built on `@base-ui/react` (`DialogPrimitive`, `MenuPrimitive`, `ButtonPrimitive`, `InputPrimitive`) styled with `cva` and Tailwind v4 tokens.
- **Global CSS (`app/globals.css`)**:
  - Defines light/dark CSS variables using perceptual **`oklch(...)`** color space.
  - Styles `.tiptap` / `.ProseMirror` typography, code blocks, and `mark` highlights (`box-decoration-break: clone` for clean multi-line wraps).
  - Overrides Tailwind v4 Preflight on tables (`border-collapse: collapse !important; table-layout: fixed !important;`) and prevents empty cells from collapsing (`td > p { min-height: 1.5em !important; }`).
  - Styles interactive task checkboxes (`ul[data-type="taskList"] li[data-type="taskItem"][data-checked="true"] > div { text-decoration: line-through; }`).
  - Styles real-time Yjs cursors (`.collaboration-carets__caret`, `.collaboration-carets__label`).
  - Defines `@media print` rules hiding `header, footer, nav, aside, .print\:hidden` and resetting canvas margins/borders for clean PDF output.

```css
/* app/globals.css — Print PDF export & Yjs collaboration carets */
@media print {
  @page { margin: 1.5cm; }
  header, footer, nav, aside, .floating-island, .print\:hidden {
    display: none !important;
  }
}

.collaboration-carets__caret {
  border-left: 2px solid #0d0d0d;
  border-right: 2px solid #0d0d0d;
  margin-left: -1px;
  margin-right: -1px;
  pointer-events: none;
  position: relative;
}
```

---

## 6. Web Development Concepts Cheat Sheet (Mapped to Your Code)

1. **CRDTs (Conflict-free Replicated Data Types) vs. Operational Transformation (OT)**
   - *Where:* `use-collaboration.ts`, `backend/src/hocuspocus.ts`, `editor.tsx`.
   - *Concept:* Yjs represents the document as a replicated tree/sequence with unique client IDs & Lamport-style logical clocks. Concurrent edits commute and converge to the exact same state without a central lock or server-side OT transform matrix.
2. **Ephemeral Presence vs. Persistent Document State**
   - *Where:* `HocuspocusProvider` `onAwarenessChange` + `CollaborationCaret` vs `Y.encodeStateAsUpdate` in `onStoreDocument`.
   - *Concept:* Document content lives in `Y.Doc` and is persisted as binary `Bytes` in Postgres; cursor positions, user names, and colors travel over Yjs **Awareness** (ephemeral, in-memory/Redis pub-sub, never saved to Postgres).
3. **WebSockets vs. HTTP REST**
   - *Where:* Express `/api/*` (`lib/api.ts`) vs Hocuspocus WS (`use-collaboration.ts`).
   - *Concept:* REST handles stateless CRUD, authentication, and ACL management; persistent full-duplex WebSockets handle low-latency binary CRDT deltas and presence updates.
4. **Stateless JWT Authentication & Bcrypt Hashing**
   - *Where:* `backend/src/lib/auth.ts`, `backend/src/middleware/auth.ts`, `backend/src/hocuspocus.ts` (`onAuthenticate`).
   - *Concept:* Same JWT (`7d` expiry) authenticates both Express REST routes (via `Authorization: Bearer`) and Hocuspocus WebSocket handshakes (`token` parameter).
5. **Role-Based / Resource-Level Access Control (ACL)**
   - *Where:* `backend/src/services/document.service.ts` & `backend/src/hocuspocus.ts`.
   - *Concept:* Read/collaborate allowed for `ownerId === userId` or `collaborators`; rename, delete, and share/unshare restricted strictly to the document owner.
6. **Runtime Schema Validation & Type Inference**
   - *Where:* `backend/src/middleware/validate.ts`, `backend/src/schemas/*.ts`.
   - *Concept:* Zod validates untrusted HTTP `params`, `query`, and `body` at runtime and derives TypeScript types (`z.infer`) from a single source of truth.
7. **Event-Driven Decoupling (Observer / Pub-Sub Pattern)**
   - *Where:* `backend/src/events/event-bus.ts`, `backend/src/events/handlers/index.ts`, `backend/src/hocuspocus.ts` (Redis Pub/Sub).
   - *Concept:* In-process `TypedEventEmitter` decouples core transactions from side effects; Redis Pub/Sub decouples WebSocket rooms across multiple backend nodes.
8. **Next.js App Router: Server Components, Client Components & Hydration Safety**
   - *Where:* `app/documents/[documentId]/page.tsx` (async Server Component), `app/(home)/page.tsx` (`mounted` guard), `editor.tsx` (`immediatelyRender: false`), `workspace-view.tsx` (`suppressHydrationWarning`).
   - *Concept:* Prevents hydration mismatches between server HTML and client `localStorage` / relative dates / ProseMirror DOM.
9. **ProseMirror Editor State, AST Traversal & Selection Preservation**
   - *Where:* `use-editor-events.ts`, `editor-sidebar.tsx` (`doc.descendants`), `json-to-markdown.ts`, `color-picker-popover.tsx`, `editor-toolbar.tsx`.
   - *Concept:* `onMouseDown={(e) => e.preventDefault()}` prevents focus loss; `savedSelectionRef` restores selection ranges across popover clicks; `tick` bridges imperative ProseMirror transactions into React state.
10. **Client-Side File Generation, Print Media CSS & Browser APIs**
    - *Where:* `export-modal.tsx`, `app/globals.css`, `lib/auth-storage.ts`.
    - *Concept:* `Blob` + `URL.createObjectURL` + `URL.revokeObjectURL` for memory-safe downloads; `window.print()` + `@media print`; `CustomEvent` + `storage` event for reactive local storage sync; `matchMedia` for responsive detection.

---

## 7. Interview Questions, Trade-Offs & Honest Code Critique

Use these to show deep ownership and senior-level engineering judgment in interviews:

### Architecture & Real-Time Sync
- **Q: Why did you choose Yjs + Hocuspocus over plain WebSockets broadcasting HTML/JSON?**
  - *Answer:* Broadcasting raw JSON/HTML causes last-write-wins overwrites when two users type concurrently. Yjs models edits as a CRDT so concurrent insertions/deletions merge deterministically without locks, and supports offline edits + automatic reconciliation upon reconnect.
- **Q: How do you avoid hitting PostgreSQL on every single keystroke?**
  - *Answer:* Hocuspocus batches updates in memory and triggers `onStoreDocument` with `debounce: 2000` and `maxDebounce: 10000` (plus on final client disconnect), serializing the `Y.Doc` once per settled window as `Bytes` (`ydocData`).
- **Q: How does your app scale beyond one backend server?**
  - *Answer:* `backend/src/hocuspocus.ts` conditionally enables `@hocuspocus/extension-redis` with `ioredis` whenever `REDIS_URL` is set, synchronizing Yjs room updates and Awareness states across instances via Redis Pub/Sub.
- **Q: Why did you disable `undoRedo` in TipTap `StarterKit`?**
  - *Answer:* Standard ProseMirror history reverses *all* transactions including remote collaborators' edits. With `undoRedo: false`, `@tiptap/extension-collaboration` binds `Ctrl+Z`/`Ctrl+Y` to Yjs's `UndoManager`, which only undoes the *local* user's operations.

### Security, Auth & Database
- **Q: Where is your JWT stored, and what is the trade-off?**
  - *Answer:* It's stored in `localStorage` (`lib/auth-storage.ts`) so both REST (`apiFetch`) and the WebSocket client (`HocuspocusProvider({ token })`) can read and attach it across origins easily. The trade-off is exposure to XSS compared to `HttpOnly` cookies; mitigating this requires strict CSP/sanitization or switching to short-lived access tokens / WebSocket ticket exchange.
- **Q: How do you prevent unauthorized users from joining a document's WebSocket room?**
  - *Answer:* Hocuspocus `onAuthenticate` verifies the JWT via `verifyToken(token)`, queries Prisma for the document's `ownerId` and `collaborators`, and throws `Access denied` before any `Y.Doc` state is loaded or synced.
- **Q: Why does `login` return `"Invalid email or password"` for both unknown emails and wrong passwords?**
  - *Answer:* Returning distinct errors lets attackers enumerate registered email addresses.

### Code Quality & Known Trade-Offs (Great for "What would you improve next?" questions!)
1. **Hardcoded Latency Display:** `DocumentEditor` passes `simulatedLatency={12}` to `DocumentHeader` / `PresenceBar` — replacing this with a real WebSocket RTT ping measurement would make the telemetry genuine.
2. **`SlashMenu` `editor.setOptions` Overlap:** `SlashMenu` calls `editor.setOptions({ editorProps: { handleKeyDown } })`, which replaces `editorProps` on the editor instance (whereas `editor.tsx` sets `editorProps.attributes`). Moving the slash menu to a proper TipTap `Suggestion` plugin (`@tiptap/suggestion`) or ProseMirror plugin would avoid overwriting `editorProps`.
3. **Auth Hook Token Refresh Loop Subtlety:** In `hooks/use-auth.ts`, the `useEffect` that validates `token` against `/api/auth/me` calls `setAuth(token, data.user)` on success, which dispatches `converge:auth-change`; because `token` value doesn't change (`setToken(nextToken)` is a no-op for equal primitive strings in React), it doesn't loop, though updating storage inside the validation effect is only needed when `user` fields change.
4. **Template Alias Mismatch:** `components/workspace/template-gallery.tsx` has a `'prd'` template ID, whereas `app/documents/templates.ts` `TEMPLATE_ALIASES` maps `spec`, `rfc`, `meeting`, `retro`, `weekly`, `resume`, `leave`, `blank` (no `'prd'` entry yet), and `workspace-view.tsx` is the active home view while `workspace-shell.tsx` and its modular subcomponents represent a parallel refactored shell.
5. **Client-Only Template Seeding Race:** If two collaborators open a brand-new `?template=` URL simultaneously before either finishes `isSynced`, both could seed the template twice. Seeding initial template content server-side during `POST /api/documents` (encoding initial `ydocData`) would make template creation atomic.
6. **Document Metadata vs. CRDT State:** Document `title` lives in Postgres (`PATCH /api/documents/:id`) rather than inside `Y.Doc` (so renaming in the editor header updates the DB, though an open collaborator won't see the title change live without refreshing unless synced via a `Y.Map` or WebSocket broadcast).
