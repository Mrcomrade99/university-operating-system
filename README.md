# UniversityOS: Smart Registration & Fee Portal

**CITE 2026 Web Development Competition, COMSATS University Islamabad, Abbottabad Campus**
Challenge: *University Chaos — Build a Smart Registration & Fee Portal*

UniversityOS replaces paper-based registration, fee submission, date-sheet and result processes for a university of about 8,000 students. Registration is fair and cannot overbook. Fee challans can be verified, exams are delivered securely, and CGPA calculations are checked against the supplied dataset.

---

## 1. Project overview

| Problem (from the brief) | How UniversityOS solves it |
|---|---|
| Server crashes during registration | Staggered slots, rate limiting, pagination, lean queries, a short-lived listing cache, connection pooling |
| Long fee queues, fake challans | Simulated online payment, server-generated unpredictable verification codes, QR code linking to a public verification page |
| Unauthorized course registration | Server-side eligibility: window, slot, fee, defaulter flag, semester/program, prerequisites, 18-credit limit |
| Unfair seat allocation by internet speed | Roll-number-based staggered slots from the dataset, plus an optional transparent commit–reveal **lottery** |
| Course overbooking | Atomic conditional seat increment inside a MongoDB transaction, plus a unique partial index |
| Exam timetable conflicts | Interval-based room and student clash detection; publishing is blocked until clashes are resolved |
| Delayed results | Teacher marks → submit → admin approval → publish; CGPA recomputed automatically |
| Poor communication | Role-specific in-app notifications (registration, waitlist, fees, exams, results, scholarships) |

## 2. Features

**Student:** live dashboard (CGPA, GPA, fee, slot, credits, exams, notifications) · challan, simulated payment, PDF receipt, QR code · course registration with live seats and waitlist · My Courses with drop · Smart Course Planner (timetable preview, clash detection, alternative sections) · date sheet (printable, conflicts, revisions) · online MCQ exams with a server-controlled timer · results and semester history · academic analytics and target-CGPA calculator · academic assistant · scholarships.

**Admin:** overview with charts · student and teacher directories with full profiles and audited defaulter/activation workflows · course management (seat changes protected against reductions below enrollment, rosters, CSV export, instructor assignment) · registrations and seat utilisation · fee management (search, filter, reject, CSV) · challan verification · registration windows, slots, credit limits, lottery mode and the demo **registration clock** · exam management · date sheet with clash detection and publishing · results approval, mark correction, CSV · analytics · scholarships · audit log · security center · settings.

**Teacher:** dashboard · assigned courses · rosters · MCQ exam builder (at least 10 questions) · paper exam scheduling · marks entry → submit for approval · performance reports. All of these are limited to assigned courses.

**Public:** login (roll number or email) · challan verification (QR deep links).

## 3. Technology stack

| Layer | Technology |
|---|---|
| Frontend | React 18 + Vite (JavaScript/JSX), React Router, Axios, Context API, Tailwind CSS, Lucide React, Recharts, React Hook Form + Zod, Sonner (toasts), Headless UI (accessible dialogs) |
| Backend | Node.js 20+, Express 4, MongoDB + Mongoose 8, JWT, bcryptjs, Helmet, express-rate-limit, Zod, Pino |
| Documents | pdfkit (receipts), qrcode, csv-stringify, swagger-ui-express (API docs) |
| Testing | Vitest, Supertest, React Testing Library, mongodb-memory-server (replica set), custom load-test script |

No paid services and no real payment gateway are used.

## 4. Architecture

```
frontend (React SPA) ──/api──▶ backend (Express): routes → controllers → services → models ──▶ MongoDB replica set
```
Business rules live only in `backend/services/`. Controllers handle HTTP only, and middleware handles authentication, roles, validation, rate limits and errors. Full details are in **[docs/architecture.md](docs/architecture.md)**.

```
UniversityOS/
├── backend/   config · models · controllers · routes · middleware · services · validators · utils · jobs · scripts · tests
├── frontend/  src/{components, pages/{auth,student,admin,teacher,public}, context, hooks, services, routes, utils, constants}
├── dataset/   the supplied UniversityChaos dataset (source of truth, unmodified)
├── docs/      architecture.md · database-design.md · api-documentation.md · implementation-plan.md
└── screenshots/
```

## 5. Database design

16 collections, including all mandatory models (User, Course, Registration, Challan, Result, RegistrationWindow, Exam, ExamAttempt) plus RegistrationSlot, Notification, AuditLog, ScholarshipApplication, CourseSection, Setting, RefreshToken, LotteryRun/Preference and CatalogCourse. See **[docs/database-design.md](docs/database-design.md)** for fields, indexes, invariants and which operations are transactional.

