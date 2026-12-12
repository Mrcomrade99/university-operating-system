# UniversityOS — Database Design

MongoDB (replica set, required for multi-document transactions) via Mongoose. Every collection has `createdAt`/`updatedAt` unless noted.

## Entity relationships

```
User (student | teacher | admin)
 ├──< Challan ............ one per student per term; adjustments[] (scholarships) keep the original amount intact
 ├──< Registration >── Course        status: registered | waitlisted | dropped; queuePosition for waitlist
 ├──1 RegistrationSlot (per term)
 ├──< ExamAttempt >── Exam >── Course
 ├──< Result ............. one per student per course (history + newly published)
 ├──< Notification
 ├──< ScholarshipApplication >── Scholarship
 ├──< LotteryPreference >── Course
 └──< RefreshToken
Course ──< CourseSection (planner timetable)      Course.instructors[] ──> User(teacher)
Course ──< LotteryRun (seed commitment, order, winners)
RegistrationWindow (per term + semester)          CatalogCourse (semesters 1-8 catalogue)
AuditLog (append-only)    Setting (key/value)     IdempotencyRecord (TTL 24 h)
```

Dataset relationships are resolved during seeding through **rollNumber** (users) and **course code** (courses), as the dataset README requires.

## Collections

### users
| Field | Type | Notes |
|---|---|---|
| name, rollNumber, email | String | rollNumber upper-cased, email lower-cased |
| passwordHash | String | bcrypt; `select: false`; removed by `toJSON` |
| role | enum | student / teacher / admin |
| semester, department, program | | |
| feeDefaulter | Boolean | changed only via an audited admin workflow |
| isActive | Boolean | inactive users cannot log in |
| registeredCredits | Number | denormalised credit load, changed only inside registration transactions with a conditional update |
| lastLoginAt | Date | |

Indexes: `rollNumber` unique, `email` unique, `{role, semester, department}`, text index (name, roll, email).

### courses
`code` (unique), `title`, `creditHours`, `semester`, `department`, `programs[]`, `totalSeats`, `enrolledCount`, `waitlistCounter`, `description`, `prerequisites[]` (codes), `instructors[]`, `term`, `isActive`, `isTestFixture` (load-test course only).
Indexes: `code` unique; `{term, semester, isActive}`; `instructors`.
Invariants: `enrolledCount ≤ totalSeats` (guarded by a conditional `$inc`); `waitlistCounter` = number of waitlisted rows.

### registrations
`student`, `course`, `term`, `status`, `queuePosition`, `creditHours`, `source` (dataset/direct/lottery/promotion/admin), `promotedAt`, `droppedAt`.
Indexes:
- **`uniq_active_registration`**: unique `{student, course}` with `partialFilterExpression: {status ∈ [registered, waitlisted]}`. Duplicates are impossible, and dropped rows are kept as history.
- `{course, status, queuePosition}` for waitlist scans; `{student, term, status}`; `{createdAt: -1}`.

### challans
`challanNumber` (unique, `immutable`), `student`, `term`, `semester`, `amount` (`immutable`, original billed amount), `adjustments[] {type, amount, reason, reference, createdBy, createdAt}`, `dueDate`, `status` (generated/paid/rejected), `paidAt`, `paidAmount`, `verificationCode` (`select: false`), `paymentReference`, `idempotencyKey`, `rejectedAt`, `rejectionReason`.
Virtual `payableAmount = max(0, amount + Σ adjustments)`.
Indexes: `challanNumber` unique; `{student, term}`; `{status, term}`.

### registrationwindows
`term`, `semester`, `opensAt`, `closesAt`, `isOpen` (master switch), `maxCreditHours` (18), `mode` (immediate/lottery). Unique `{term, semester}`.

### registrationslots
`student`, `term`, `semester`, `slotStart`, `slotEnd`. Unique `{student, term}`; `{semester, slotStart}`.

