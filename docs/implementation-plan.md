# UniversityOS — Phase 1: Inspection & Implementation Plan

Status: **Phase 1 plan (kept for reference). Implementation status and test results are in README.md sections 20–21.**
Dataset inspected: `UniversityChaos_Dataset.zip` (README + 13 tables, CSV and JSON).

---

## 0. Dataset inspection findings

| Table | Rows | Verified |
|---|---|---|
| users | 202 (1 admin, 1 teacher, 200 students) | 2 students flagged `feeDefaulter` incl. Noor Fatima |
| challans | 200 (151 paid / 42 generated / 7 rejected) | term `Spring 2027`, 8-char `verificationCode` on paid only |
| courses | 24 (semesters 2/4/6/8) | `enrolledCount` consistent with registrations |
| registrations | 77 | all `registered` |
| registration_windows | 4 | sem 4 `isOpen=False` (Dec 2026); sems 2/6/8 open **5–12 Jan 2027** |
| registration_slots | 200 | 15-min staggered slots, 5–8 Jan 2027, sem 8 first, sem 2 last |
| date_sheet_exams | 24 | 10–15 May 2027; 2 deliberate clash pairs (`demoNote`) |
| online_exams | 3 × 10 MCQs | open/close given as **minute offsets from seed time** |
| results_history | 4,220 | all published, semesters 1–7, no repeated courses |
| expected_cgpa | 200 | **Verified:** `round(Σ(GP×CH)/ΣCH, 2)` matches all 200 records exactly |
| course_catalog | 44 | credit hours for history rows |
| challan_verification_tests | 22 | 8 GENUINE_PAID, 4 INVALID_CODE, 3 UNPAID, 2 REJECTED, 5 NOT_FOUND |

Findings that shape the design:

1. **Time gap.** Today is 12 Dec 2026, but all open windows and every slot fall in **January 2027**. Real-time enforcement alone would block every registration until then. See decision D1.
2. **Verification order matters.** UNPAID and REJECTED test cases have an **empty** code, so status is checked *before* the code: `NOT_FOUND → REJECTED → UNPAID → INVALID_CODE → GENUINE_PAID`.
3. **Data the spec needs but the dataset lacks:** teacher-to-course assignment, prerequisites, class timetable/sections (for the Course Planner), scholarship catalogue. See D3–D5.
4. **Load test course.** The dataset README suggests CSC366/CSC485, the master prompt requires an isolated five-seat course. Both are supported (D2).
5. Teacher department is "Computer Science" while courses say "Computing" — do not use department matching for teacher authorization.

---

## 1. Architecture proposal

```
React SPA (Vite, JSX, Tailwind)          Express API (Node 22)                      MongoDB replica set (rs0)
 ├─ AuthContext (access token in memory)  ├─ middleware: helmet, cors, rateLimit,    ├─ transactions for
 ├─ Axios client + refresh interceptor    │  requestId, auth, requireRole, csrf,     │  multi-document writes
 ├─ Role layouts: Public/Student/         │  validate(zod), mongoSanitize            ├─ unique & compound indexes
 │  Teacher/Admin                         ├─ routes → controllers (HTTP only)        └─ conditional updates
 └─ pages call services/*.js only         ├─ services (all business rules)              for seat allocation
                                          ├─ models (Mongoose)
                                          ├─ jobs (exam auto-submit sweeper,
                                          │  slot-approaching notifications)
                                          └─ utils (clock, grading, errors, logger)
```

Key decisions:

- **Layering:** routes → controllers → services → models. Every rule (eligibility, seats, payment, grading) lives in a service so the API, the assistant and the load test share one implementation.
- **Auth:** 15-minute JWT access token (kept in memory, never localStorage) + 7-day rotating refresh token in an `HttpOnly; SameSite=Strict` cookie, hashed in the DB so it can be revoked on logout. CSRF: double-submit token on the cookie-authenticated `/auth/refresh` and `/auth/logout` endpoints.
- **Clock service:** a single `clock.now()` used by every time-based rule (D1).
- **Standard response shape:** `{ success, data, meta? }` / `{ success:false, error:{ code, message, details? }, requestId }`.
- **Logging:** Pino with request correlation IDs; the same ID is written to AuditLog.

### Decisions on ambiguities (proceeding with these unless you object)