## 6. Prerequisites

- **Node.js 20 or newer** (22 LTS recommended): https://nodejs.org
- **MongoDB 7 or 8 Community Server**, running as a **replica set** (see section 9)
- Windows 10/11, macOS or Linux. No build tools needed (bcryptjs is pure JavaScript).

## 7. Installation

```bash
# from the project root
npm run install:all          # installs root, backend and frontend dependencies
```
Or install each part on its own: `npm install`, `cd backend && npm install`, `cd frontend && npm install`.

## 8. Environment configuration

```bash
cp backend/.env.example backend/.env          # Windows: copy backend\.env.example backend\.env
```
Edit `backend/.env`:

| Variable | Purpose |
|---|---|
| `MONGODB_URI` | `mongodb://127.0.0.1:27017/universityos?replicaSet=rs0` |
| `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET` | **Required**, 32+ random characters each. Generate with `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"` |
| `CLIENT_ORIGIN`, `PUBLIC_APP_URL` | `http://localhost:5173` (CORS and QR code links) |
| `COOKIE_SECURE` | `true` when served over HTTPS |
| `CURRENT_TERM` | `Spring 2027` (matches the dataset) |
| `DATASET_DIR` | optional; defaults to `../dataset/data` |

The server validates its configuration at startup and refuses to run with missing or weak secrets.

## 9. MongoDB setup (replica set)

Seat allocation, payments and waitlist promotion use **multi-document transactions**, which MongoDB only supports on a replica set. A single-node replica set is enough.

**Windows (MongoDB installed as a service with the MSI):**
1. Open `C:\Program Files\MongoDB\Server\<version>\bin\mongod.cfg` as Administrator and add:
   ```yaml
   replication:
     replSetName: rs0
   ```
2. Restart the service from an Administrator terminal: `net stop MongoDB` then `net start MongoDB`.
3. Initialise it once:
   ```bash
   mongosh --eval "rs.initiate({_id:'rs0',members:[{_id:0,host:'127.0.0.1:27017'}]})"
   ```

**Docker (any OS):**
```bash
docker run -d --name uos-mongo -p 27017:27017 mongo:7 --replSet rs0 --bind_ip_all
docker exec uos-mongo mongosh --eval "rs.initiate({_id:'rs0',members:[{_id:0,host:'127.0.0.1:27017'}]})"
```

Check: `mongosh --eval "rs.status().ok"` prints `1`. If the backend detects a standalone server it stops with an explanation (see *Known limitations*).

## 10. Seeding the supplied dataset

```bash
npm run seed            # idempotent; safe to run repeatedly
npm run seed:reset      # drop UniversityOS collections in this DB, then seed fresh
npm run verify:dataset  # offline check: CGPA 200/200, challan cases 22/22, clashes (no DB needed)
```
The seed reads `dataset/data/*.json`, resolves relationships by roll number and course code, bcrypt-hashes every password and prints a validation report:

```
PASS  users          expected   202  actual   202
PASS  challans       expected   200  actual   200
PASS  courses        expected    24  actual    24
PASS  registrations  expected    77  actual    77
...
INFO  scenarios      {"CSC363":"2/3","CSC366":"1/5","CSC485":"0/4"}
```
The online exam windows are set relative to seed time, as the dataset README specifies. **Re-seed (`npm run seed:reset`) shortly before a live demo** so the CSC361 quiz is open.

Optional planner demo data (the dataset has no class timetable): `npm --prefix backend run seed:demo-sections`. This adds clearly labelled demo sections.

## 11–13. Demo credentials (from the dataset README)

Log in with the roll number **or** the email.

| Role | Roll number | Password | Scenario |
|---|---|---|---|
| Admin | `ADMIN-001` | `Admin@123` | Full access |
| Teacher | `TCH-001` | `Teacher@123` | Assigned CSC241, CSC361–CSC367 (seed assumption; the dataset has no mapping) |
| Student | `FA24-BCS-001` Ayesha Malik | `Student@123` | Sem 6, paid; in CSC361/362; happy path |
| Student | `FA24-BCS-002` Hamza Qureshi | `Student@123` | Races Ayesha for the last CSC363 seat |
| Student | `FA24-BCS-003` Sana Iqbal | `Student@123` | **Unpaid**: registration and exams blocked |
| Student | `FA24-BSE-001` Usman Tariq | `Student@123` | Already in CSC363 (duplicate test) |
| Student | `FA24-BAI-001` Zara Khan | `Student@123` | Already in CSC363 |
| Student | `FA24-BAI-002` Bilal Ahmed | `Student@123` | 17 credits; CSC363 fails the 18-credit limit |
| Student | `FA25-BCS-001` Maryam Aslam | `Student@123` | Sem 4 window **closed** |
| Student | `FA25-BCS-002` Noor Fatima | `Student@123` | Unpaid **and** defaulter |
| Student | `FA23-BCS-001` Daniyal Raza | `Student@123` | CGPA 3.68 |
| Student | `FA26-BCS-001` Iqra Shah | `Student@123` | Sem 2, only semester-1 history |