### exams
Scheduled (date sheet) **and** online MCQ exams share one collection.
`course`, `term`, `title`, `type` (final/midterm/quiz/mcq), `mode` (scheduled/online), `date` + `startTime` (PKT strings) + `startsAt` (absolute), `durationMinutes`, `room`, `totalMarks`, `questions[] {text, options[], correctIndex (select:false), marks}`, `opensAt`, `closesAt`, `isDateSheetPublished`, `isResultPublished`, `resultStatus`, `version`, `revisions[] {changedBy, changedAt, previous, next, reason}`.
Indexes: `{course, type, term}`, `{room, startsAt}`, `{mode, opensAt, closesAt}`.

### examattempts
`exam`, `student`, `answers` (Map questionId → option index), `startedAt`, `deadline` (server-computed), `submittedAt`, `score`, `totalMarks`, `status` (in_progress/submitted/auto_submitted).
Indexes: unique `{exam, student}` (one attempt); `{status, deadline}` (sweeper).

### results
`exam` (null for imported history), `student`, `courseCode`, `courseTitle`, `semester`, `creditHours`, `marks`, `totalMarks`, `percentage`, `grade`, `gradePoints`, `status` (draft/submitted/published), `publishedAt`, `source` (history/exam/manual), `enteredBy`, `corrections[]`.
Indexes: unique `{student, courseCode}`; `{student, status, semester}`; `{courseCode, status}`.

### auditlogs (append-only)
`actor`, `actorLabel`, `actorRole`, `action`, `entityType`, `entityId`, `previous`, `next`, `meta`, `outcome`, `ip`, `requestId`, `createdAt`.
Mongoose `pre` hooks reject every update/delete operation, and the API has no write routes for this collection.
Indexes: `{createdAt: -1}`, `{action, createdAt}`, `{actor, createdAt}`, `{actorLabel, action, createdAt}`.

### Other collections
- **notifications**: `user`, `type`, `title`, `message`, `link`, `readAt`, `dedupeKey`. Indexes: `{user, readAt, createdAt}`; unique partial `{user, dedupeKey}` so reminders are never duplicated.
- **settings**: key/value (`maxCreditHours`, `registrationClock`, `allowDropAfterWindow`).
- **refreshtokens**: SHA-256 hash, rotation `family`, `expiresAt` (TTL index), `revokedAt`.
- **scholarships / scholarshipapplications**: unique `{scholarship, student}`.
- **coursesections**: planner timetable, `isDemoData` flag.
- **lotterypreferences** (unique `{student, course, term}`) / **lotteryruns** (unique `{course, term}`, so a draw cannot be repeated).
- **catalogcourses**: the 44-course catalogue.
- **idempotencyrecords**: TTL 24 h (reserved for generic idempotent endpoints).

## Transactions

| Operation | Documents changed atomically |
|---|---|
| Register | Course.enrolledCount, User.registeredCredits, Registration, AuditLog, Notification |
| Waitlist join | Course.waitlistCounter, Registration, AuditLog, Notification |
| Drop + promote | Registration ×2, Course, User ×2, other waitlist positions, AuditLog, Notification |
| Capacity change | Course, promoted Registrations, AuditLog |
| Payment | Challan, AuditLog, Notification |
| Reject challan | Challan, AuditLog, Notification |
| Publish results | Results, Exam, AuditLog, Notifications |
| Mark correction | Result, AuditLog, Notification |
| Scholarship decision | Application, Challan.adjustments, AuditLog, Notification |
| Lottery draw | LotteryRun, Course, Users, Registrations, AuditLog, Notifications |

## Standalone MongoDB limitation
Transactions require a replica set. On startup the server checks `hello.setName` and **refuses to start** on a standalone server, with instructions. `REQUIRE_REPLICA_SET=false` lets you experiment, but in that mode the concurrency guarantees do not hold and the load test may fail. A single-node replica set takes three steps on Windows (see README).

## Seeding
`scripts/seed.js` upserts on natural keys (`rollNumber`, `code`, `challanNumber`, `{student, courseCode}`, …). Running it repeatedly creates no duplicates. Status fields are only set on insert, so payments made during a demo survive a re-seed. `--reset` drops only UniversityOS collections in the configured database. Seat counters and credit loads are derived from the actual registration rows. The script prints a validation report (expected vs actual counts, unresolved relationships, preconfigured scenarios).
