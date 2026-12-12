# UniversityOS — Architecture

## 1. Overview

```
┌──────────────────────────┐        HTTPS / JSON         ┌───────────────────────────────────────┐        ┌──────────────────────┐
│  React SPA (Vite, JSX)   │  ─────────────────────────▶ │  Express API (Node.js)                │ ─────▶ │ MongoDB replica set  │
│  Tailwind · Recharts     │  Bearer access token (mem)  │  routes → controllers → services      │        │ (rs0, single node    │
│  AuthContext · Axios     │  HttpOnly refresh cookie    │  middleware: helmet, cors, rate-limit,│        │  is enough locally)  │
│  Role layouts            │  X-CSRF-Token (refresh)     │  requestId, sanitize, zod, auth, RBAC │        │ transactions,        │
└──────────────────────────┘                             │  jobs: exam sweeper, slot reminders   │        │ unique/partial idx   │
                                                         └───────────────────────────────────────┘        └──────────────────────┘
```

In development, Vite proxies `/api` to the backend, so the browser treats it as the same origin. Cookies stay first-party and no CORS preflights are needed.

## 2. Backend layering

| Layer | Folder | Responsibility |
|---|---|---|
| Routes | `routes/index.js` | URL → middleware chain (auth, role, rate limit, validation) → controller. One file shows the whole API surface. |
| Controllers | `controllers/` | HTTP only: read the validated request, call a service, shape the response. No business rules. |
| Services | `services/` | **All business rules**: eligibility, seat allocation, waitlist promotion, payment, verification, clash detection, exam engine, grading, CGPA, lottery, assistant. |
| Models | `models/` | Mongoose schemas, validation, indexes, immutable fields, append-only audit hooks. |
| Middleware | `middleware/` | Request ID, input sanitisation, rate limiters, JWT authentication, role guard, CSRF, zod validation, central error handler. |
| Utils | `utils/` | Pure functions (grading/CGPA, interval overlap, clash detection, pagination, errors). Unit-tested without a database. |
| Jobs | `jobs/` | Interval jobs: auto-submit expired exam attempts; "slot approaching" notifications. |
| Scripts | `scripts/` | `seed.js` (dataset import), `loadTest.js` (50 concurrent requests), `verifyDataset.js` (offline checks), `seedDemoSections.js`. |

The academic assistant, the planner, the registration API and the lottery all call the same `evaluateEligibility()`. A rule is defined once and every channel enforces it the same way.

## 3. Key design decisions

### 3.1 Atomic seat allocation (no overbooking)
Every registration runs inside one MongoDB transaction:

1. Eligibility checks (window, slot, fee, defaulter, semester/program, prerequisites, credit limit, duplicate).
2. `Course.findOneAndUpdate({ _id, $expr: { $lt: ['$enrolledCount', '$totalSeats'] } }, { $inc: { enrolledCount: 1 } })`. The condition and the increment are a single atomic document operation, so two requests can never both take the last seat.
3. `User.updateOne({ _id, registeredCredits: { $lte: max - credits } }, { $inc: ... })`. The same pattern stops parallel requests from the same student exceeding 18 credits.
4. Insert `Registration`. A **unique partial index** on `{student, course}` where status ∈ {registered, waitlisted} rejects duplicates, even from two browser tabs.
5. If step 2 matched nothing, the student is told the course is full and can join the waitlist (`queuePosition` comes from an atomic counter).

If any step throws, the whole transaction aborts and the seat increment is rolled back. Write conflicts between concurrent transactions raise `TransientTransactionError`, which the driver's `withTransaction` retries automatically. The load test proves the result by reading the final database state.

### 3.2 Waitlist promotion
When a student drops, the following all happen in one transaction: the registration is marked dropped, the seat is released, the waitlist is scanned in `queuePosition` order, and the first **eligible** student is promoted. Students who became ineligible (unpaid, defaulter, credit limit) are skipped and keep their place. Queue positions are renumbered and a notification and audit record are written. Raising a course's capacity triggers the same promotion routine.

### 3.3 Payment idempotency
`findOneAndUpdate({ _id, student: me, status: 'generated' }, { status: 'paid', verificationCode: <CSPRNG>, ... })`. A double click, a refresh or a replay matches nothing the second time. The API then returns the existing receipt with `alreadyPaid: true`, so a second payment is never recorded. Ownership is part of the filter itself, not a separate check.

### 3.4 Challan verification
Pure decision function `decideVerification(challan, code)`. Status is checked **before** the code because the dataset's UNPAID/REJECTED cases have no code. The code comparison is constant-time. The public response contains no student identity.