### Important: the registration clock
The dataset's registration windows (5–12 Jan 2027) and slots (5–8 Jan 2027) are in the future. The stored values are **not modified**. Instead, to demonstrate registration, sign in as admin → **Registration Windows** → **"Demo: 6 Jan 09:20"**. Window and slot rules are then evaluated at that moment, which is the semester-6 window with the 09:00 and 09:15 slots active. Every user sees a yellow banner while the clock is active, and every change is audit-logged. Click **Use real time** to switch it off. Exams and payments always use real time.

## 14. Backend startup

```bash
cd backend
npm run dev        # nodemon, http://localhost:5000  (API docs: http://localhost:5000/api/docs)
# or: npm start
```

## 15. Frontend startup

```bash
cd frontend
npm run dev        # http://localhost:5173 (proxies /api to :5000)
```
Or start both from the root: **`npm run dev`**. Production build: `npm run build` → `frontend/dist`.

## 16. API documentation

- Interactive Swagger UI: **http://localhost:5000/api/docs**
- Reference: **[docs/api-documentation.md](docs/api-documentation.md)**, which covers all 96 endpoints with their authorization requirements, the response format, error codes and examples.

Endpoint groups: `/api/auth`, `/users`, `/courses`, `/fees`, `/challans`, `/registrations`, `/admin`, `/exams`, `/results`, `/teacher`, `/notifications`, `/audit`, `/scholarships`, `/analytics`, `/assistant`.

## 17. Load test

With the backend running (`npm run dev`) and the database seeded:
```bash
npm run loadtest                     # from the root, or: cd backend && npm run loadtest
npm --prefix backend run loadtest -- --cleanup   # remove the fixture afterwards (optional)
```
The script:
1. Creates or resets an **isolated** course `LOADTEST-501` with **5 seats** and 50 eligible test students `LT-0001`…`LT-0050` (paid challans, active slot, open window). They use semester 11 and the course is hidden from listings, so **competition data is untouched**.
2. Logs every student in through the real API.
3. Releases **50 registration requests at the same instant**.
4. Re-reads MongoDB and reports the **actual** stored state, not the HTTP responses alone.

## 18. Expected load-test output

```
========== Load test result ==========
Requests sent: 50 in ~400 ms
Successful registrations: 5
Failed registrations: 45
Final enrolled count: 5
Available seats: 0
--------------------------------------
DB check: registration rows = 5, duplicate students = 0
RESULT: PASS — no overbooking, counts consistent
======================================
```
The process exits with code 0 only if the database contains exactly 5 registrations, `enrolledCount = 5` and no duplicates. The integration tests run a second concurrency check on the dataset's own scenario (CSC363, Ayesha vs Hamza for the last seat).

## 19. Security mechanisms

- bcrypt password hashing; `passwordHash` is never selected or serialised.
- 15-minute JWT access token kept in memory; rotating HttpOnly `SameSite=Strict` refresh cookie, stored hashed, with reuse detection.
- CSRF double-submit protection on the cookie-authenticated endpoints.
- The role is always loaded from the database. Teachers are checked against `course.instructors`, and students can only reach their own records (no student ID is accepted from input).
- Zod validation on every input; recursive removal of `$` and `.` keys (NoSQL injection); 200 KB body limit.
- Helmet headers, restricted CORS, rate limits (API, login, registration, payment, public verification).
- Atomic registration and payment, idempotent payment and exam submission, server-side exam deadlines, answer keys never sent before or after submission.
- Central error handler that never leaks internals; Pino structured logs with credential redaction and request correlation IDs.
- Append-only audit log; the Security Center flags suspicious patterns **without** changing any records.
- Secrets live only in `.env` (git-ignored); `.env.example` contains placeholders.

## 20. Testing

```bash
cd backend
npm run test:unit          # pure logic + HTTP layer (no database needed)
npm run test:integration   # full API against an in-memory MongoDB replica set seeded from the dataset
npm test                   # both

cd ../frontend
npm test                   # React Testing Library UI tests
```
The first integration run downloads a MongoDB binary (about 70 MB) through `mongodb-memory-server`, then caches it.