| # | Issue | Decision |
|---|---|---|
| D1 | Windows/slots are in Jan 2027 | Stored dataset times are kept **unchanged**. An admin-only **Registration Clock** setting can pin a simulated "now" (e.g. `2027-01-06 09:20`) for window and slot checks only. It's off by default, shown as a banner to every user while active, and audit-logged. Exams and payments always use real time. |
| D2 | Load-test course | `scripts/loadTest.js` creates/resets an isolated course `LOADTEST-501` (5 seats) and 50 `LT-` test students with paid challans and an always-active slot, so it never touches seed data. `--course CSC366` runs the dataset scenario on a throw-away copy of the database instead. |
| D3 | No teacher-course mapping | Seed assigns `TCH-001` to the courses that have online exams plus the semester 6 courses (CSC241, CSC361–CSC367), stored on `Course.instructors`. Every other course is a negative test for teacher authorization. Documented as a seed assumption. |
| D4 | No prerequisites | `Course.prerequisites` supported and enforced; seeded empty (no invented academic rules). The admin can configure them; tests use a test-only fixture. |
| D5 | No class timetable | `CourseSection` (meeting days/times) is admin-configurable. Seed adds **no** sections. A separate, clearly-labelled `seed:demo-sections` script adds two sections per semester 6 course so the planner's conflict detection can be demonstrated. The planner never registers anything. |
| D6 | Online exam times | Converted from offsets to absolute `opensAt/closesAt` at seed time, as the README instructs. Re-seeding resets them. |
| D7 | Waitlist promotion eligibility | "Earliest **eligible**": a waitlisted student is skipped (and stays queued) if fee unpaid, defaulter, or the 18-credit limit would be exceeded. |

---

## 2. Database relationship plan

```
User (student|teacher|admin)
 ├─< Challan (1 per student per term; adjustments[] for scholarships)
 ├─< Registration >─ Course            unique partial index {student, course} where status∈{registered,waitlisted}
 ├─1 RegistrationSlot (per term)        index {semester, slotStart}
 ├─< ExamAttempt >─ Exam >─ Course      unique {exam, student}
 ├─< Result >─ Course (+ Exam, null for history)   unique {student, course, semester}
 ├─< Notification                       index {user, read, createdAt}
 ├─< ScholarshipApplication >─ Scholarship
 └─< LotteryPreference >─ LotteryRun (seed, entrants, outcome hash)
RegistrationWindow (per semester)        unique {term, semester}
Course ─< CourseSection;  Course.instructors[] → User(teacher)
Exam.revisions[] (date-sheet change history)
AuditLog (append-only; no update/delete routes; mongoose hooks block updates)
Setting (key/value: creditLimit=18, registrationClock, registrationMode)
```

Indexes: `User.rollNumber` & `User.email` unique; `Challan.challanNumber` unique (immutable via schema `immutable:true`); `Course.code` unique; `Registration {course,status,queuePosition}`; `Exam {room,date}`; `Result {student,semester}`; `AuditLog {createdAt}, {actor}, {action}`.

---

## 3. Critical business rules & how they are made safe

**Seat allocation (core).** One transaction per request:
1. Eligibility checks (window, slot, fee, defaulter, semester, credits, duplicate, prerequisites).
2. `Course.findOneAndUpdate({_id, isActive:true, $expr:{$lt:['$enrolledCount','$totalSeats']}}, {$inc:{enrolledCount:1}}, {session})` — the condition and increment are one atomic operation, so 50 concurrent requests cannot read the same "free seat".
3. Insert Registration. The unique partial index rejects a duplicate even if two tabs race.
4. If step 2 matched nothing → waitlist insert with `queuePosition` from an atomic counter on the course.
5. Commit, or abort so the seat count rolls back. `TransientTransactionError` is retried with bounded backoff.

**Credit-limit race.** A per-student lock document (`Registration` count check inside the same transaction, plus an atomic update of `User.registeredCredits` with `$lte: 18 - ch`) prevents two parallel requests from the same student exceeding 18.

**Drop + promotion.** One transaction: mark dropped → decrement seat → find the earliest eligible waitlisted student → promote → increment seat → renumber queue → notification + audit.

**Payment.** `findOneAndUpdate({_id, student:me, status:'generated'}, {status:'paid', paidAt, verificationCode: crypto-random 8 chars, paymentReference})`. A second click matches nothing and returns the existing receipt (idempotent, no second payment). Clients also send an `Idempotency-Key` header.

**Online exams.** Start creates the attempt with server `startedAt` and `deadline = min(startedAt+duration, closesAt)` (unique index = one attempt). Questions are sent via a projection that excludes `correctIndex`. Answers autosave; refresh returns the existing attempt with the remaining time computed by the server. Submit is accepted until the deadline plus a 5-second network grace; a sweeper job auto-submits expired attempts. Grading only on the server.

**Clash detection.** Interval overlap `aStart < bEnd && bStart < aEnd` for (a) same room and (b) any two exams sharing at least one registered student. Publishing returns 409 with the clash list until it's resolved.

**CGPA.** Credit-weighted mean over all published results, rounded to 2 decimals. Verified against all 200 expected values. Mark corrections re-grade and write an audit record. GPA/CGPA are computed on read from Results, never stored stale.

---

## 4. Required dependencies