### 3.5 Online exams
- `correctIndex` is `select: false` in the schema and also stripped by `toJSON`. Grading code loads it explicitly and the key never leaves the service.
- At start, the server stores `startedAt` and `deadline = min(start + duration, closesAt)`. The client countdown is computed from the server's deadline (adjusted for clock skew) and is for display only.
- Answers save one at a time with a conditional update that only matches while `status = in_progress` and `deadline + 5 s grace ≥ now`.
- Refresh calls `start` again, which returns the same attempt (unique `{exam, student}` index = one attempt).
- Submit is idempotent. A late submit is rejected (409) and the answers saved before the deadline are auto-submitted. A background sweeper auto-submits abandoned attempts.

### 3.6 Results & CGPA
Results are stored per student per course with `status: draft → submitted → published`. Students only ever query `status: 'published'`. GPA/CGPA are **computed on read** from published results (`Σ GP×CH / Σ CH`, rounded to 2 dp), so a mark correction can never leave a stale CGPA. Corrections re-grade, keep a `corrections[]` trail and write an audit record containing the before/after CGPA.

### 3.7 Fair registration
- **Staggered slots** (from the dataset): a student may register from their slot start until the window closes; enforced on the server.
- **Registration Clock**: the dataset's windows and slots fall in January 2027. An admin can pin a simulated "now" for window/slot checks only. It is visible to every user as a banner and is audit-logged. Exams, payments and tokens always use real time.
- **Lottery mode** (optional, per window): commit–reveal. The server publishes `SHA-256(seed)` before the draw and reveals the seed afterwards. The sorted entrant list is shuffled with a deterministic, bias-free PRNG derived from the seed. Anyone can recompute the result, a course can be drawn once only, and the admin cannot pick the seed.

### 3.8 Security
- Passwords: bcrypt (cost 10). Login uses the same generic error and timing for unknown users.
- Tokens: 15-minute HS256 access token (memory only), 7-day refresh token in an HttpOnly `SameSite=Strict` cookie scoped to `/api/auth`. The refresh token is stored hashed and rotated on every use; reusing an old token revokes the whole family.
- CSRF: double-submit token required on the cookie-authenticated endpoints (`/auth/refresh`, `/auth/logout`). All other endpoints use the Authorization header, which browsers do not attach automatically.
- RBAC: the role is loaded from the database on every request. Teacher actions check `course.instructors`, and student endpoints only ever use `req.user.id` (no student ID is ever taken from input).
- Input: `$`/`.` keys stripped recursively (NoSQL injection) and every body/query validated with zod. Body size is limited to 200 KB.
- Helmet headers, restricted CORS, rate limits (general, login, registration, payment, public verification), a central error handler that never leaks stack traces, and Pino logs with secret redaction.
- AuditLog is append-only (Mongoose hooks reject updates/deletes, and no write routes exist).

## 4. Scalability (registration day)

| Technique | Where |
|---|---|
| Database indexes (unique, compound, partial, TTL) | every model; see `database-design.md` |
| Pagination & filtering | all admin lists (`?page&limit`, max 100) |
| API rate limiting | `middleware/security.js` |
| Staggered registration slots | `RegistrationSlot` + server-side enforcement |
| Lightweight responses | `.lean()`, projections, `/courses/public` with `Cache-Control` |
| Safe caching | 5-second in-memory course listing cache, invalidated on every seat change; **never** used for seat decisions |
| Connection pooling | `maxPoolSize: 50` |
| Atomic operations & idempotency | seats, credits, payments, exam submission |
| Avoiding N+1 | aggregations for counts and analytics; batch `populate` |
| Loading states & retry | every page uses skeletons and an error state with Retry; Axios refreshes once on token expiry |

## 5. Frontend

- `context/AuthContext.jsx`: session restore on load (refresh cookie → access token → `/auth/me`), login, logout.
- `services/api.js`: Axios instance, in-memory token, one shared refresh promise, CSRF header, friendly error messages.
- `hooks/useApi.js`: GET with loading/error/retry/polling. `useAction` wraps mutations with pending state and toasts.
- `components/common/ui.jsx`: design system (buttons, cards, badges, tables, modal, confirm dialog, skeletons, empty/error states, pagination, tabs).
- `components/layout/AppLayout.jsx`: role-based sidebar (collapsible on desktop, drawer on mobile), notification bell with polling, demo-clock banner.
- Pages are lazy-loaded per route; charts are split into their own chunk.
- Route guards are a UX convenience only. The API enforces every rule.
