# Converge — Complete System Architecture, Tech Stack, Code Reference & Interview Prep Guide

> **Purpose:** This is your complete, code-verified master reference for **Converge**. It explains the end-to-end system architecture, every technology used and **why** it was chosen over alternatives, every core concept (CRDTs, WebSockets, OTP auth, ACLs, Tailwind v4 tokens, ProseMirror state, Next.js hydration), **verified code examples for every key function/hook**, and high-signal **interview Q&A + trade-offs**.

---

## Table of Contents

1. [System Architecture & Core Flows](#1-system-architecture--core-flows)
2. [Tech Stack: What We Used & Why We Used It](#2-tech-stack-what-we-used--why-we-used-it)
3. [Database Schema & Data Modeling (`backend/prisma/schema.prisma`)](#3-database-schema--data-modeling-backendprismaschemaprisma)
4. [Backend Function-by-Function Reference (`backend/src/`)](#4-backend-function-by-function-reference-backendsrc)
5. [Frontend Function, Hook & Component Reference (`app/`, `hooks/`, `lib/`, `components/`)](#5-frontend-function-hook--component-reference-app-hooks-lib-components)
6. [Core Engineering & Web Dev Concepts Cheat Sheet](#6-core-engineering--web-dev-concepts-cheat-sheet)
7. [Top Interview Questions, Trade-Offs & Honest Critique](#7-interview-questions-trade-offs--honest-critique)

---

## 1. System Architecture & Core Flows

**Converge** is a full-stack, real-time collaborative rich-text document workspace (similar to Google Docs / Notion). It pairs a **Next.js 16 (React 19)** frontend using **TipTap / ProseMirror** and **Yjs CRDTs** with a **Node.js / TypeScript** backend running **Express 5** (REST API), **Hocuspocus** (WebSocket CRDT relay), **Prisma ORM** (**PostgreSQL on Neon**), and optional **Redis Pub/Sub** (`ioredis`).

### 1.1 High-Level Architecture Diagram

```text
+-------------------------------------------------------------------------+
|                         Browser (Next.js 16 / React 19)                 |
|                                                                         |
|  [WorkspaceView] (/)                  [DocumentEditor] (/documents/id)  |
|   - AuthDialog (Login + 3-step OTP)    - 2-Gate Access & Waiting Room   |
|   - WorkspaceSidebar                   - TipTap + ProseMirror           |
|     (Docs, History, Requests,          - Yjs (Y.Doc) CRDT               |
|      Profile Settings, About Us)       - HocuspocusProvider (WS + Ping) |
+-------------------+-----------------------------------+-----------------+
                    | HTTP + JSON (Bearer JWT)          | Binary WebSocket
                    |                                   | (Yjs + Awareness + Ping/Pong)
                    v                                   v
+-------------------------------------------------------------------------+
|                      Backend Server (backend/src/)                      |
|                                                                         |
|  Dev Mode (index.ts):  Express on :4000     Hocuspocus WS on :4001      |
|  PaaS Mode (Railway):  Express mounted on Hocuspocus httpServer (:PORT) |
|                                                                         |
|  [Express 5 REST API]                  [Hocuspocus Server]              |
|   - Dynamic CORS allowlist              - onAuthenticate (JWT + ACL)    |
|   - Zod validate() middleware           - onLoadDocument (Yjs bytes)    |
|   - requireAuth() JWT middleware        - onStoreDocument (debounced)   |
|   - Routes -> Controllers -> Services   - onStateless (ping -> pong)    |
|   - TypedEventEmitter (EventBus)        - Optional Redis Extension      |
+-------------------+-----------------------------------+-----------------+
                    | Prisma ORM                        | ioredis Pub/Sub
                    v                                   v
          [PostgreSQL (Neon)]                  [Redis / Upstash (Optional)]
           - users                              - Multi-instance room sync
           - otp_verifications
           - documents (ydocData: Bytes)
           - collaboration_requests
```

### 1.2 Dual Boot Mode (`backend/src/index.ts`)
- **Local Development Mode (`HOCUSPOCUS_PORT` set and `!== PORT`)**: Express HTTP API runs on `PORT` (`4000`) and Hocuspocus WebSocket server runs on `HOCUSPOCUS_PORT` (`4001`). Both run concurrently via `npm run dev`.
- **Single-Port PaaS Mode (`HOCUSPOCUS_PORT` unset, e.g., Railway)**: PaaS providers expose one HTTP/WS port (`PORT`). `index.ts` creates Hocuspocus on `PORT`, clears its default request listener, and attaches Express via `hocuspocus.httpServer.on('request', app)` so REST API calls and WebSocket upgrades share one port.

```ts
// backend/src/index.ts
if (HOCUSPOCUS_PORT && HOCUSPOCUS_PORT !== PORT) {
  const hocuspocus = createHocuspocusServer(HOCUSPOCUS_PORT);
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`[Converge HTTP API] Server running on http://localhost:${PORT}`);
  });
  hocuspocus.listen().then(() => {
    console.log(`[Converge Hocuspocus WS] Running on ${hocuspocus.webSocketURL}`);
  });
} else {
  const hocuspocus = createHocuspocusServer(PORT);
  hocuspocus.httpServer.removeAllListeners('request');
  hocuspocus.httpServer.on('request', app);

  hocuspocus.listen().then(() => {
    console.log(`[Converge Unified Server] HTTP + WebSocket running on port ${PORT}`);
  });
}
```

### 1.3 Google-Style Account Creation Flow (Email or Phone + OTP + Password)

```text
[Step 1: Contact]  POST /api/auth/otp/request { identifier }
                     -> normalizeIdentifier() detects email vs phone
                     -> checks duplicate user (409) & 30s cooldown (429)
                     -> creates OtpVerification (HMAC-SHA256 hash, 10m TTL)
                     -> logs code (returns devOtp in non-production)
        |
        v
[Step 2: Verify]   POST /api/auth/otp/verify { identifier, otp }
                     -> timingSafeEqual(hmac(otp), codeHash), max 5 attempts
                     -> marks verifiedAt, signs 15m JWT verificationToken
        |
        v
[Step 3: Password] POST /api/auth/register { verificationToken, name, password }
                     -> verifies verificationToken inside prisma.$transaction
                     -> creates User (email or phone), bcrypt hashes password
                     -> marks OtpVerification consumedAt (single-use!)
                     -> returns 7d auth JWT + user
```

### 1.4 Two-Type Room Collaboration & Waiting Room Flow

- **Type 1 — Invite by User Details (Email or Phone)**:
  1. Owner enters email/phone in `ShareModal` -> `POST /api/documents/:id/collaborators` creates a `CollaborationRequest` (`type: 'INVITE'`, `status: 'PENDING'`).
  2. Target user sees it in **Sidebar -> Collab Requests** (`GET /api/documents/requests/all`) and clicks **Accept & Join** or **Decline** (`POST /api/documents/requests/:requestId/respond`).
  3. On accept, a Prisma transaction updates the request to `ACCEPTED` and connects the user to `document.collaborators`.
- **Type 2 — Group Link (`/documents/[documentId]`)**:
  1. **Unauthenticated visitor** sees the *Join Collaborative Room* gate -> signs in or creates an account via OTP right on the page.
  2. **Authenticated non-member** hits `GET /api/documents/:id/access-status` -> automatically sends `POST /api/documents/:id/join-request` (`type: 'JOIN_REQUEST'`, `status: 'PENDING'`) and enters the **Waiting Room** (polling every 3s).
  3. **Owner** sees the incoming request in **Sidebar -> Collab Requests**, in the live yellow room banner/Share badge (`GET /api/documents/:id/requests`), and inside `ShareModal`, and clicks **Accept** or **Reject**.
  4. Once accepted, the waiting user's screen automatically unlocks and mounts the live collaborative editor + Hocuspocus WebSocket connection.

---

## 2. Tech Stack: What We Used & Why We Used It

### Frontend (`package.json`)

| Technology | Version | Why We Used It (Interview Talking Points) |
|---|---|---|
| **Next.js (App Router)** | `16.3.4` | File-system routing (`/` and `/documents/[documentId]`), React Server Components for route params, automatic code-splitting, and optimized font loading (`next/font/google`). |
| **React** | `19.2.8` | Component model, hooks (`useState`, `useEffect`, `useMemo`, `useCallback`, `useRef`) for reactive state and lifecycle cleanup. |
| **TypeScript** | `^5` | Compile-time type safety across API responses, TipTap command augmentation, and component props. |
| **TipTap + ProseMirror** | `^3.31.3` | Headless, extensible rich-text engine over an immutable document AST (`Node`, `Mark`, `Transaction`). Unlike opinionated editors (Quill), TipTap lets us build custom toolbars, slash menus, bubble menus, tables, and Yjs bindings cleanly. |
| **Yjs** | `^13.6.33` | State-based **CRDT** (Conflict-free Replicated Data Type). Guarantees eventual consistency without central locks, supports local-first undo (`UndoManager`), and merges offline edits deterministically. |
| **@hocuspocus/provider** | `^4.10.0` | Handles WebSocket reconnection, binary Yjs sync protocol, ephemeral **Awareness** (cursors/presence), and stateless `ping`/`pong` messages for real RTT latency measurement. |
| **Tailwind CSS v4** | `^4` | Utility-first styling with CSS-native `@theme inline` design tokens (`--color-popover`, `--color-primary`, etc.) and `@media print` support. |
| **@base-ui/react + shadcn** | `^1.8.0` / `^4.21.0` | Accessible, keyboard-navigable headless primitives (`Dialog`, `Menu`, `Button`) styled with `cva` and `cn`. |
| **lucide-react & date-fns** | `^1.42.0` / `^4.4.0` | Tree-shakeable icons and lightweight relative/formatted timestamps (`formatDistanceToNow`, `format`, `isToday`, `isThisWeek`). |

### Backend (`backend/package.json`)

| Technology | Version | Why We Used It (Interview Talking Points) |
|---|---|---|
| **Express 5** | `^5.2.1` | Lightweight, explicit HTTP REST layer with clean middleware composition (`cors`, `express.json`, `validate`, `requireAuth`, `errorHandler`). |
| **@hocuspocus/server** | `^4.7.0` | Purpose-built WebSocket server for Yjs with lifecycle hooks (`onAuthenticate`, `onLoadDocument`, `onStoreDocument`, `onStateless`) and built-in write debouncing. |
| **@hocuspocus/extension-redis + ioredis** | `^4.7.0` / `^6.0.0` | Enables horizontal scaling across multiple backend instances via Redis Pub/Sub without requiring sticky WebSocket sessions. |
| **PostgreSQL (Neon) + Prisma ORM** | `^6.19.3` | Relational integrity for `User`, `Document`, `OtpVerification`, and `CollaborationRequest`, plus `Bytes` (`BYTEA`) storage for compacted Yjs binary snapshots (`ydocData`). |
| **Zod** | `^4.6.2` | Single source of truth for runtime request validation (`body`, `params`, `query`) and static TypeScript types (`z.infer`). |
| **jsonwebtoken + bcryptjs + crypto** | `^9.0.3` / `^3.0.3` | Stateless 7-day auth JWTs, 15-minute OTP signup verification JWTs, 10-round salted bcrypt password hashes, and timing-safe HMAC-SHA256 OTP verification. |

---

## 3. Database Schema & Data Modeling (`backend/prisma/schema.prisma`)

1. **`User` (`users`)**:
   - `id` (UUID PK), `email` (`String? @unique`), `phone` (`String? @unique`) — both nullable & unique so users can sign up with either email or phone.
   - `password` (bcrypt hash), `name`, `avatarUrl`, `avatarColor` (hex string persisted from Profile Settings).
   - Relations: `ownedDocuments`, `workedDocuments` (implicit M:N), `collaborationRequests`, `sentCollaborationRequests`.
2. **`OtpVerification` (`otp_verifications`)**:
   - Stores `identifier`, `channel` (`'email' | 'phone'`), `codeHash` (HMAC-SHA256), `attempts` (max 5), `expiresAt` (10 min), `verifiedAt`, `consumedAt` (single-use enforcement).
   - Indexed on `[identifier, createdAt]`.
3. **`Document` (`documents`)**:
   - `id` (UUID PK, also used as Hocuspocus room `documentName`), `title`, `ydocData` (`Bytes?` binary CRDT state), `ownerId` (`onDelete: Cascade`), `collaborators`, `collaborationRequests`.
4. **`CollaborationRequest` (`collaboration_requests`)**:
   - `documentId`, `type` (`'INVITE' | 'JOIN_REQUEST'`), `status` (`'PENDING' | 'ACCEPTED' | 'REJECTED'`), `userId`, `requestedById`.
   - Indexed on `[userId, status]` and `[documentId, userId, status]` (allows clean re-requests if previously rejected).

```ts
// backend/src/lib/prisma.ts — Singleton prevents pool exhaustion during dev hot-reload
const globalForPrisma = global as unknown as { prisma: PrismaClient };
export const prisma =
  globalForPrisma.prisma ||
  new PrismaClient({
    log: process.env.NODE_ENV === 'development' ? ['error', 'warn'] : ['error'],
  });
if (process.env.NODE_ENV !== 'production') globalForPrisma.prisma = prisma;
```

---

## 4. Backend Function-by-Function Reference (`backend/src/`)

### 4.1 Express App & CORS (`backend/src/app.ts`)
`createApp()` wires up: `registerEventHandlers()` -> dynamic `cors()` allowlist from `FRONTEND_ORIGIN` -> `express.json()` -> `GET /health` -> `/api/auth` & `/api/documents` -> centralized `errorHandler`.

### 4.2 Identifier Normalization (`backend/src/lib/identifier.ts`)
- `normalizeIdentifier(raw: string)`: Detects email vs phone. Emails are trimmed, lowercased, and validated against `/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/`. Phones strip `[\s\-().]`, require 7–15 digits (`+` optional), and reject all-zeros.

```ts
export function normalizeIdentifier(raw: string): NormalizedIdentifier {
  const trimmed = raw.trim();
  if (trimmed.includes('@')) {
    const email = trimmed.toLowerCase();
    if (!EMAIL_REGEX.test(email)) throw new AppError('Please enter a valid email address', 400, 'INVALID_IDENTIFIER');
    return { channel: 'email', value: email };
  }
  const compactPhone = trimmed.replace(/[\s\-().]/g, '');
  const digitsOnly = compactPhone.startsWith('+') ? compactPhone.slice(1) : compactPhone;
  if (!PHONE_REGEX.test(compactPhone) || /^0+$/.test(digitsOnly)) {
    throw new AppError('Please enter a valid email address or phone number', 400, 'INVALID_IDENTIFIER');
  }
  return { channel: 'phone', value: compactPhone };
}
```

### 4.3 Auth Crypto, OTP Hashing & JWT Middleware (`backend/src/lib/auth.ts`, `backend/src/middleware/auth.ts`)
- `hashPassword` / `comparePassword`: `bcryptjs` (`SALT_ROUNDS = 10`).
- `signToken` / `verifyToken`: 7-day auth JWT (`{ userId, email, phone }`).
- `hashOtpCode(otpId, code)` & `verifyOtpCodeHash(otpId, code, expectedHash)`: Uses `crypto.createHmac('sha256', JWT_SECRET)` scoped to `otpId:code` and compares buffers with `crypto.timingSafeEqual` to prevent timing side-channel attacks.
- `signVerificationToken` / `verifyVerificationToken`: 15-minute JWT (`purpose: 'signup_verification'`) tying Step 2 OTP verification to Step 3 account creation.
- `requireAuth(req, res, next)`: Extracts `Bearer <token>`, verifies JWT, attaches `req.user`, or returns `401 UNAUTHORIZED`.

```ts
// backend/src/lib/auth.ts
export function verifyOtpCodeHash(otpId: string, code: string, expectedHash: string): boolean {
  const actualBuf = Buffer.from(hashOtpCode(otpId, code), 'hex');
  const expectedBuf = Buffer.from(expectedHash, 'hex');
  if (actualBuf.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(actualBuf, expectedBuf);
}
```

### 4.4 Validation & Centralized Error Handling (`middleware/validate.ts`, `middleware/error.ts`, `lib/errors.ts`)
- `validate({ body, params, query })`: Runs Zod `parseAsync`, writes sanitized output back to `req`, and formats `ZodError` into HTTP `400 VALIDATION_ERROR` with `error.flatten().fieldErrors`.
- `AppError`: Custom operational error class (`statusCode`, `code`, `details`) using `Object.setPrototypeOf(this, new.target.prototype)`.
- `errorHandler`: Serializes `AppError` cleanly, catches malformed JSON `SyntaxError` (`400 INVALID_JSON`), and hides stack traces behind `500 INTERNAL_SERVER_ERROR` for unexpected errors.

### 4.5 Typed In-Process Event Bus (`events/event-bus.ts`, `events/handlers/index.ts`)
- `TypedEventEmitter`: Generic wrapper over Node `EventEmitter` enforcing compile-time payload types for `'user.registered'`, `'document.created'`, and `'document.deleted'`.
- `registerEventHandlers()`: Connects `ownerId` as a collaborator automatically when `'document.created'` fires and logs lifecycle events.

### 4.6 Auth Service & Endpoints (`services/auth.service.ts`, `controllers/auth.controller.ts`, `routes/auth.routes.ts`)

| Endpoint | Service Method | Function & Security Behavior |
|---|---|---|
| `POST /api/auth/otp/request` | `authService.requestOtp` | Checks user does not already exist (`409`), enforces 30s cooldown (`429 OTP_COOLDOWN`), generates `crypto.randomInt(100000, 1000000)` 6-digit OTP, stores HMAC hash (`10m` TTL), logs WebOTP-formatted SMS or email code (returns `devOtp` only when `NODE_ENV !== 'production'`). |
| `POST /api/auth/otp/verify` | `authService.verifyOtp` | Checks active OTP exists, not expired, `< 5` attempts; increments `attempts` on mismatch; sets `verifiedAt` and signs 15m `verificationToken` on match. |
| `POST /api/auth/register` | `authService.register` | Verifies `verificationToken` (`INVALID_VERIFICATION_TOKEN` if expired/invalid), runs `prisma.$transaction` verifying `verifiedAt && !consumedAt`, creates `User`, marks `consumedAt`, returns `201` + JWT + emits `user.registered`. |
| `POST /api/auth/login` | `authService.login` | Accepts `identifier` (or legacy `email`), normalizes email/phone, compares bcrypt hash, returns uniform `401 INVALID_CREDENTIALS` to prevent account enumeration. |
| `GET /api/auth/me` | `authService.getMe` | Protected by `requireAuth`; returns safe user projection (no `password`). |
| `PATCH /api/auth/profile` | `authService.updateProfile` | Updates `name` and/or hex `avatarColor`. |
| `PATCH /api/auth/password` | `authService.changePassword` | Verifies `currentPassword` before hashing and storing `newPassword`. |

### 4.7 Document & Collaboration Request Service (`services/document.service.ts`, `controllers/document.controller.ts`, `routes/document.routes.ts`)

| Endpoint | Service Method | Access Control & Behavior |
|---|---|---|
| `GET /api/documents` | `getUserDocuments` | Returns docs where user is `ownerId` OR in `collaborators`, sorted by `updatedAt: 'desc'`. |
| `POST /api/documents` | `createDocument` | Creates doc owned by `userId` and emits `'document.created'`. |
| `GET /api/documents/:id` | `getDocumentById` | Enforces `isOwner || isCollaborator` (`403 FORBIDDEN` otherwise). |
| `GET /api/documents/:id/access-status` | `getAccessStatus` | Used by group-link visitors: returns `{ hasAccess: true, role, document, pendingRequests }` for members, or `{ hasAccess: false, requestStatus: 'NONE' | 'INVITED' | 'PENDING_APPROVAL' | 'REJECTED', owner }`. |
| `POST /api/documents/:id/join-request` | `requestJoinByLink` | Creates a `PENDING` `JOIN_REQUEST` for the owner (or returns existing pending invite/join request). |
| `POST /api/documents/:id/collaborators` | `inviteCollaborator` | **Owner-only.** Normalizes email/phone (`identifier`). If user already sent a `JOIN_REQUEST`, approves immediately; otherwise creates `PENDING` `INVITE`. |
| `GET /api/documents/requests/all` | `getUserCollaborationRequests` | Registered **before** `/:id` routes. Returns `{ incomingInvites, ownerJoinRequests, sentRequests }`. |
| `GET /api/documents/:id/requests` | `getDocumentRequests` | **Owner-only.** Returns pending `joinRequests` and `pendingInvites` for `ShareModal`. |
| `POST /api/documents/requests/:requestId/respond` | `respondToCollaborationRequest` | Only recipient (or owner cancelling) responds to `INVITE`; only document owner responds to `JOIN_REQUEST`. On `'accept'`, connects `userId` to `document.collaborators` atomically in `prisma.$transaction`. |
| `PATCH /api/documents/:id` | `updateDocument` | **Owner-only** rename. |
| `DELETE /api/documents/:id` | `deleteDocument` | **Owner-only** delete + emits `'document.deleted'`. |
| `DELETE /api/documents/:id/collaborators/:userId` | `removeCollaborator` | **Owner-only**; blocks removing owner (`400`). |

### 4.8 Hocuspocus Real-Time Server (`backend/src/hocuspocus.ts`)
- `buildExtensions()`: Enables `@hocuspocus/extension-redis` with `ioredis` when `REDIS_URL` is configured.
- `debounce: 2000`, `maxDebounce: 10000`: Batches rapid keystrokes before persisting binary CRDT state to PostgreSQL.
- `onAuthenticate`: Verifies JWT + Prisma ACL (`isOwner || isCollaborator`) before allowing WebSocket sync.
- `onLoadDocument`: Loads `ydocData` via `Y.applyUpdate(document, new Uint8Array(ydocData))`.
- `onStoreDocument`: Saves `Buffer.from(Y.encodeStateAsUpdate(document))`.
- `onStateless({ payload, connection })`: Replies to `'ping:<id>'` with `'pong:<id>'` for genuine round-trip latency measurement.

```ts
// backend/src/hocuspocus.ts
async onStateless({ payload, connection }) {
  if (typeof payload === 'string' && payload.startsWith('ping:')) {
    connection.sendStateless(`pong:${payload.slice(5)}`);
  }
}
```

---

## 5. Frontend Function, Hook & Component Reference (`app/`, `hooks/`, `lib/`, `components/`)

### 5.1 API Client & Reactive Storage (`lib/api.ts`, `lib/auth-storage.ts`, `lib/types.ts`)
- `apiFetch<T>(endpoint, options)`: Injects `Authorization: Bearer <token>`, surfaces `NETWORK_ERROR` (`statusCode: 0`), unwraps Zod `fieldErrors`, clears local auth on HTTP `401`, and handles `204`.
- `getAuthToken`, `getAuthUser`, `setAuth`, `clearAuth`, `onAuthChange`: SSR-safe `localStorage` helpers broadcasting both a same-tab `CustomEvent('converge:auth-change')` and listening to cross-tab `'storage'` events.

### 5.2 Global Hooks (`hooks/`)
- `useAuth` (`hooks/use-auth.ts`): Manages `user`, `token`, `isAuthenticated`, validates session against `GET /api/auth/me`, and exposes `login`, `requestSignupOtp`, `verifySignupOtp`, `register`, `updateProfile`, `changePassword`, `logout`, `refreshUser`.
- `useDocuments` (`hooks/use-documents.ts`): Loads accessible docs when authenticated, filters by `searchQuery` via `useMemo`, and provides `createDocument`, `updateDocumentTitle`, `deleteDocument`.
- `useCollaborationRequests` (`hooks/use-collaboration-requests.ts`): Polls `GET /api/documents/requests/all` every 10s when authenticated, computes `pendingCount = incomingInvites.length + ownerJoinRequests.length`, and exposes `respondToRequest(requestId, action)`.

### 5.3 Real-Time Collaboration & Editor Hooks (`app/documents/[documentId]/hooks/`)
- `useCollaboration(documentId, currentUser, enabled)`:
  - Creates one `Y.Doc` per `documentId` via `useMemo`, destroys on unmount.
  - Connects `HocuspocusProvider` when `enabled === true` (after Waiting Room / ACL passes).
  - Measures real WebSocket latency (`latencyMs: number | null`): sends `ping:<pingId>` every 4 seconds (and immediately on connect), records `performance.now()` in `pendingPingsRef`, and computes `Math.max(1, Math.round(performance.now() - sentAt))` on `'pong:<pingId>'`.
  - Maps `onAwarenessChange` states (excluding `ydoc.clientID`) into `remotePeers`.
  - `getColorForUser(seed)` & `getAvatarText(name, contact)`: Deterministic hash color & 2-letter initials.

```ts
// app/documents/[documentId]/hooks/use-collaboration.ts
onStateless: ({ payload }) => {
  if (typeof payload === 'string' && payload.startsWith('pong:')) {
    const pingId = payload.slice(5);
    const sentAt = pendingPings.get(pingId);
    if (sentAt !== undefined) {
      pendingPings.delete(pingId);
      const rtt = Math.max(1, Math.round(performance.now() - sentAt));
      setLatencyMs(rtt);
    }
  }
}
```

- `useEditorEvents(editor)`: Subscribes to TipTap `'transaction'`, `'selectionUpdate'`, and `'update'` events, bumping `tick` to recompute `canUndo`, `canRedo`, `activeState`, `currentFont`, `currentFontSize`.
- `useDocumentStorage`: Legacy localStorage draft saver (600ms debounce).

### 5.4 Workspace UI (`components/workspace/`)
- `AuthDialog` (`auth-dialog.tsx`):
  - **Sign in** (default view): Email or phone + password (`autocomplete="username"` / `"current-password"`, Show/Hide toggle with `aria-pressed`), and `"Don't have an account? Create account"` at the bottom.
  - **Create account** (3-step wizard): Step 1 Contact (`requestOtp`) -> Step 2 OTP (single numeric `autocomplete="one-time-code"` input + **WebOTP** `navigator.credentials.get` with `AbortController` + 30s resend timer + dev-mode fill helper) -> Step 3 Name & Password (`autocomplete="new-password"`).
  - Uses CSS `:user-invalid` / `:user-valid` after-interaction validation so errors never flash prematurely while typing.
- `WorkspaceView` (`workspace-view.tsx`): Main dashboard with top navbar, notification bell badge, search bar, 5 template quick-start cards, polished document cards with Owner/Shared/collaborator badges and opaque 3-dots dropdown menu (`Open Document`, `Copy Room Link`, `Rename`, `Delete`).
- `WorkspaceSidebar` (`workspace-sidebar.tsx`) & `workspace-panels.tsx`:
  - Navigation for **Documents**, **Old Docs History** (`DocsHistoryPanel` grouped by Today / Earlier this week / Older), **Collab Requests** (`CollabRequestsPanel` for incoming invites, owner group-link join approvals, and sent request status), **Profile Settings** (`ProfileSettingsPanel` for display name, avatar/cursor color, and password change), and **About Us** (`AboutUsPanel`), plus quick Recent History links.

### 5.5 Document Room & Rich-Text Editor (`app/documents/[documentId]/`)
- `page.tsx`: Async Server Component awaiting Next.js 16 `params` and `searchParams` and rendering `<TextEditor />`.
- `editor.tsx`:
  - **Gate 1**: Unauthenticated group-link visitors see *Join Collaborative Room* and can sign in or create an account in-place.
  - **Gate 2**: Checks `GET /api/documents/:id/access-status`; auto-submits `POST /api/documents/:id/join-request` when `requestStatus === 'NONE'`, displays *Accept & Enter Room* if `INVITED`, *Request Declined* if `REJECTED`, or polls every 3s in the **Waiting for Owner Approval** screen until `hasAccess === true`.
  - **Editor Room**: Initializes TipTap `useEditor` with `immediatelyRender: false`, `StarterKit({ undoRedo: false })`, `Collaboration`, `CollaborationCaret`, custom `FontSize` (`app/extentions/font-size.tsx`), tables, task lists, highlights, and template seeding guard (`ydoc.getXmlFragment('default').length === 0`).
  - Shows a live amber banner when teammates are waiting on the group link (`pendingJoinCount > 0`).
- `DocumentHeader` & `PresenceBar`: Inline click-to-edit title, `Synced`/`Saving...` badge, Canvas/Page/Wide layout switcher, live `PresenceBar` displaying real WebSocket RTT (`${latencyMs}ms`) + collaborator avatars, and `Share` button with pending request count badge.
- `EditorToolbar`, `ColorPickerPopover`, `TableGridPopover`, `SlashMenu`, `EditorBubbleMenu`, `TableFloatingBar`:
  - Toolbar buttons use `onMouseDown={(e) => e.preventDefault()}` so clicking formatting buttons preserves editor focus/selection.
  - `ColorPickerPopover` saves and restores `savedSelectionRef` across popup clicks.
  - `SlashMenu` positions using `view.coordsAtPos(from)` and removes `/query` with `deleteRange` before executing the block command.
- `EditorSidebar`: Outline (AST traversal via `editor.state.doc.descendants`), Document Stats (words, chars, paragraphs, 200 WPM reading time), Quick Templates, and Workspace & History link.
- `ExportModal` & `tiptapJsonToMarkdown`: Client-side PDF (`window.print()` + `@media print`), recursive TipTap JSON -> Markdown serializer (with GFM tables & task lists), HTML, Plain Text, and Clipboard export using `Blob` + `URL.createObjectURL` + `URL.revokeObjectURL`.
- `ShareModal`: Type 1 email/phone invite form, live **Waiting to Join via Group Link** approval queue, pending direct invites list, active collaborators list, and Type 2 **Group Room Link** copy card.

### 5.6 Global CSS & Tailwind v4 Design Tokens (`app/globals.css`)
- Defines `@theme inline` mapping `--color-background`, `--color-card`, `--color-popover`, `--color-primary`, `--color-accent`, `--color-muted`, `--color-destructive`, `--color-border`, etc., so shadcn/`@base-ui` overlays (`DropdownMenuContent`, `DialogContent`, `PopoverContent`) render with crisp opaque surfaces.
- Styles `.auth-input:user-invalid` / `:user-valid` after-interaction validation, `.tiptap` tables (`border-collapse: collapse !important; table-layout: fixed !important;`), task lists, `.collaboration-carets__caret`, and `@media print`.

---

## 6. Core Engineering & Web Dev Concepts Cheat Sheet

1. **CRDTs vs. Operational Transformation (OT)**: Yjs assigns unique `(clientID, clock)` IDs to operations so concurrent edits commute and converge deterministically without central locks or OT transform matrices.
2. **Ephemeral Awareness vs. Persistent Yjs State**: Document content is stored as binary `Bytes` (`Y.encodeStateAsUpdate`) in PostgreSQL; cursor coordinates, active names, and avatar colors travel over ephemeral Yjs **Awareness** (never persisted to SQL).
3. **REST vs. WebSockets**: Express handles stateless auth, OTP, CRUD, and collaboration request approvals; Hocuspocus WebSockets handle low-latency binary CRDT deltas, awareness, and `ping`/`pong` RTT telemetry.
4. **Defense-in-Depth Auth**: Bcrypt password hashing, HMAC-SHA256 OTPs with `timingSafeEqual`, max attempt & cooldown limits, single-use DB transaction consumption (`consumedAt`), uniform `401` login errors, and JWT + ACL verification on **both** REST endpoints and WebSocket `onAuthenticate`.
5. **Next.js App Router & Hydration Safety**: Async Server Component `page.tsx` awaits `params`/`searchParams`, `mounted` guard prevents SSR/localStorage mismatches, `immediatelyRender: false` prevents TipTap SSR mismatch, and `suppressHydrationWarning` handles relative timestamps.
6. **ProseMirror Selection & React Bridging**: `onMouseDown={(e) => e.preventDefault()}` keeps selection alive on toolbar clicks; `useEditorEvents` bridges imperative ProseMirror transactions into React via a `tick` counter.

---

## 7. Top Interview Questions, Trade-Offs & Honest Critique

- **Q1: Why Yjs + Hocuspocus instead of broadcasting TipTap JSON over Socket.IO?**
  - *Answer:* Broadcasting full JSON causes last-write-wins overwrites during simultaneous edits. Yjs merges concurrent character/node operations mathematically without conflicts and reconciles offline edits on reconnect.
- **Q2: Why did you disable `undoRedo` in `StarterKit`?**
  - *Answer:* Built-in ProseMirror history reverses *all* transactions including teammates' edits. Setting `undoRedo: false` lets `@tiptap/extension-collaboration` use Yjs's `UndoManager`, which undoes only the *local* user's changes.
- **Q3: How do you avoid hammering PostgreSQL on every keystroke?**
  - *Answer:* Hocuspocus holds active rooms in memory and debounces `onStoreDocument` (`debounce: 2000`, `maxDebounce: 10000`, plus disconnect), writing one compacted binary `Uint8Array` snapshot per settled window.
- **Q4: How do you measure real room latency instead of hardcoding it?**
  - *Answer:* The client sends `ping:<id>` via `HocuspocusProvider.sendStateless` every 4 seconds, the server echoes `pong:<id>` in `onStateless`, and the client measures `performance.now()` round-trip elapsed time.
- **Q5: How does your OTP verification prevent someone from bypassing Step 2 and calling `/register` directly?**
  - *Answer:* `/api/auth/register` does not accept raw email/phone—it requires a signed 15-minute `verificationToken` issued only by `/api/auth/otp/verify`, and atomically checks `verifiedAt && !consumedAt` and sets `consumedAt` inside `prisma.$transaction`, making the token single-use.
- **Q6: What are the trade-offs / future improvements you would highlight to a senior interviewer?**
  1. **Waiting Room & Inbox Polling vs. Push Events**: Currently the Waiting Room polls `/access-status` every 3s and `useCollaborationRequests` polls every 10s; upgrading to a lightweight SSE or WebSocket notification channel would make approval instant without polling.
  2. **OTP Delivery Gateway**: In non-production, `devOtp` is returned for testing and logged to console; in production, `AuthService.requestOtp` should invoke a real provider (Resend/SES for email, Twilio for SMS).
  3. **JWT in `localStorage` vs. `HttpOnly` Cookies**: Stored in `localStorage` so cross-origin `apiFetch` and `HocuspocusProvider` can attach it easily; moving to `HttpOnly` cookies + short-lived WebSocket auth tickets would harden against XSS.
  4. **`SlashMenu` `editor.setOptions` Overlap**: Moving `SlashMenu` from `editor.setOptions({ editorProps: { handleKeyDown } })` to a dedicated TipTap/ProseMirror plugin (`@tiptap/suggestion`) avoids overwriting `editorProps`.
  5. **Title Sync in Postgres vs. CRDT**: Document `title` is updated via `PATCH /api/documents/:id`; storing or mirroring title in a `Y.Map` would propagate live renames to open collaborators without refresh.