**Backend:** express, mongoose, jsonwebtoken, bcryptjs (pure JS; installs on Windows without build tools), cookie-parser, helmet, cors, express-rate-limit, zod, pino, pino-http, qrcode, pdfkit, csv-stringify, csv-parse, dayjs, swagger-ui-express, dotenv, nanoid.
**Backend dev:** vitest, supertest, mongodb-memory-server (replica-set mode for transaction tests), nodemon.
**Frontend:** react, react-dom, react-router-dom, axios, tailwindcss, lucide-react, recharts, react-hook-form, zod, @hookform/resolvers, sonner (toasts), dayjs, @headlessui/react (accessible dialogs/menus).
**Frontend dev:** vite, @vitejs/plugin-react, vitest, @testing-library/react, @testing-library/user-event, jsdom.
Root: concurrently (one command to run both apps).

No paid services and no payment gateway.

---

## 5. Phase-by-phase implementation plan

| Phase | Deliverable | Verified by |
|---|---|---|
| 2 Foundation | Monorepo, Express app, config, error handler, logger, all models + indexes | app boots; model unit tests |
| 3 Data & Auth | Idempotent `seed.js` (`--reset`), count + relationship validation report, login (roll no./email), refresh, logout, RBAC | seed report = README counts; auth tests |
| 4 Critical modules | Fees + PDF/QR receipt, public verification, registration, atomic seats, waitlist, promotion, windows/slots, clock | **22/22 challan cases**, CSC363 race → exactly 1 succeeds, registration tests |
| 5 Academic | Date sheet + clash detection + revisions, MCQ engine + timers + auto-submit, results, GPA/CGPA, corrections | **200/200 CGPA matches**, exam tests |
| 6 Frontend | 4 layouts, all sidebar pages wired to real endpoints, skeletons, empty states, toasts | RTL tests; manual role walkthrough |
| 7 Additional | Audit log + Security Center, notifications (polling), lottery mode, planner, analytics, scholarships, rule-based assistant | service tests |
| 8 Scale | Pagination/filtering, rate limits, course-list cache with invalidation, `loadTest.js` | load test prints **5 / 45 / 5 / 0** from DB state |
| 9 Finalize | README, docs, 8+ screenshots, `.env.example`, `TeamID_UniversityChaos.zip` | clean-install run-through |

### Development checklist (acceptance criteria)

- [ ] All three roles authenticate (roll number or email)
- [ ] Students blocked from admin/teacher APIs; teachers limited to assigned courses
- [ ] Seed imports exact counts; repeat run creates no duplicates
- [ ] 22/22 challan verification cases pass
- [ ] Duplicate payment impossible (double click, refresh, replay)
- [ ] Unpaid (Sana), defaulter (Noor), closed window (Maryam), 18-credit limit (Bilal), duplicate (Usman) all blocked server-side
- [ ] CSC363: concurrent Ayesha/Hamza → exactly one seat, other waitlisted
- [ ] Drop promotes earliest eligible waitlisted student
- [ ] Load test 5 / 45 / 5 / 0 from real DB state
- [ ] Room clash CSC241/CSC361 and student clash CSC362/CSC365 detected; publish blocked
- [ ] CSC361 quiz startable; CSC362 (tomorrow) and CSC241 (ended) rejected
- [ ] `correctIndex` never in any pre-submission response (asserted by test)
- [ ] Refresh restores attempt; late submit rejected; auto-grade correct
- [ ] Unpublished results hidden; 200/200 CGPA match; corrections recalculate + audit
- [ ] Admin manages courses (no unsafe seat reduction), fees, registrations, windows, slots
- [ ] Audit log append-only; Security Center flags without changing records
- [ ] Responsive student/teacher/admin UIs; every button live
- [ ] README works on a clean Windows install

---

## 6. Highest-risk areas

| Risk | Mitigation |
|---|---|
| Transactions need a replica set; judges run on Windows | README gives a 3-step single-node replica set (`mongod --replSet rs0` + `rs.initiate()`). The server checks at startup and refuses to start with a clear message on standalone instead of silently losing safety. Tests use mongodb-memory-server in replica-set mode. |
| Overbooking under concurrency | Conditional atomic increment inside a transaction + unique partial index + retry on write conflicts; proven by the CSC363 race test and the 50-request load test reading final DB state. |
| Write conflicts causing spurious failures under load | Bounded retry of `TransientTransactionError`; the load test counts a "failed" request only as an explicit seat-unavailable/waitlist outcome, and errors are reported separately. |
| January 2027 dates vs demo today | Registration Clock (D1), visible and audited, with the dataset values untouched. |
| Answer-key leakage | `select:false` on `correctIndex` + a dedicated serializer + a test scanning every exam response for the key. |
| Seed idempotency | Upserts keyed on natural keys (rollNumber, code, challanNumber); `--reset` drops only UniversityOS collections in the configured DB; post-seed validation report. |
| Scope size | Mandatory competition items (Phases 3–5, 8) come before extras; any extra not finished is listed in README "Known limitations". |