| Suite | Covers |
|---|---|
| `tests/unit/businessLogic.test.js` | CGPA = expected for all **200** students; all **22** challan verification cases; grades match the scale for all 4,220 results; documented date-sheet clashes; band edges; target CGPA; verification code randomness; clash interval logic; lottery reproducibility and uniformity |
| `tests/unit/http.test.js` | auth required on protected routes, forged and `alg:none` tokens rejected, validation errors, NoSQL-operator stripping, CSRF, 404/JSON errors, security headers, OpenAPI |
| `tests/integration/competition.test.js` | seed counts and hashing; all three roles log in; student/teacher authorization; inactive account; refresh rotation and logout; **22 verification cases through the public API**; own-challan-only payment; rejected challan; duplicate payment and 10 simultaneous pay clicks → one payment; PDF receipt; window/slot/fee/defaulter/duplicate/credit-limit/semester blocks; **Ayesha vs Hamza last-seat race → exactly one**; 20 concurrent requests on CSC366; waitlist and automatic promotion on drop; capacity guard; room and student clash detection; publishing blocked, then allowed; revision and notification; exam eligibility (unregistered, unpaid, opens tomorrow, ended); answer key never exposed; progressive save and refresh restore; server grading; idempotent submit; second attempt blocked; late submission rejected and auto-submitted; teacher exam rules; **CGPA 200/200 through the services**; Daniyal 3.68; unpublished marks hidden until publication; mark correction recalculates and is audited; cross-student access blocked; audit append-only; security findings; assistant |
| `frontend/src/test/ui.test.jsx` | role-specific navigation, protected route redirects, login form validation and error display, loading and error states, responsive menu controls |

## 21. Known limitations

- **Replica set required.** On a standalone MongoDB the server refuses to start. `REQUIRE_REPLICA_SET=false` allows experimenting, but concurrency guarantees are then not valid.
- **Registration clock.** The dataset's windows are in January 2027, so registration demos use the admin-controlled, visible and audited registration clock.
- **No class timetable in the dataset.** The planner's timetable clash detection needs `CourseSection` data. Admins can configure it, and an optional, clearly labelled demo-sections script is provided.
- **Teacher-course mapping** is not in the dataset. The seed assigns `TCH-001` to CSC241 and CSC361–CSC367 (admins can change this).
- **Prerequisites** are supported and enforced but seeded empty, because the dataset defines none.
- **Simulated payment only**; refunds for scholarships approved after payment are out of scope (the decision is still recorded).
- **Rate limits are per IP.** Behind a campus NAT, raise the limits or key them by user at the proxy.
- **Notifications use polling** (30 s) rather than WebSockets.
- **Indicative programme length** (136 credits) is used for the "programme progress" figure only.
- **Screenshots** must be captured from a running instance (`screenshots/` folder).

## 22. Future improvements

Socket.IO push notifications · Redis-backed rate limiting and caching for multi-instance deployment · queue-based registration for very large cohorts · email/SMS notifications · integration with a real payment gateway (1Link/bank APIs) · admit-card PDFs · a local LLM behind the assistant's intent interface · course evaluation surveys · attendance module · Playwright end-to-end tests in CI.

---

### Demo walkthrough (about 10 minutes)
1. `npm run seed:reset` → `npm run dev`.
2. **Public:** `/verify-challan` → try `CH-2027S-00040 / T3VPD4EV` (genuine), then a wrong code, then `CH-2027S-00061` (unpaid).
3. **Admin:** Registration Windows → *Demo: 6 Jan 09:20*.
4. **Sana** (`FA24-BCS-003`): Registration shows *fee unpaid*; Fee & Challans → Pay → receipt PDF and QR code.
5. **Bilal:** CSC363 → blocked by the 18-credit limit. **Maryam:** window closed. **Usman:** CSC363 duplicate.
6. **Ayesha and Hamza** in two browsers: register for CSC363 at the same time → one gets the seat, the other is offered the waitlist. The winner drops → the other is promoted and notified.
7. **Admin:** Date Sheet → clashes shown, publishing blocked → move CSC361 to another room and CSC365 to another slot → publish.
8. **Bilal or Ayesha:** Online Exams → CSC361 quiz → answer, refresh (answers and timer persist) → submit.
9. **Teacher:** Enter Marks for a course → submit → **Admin:** Results → publish → correct a mark (the CGPA change is shown).
10. **Load test:** `npm run loadtest` → 5 / 45 / 5 / 0.
11. **Admin:** Audit Logs and Security Center.
