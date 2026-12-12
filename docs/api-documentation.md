# UniversityOS — API Documentation

Interactive docs (Swagger UI) are served by the backend at **http://localhost:5000/api/docs**, and the raw OpenAPI 3 spec at `/api/openapi.json`.
This file is generated from the same route table (`backend/config/openapi.js`).

## Conventions

- Base URL: `/api`. JSON in, JSON out.
- Success: `{ "success": true, "data": ..., "meta"?: { page, limit, total, totalPages } }`
- Error: `{ "success": false, "error": { "code", "message", "details"? }, "requestId" }`. Every response carries an `X-Request-Id` header that matches the audit log.
- Authentication: `Authorization: Bearer <accessToken>` (15-minute JWT). The session is restored with the HttpOnly `uos_rt` refresh cookie via `POST /api/auth/refresh`, which also needs the `X-CSRF-Token` header to equal the `uos_csrf` cookie.
- Roles are always read from the database, never from the request.
- Pagination: `?page=1&limit=20` (max 100) on list endpoints.

### Common status codes

| Code | Meaning |
|---|---|
| 200 / 201 | Success / created |
| 400 `VALIDATION_ERROR` | Body/query failed validation (`details` lists fields) |
| 401 `UNAUTHORIZED`, `TOKEN_EXPIRED`, `INVALID_CREDENTIALS`, `ACCOUNT_INACTIVE` | Authentication problem |
| 403 `FORBIDDEN`, `NOT_ELIGIBLE`, `CSRF_FAILED` | Not allowed. `NOT_ELIGIBLE` includes `details.reasons[]` with **every** failed rule |
| 404 | Not found |
| 409 `COURSE_FULL`, `ALREADY_REGISTERED`, `UNRESOLVED_CLASHES`, `CAPACITY_BELOW_ENROLLMENT`, `DEADLINE_PASSED`, `ALREADY_ATTEMPTED`, `CHALLAN_REJECTED` | Business-rule conflict |
| 429 `RATE_LIMITED` | Too many requests |

### Registration eligibility reason codes

`WINDOW_CLOSED`, `WINDOW_NOT_OPEN`, `NO_WINDOW`, `LOTTERY_MODE`, `NO_SLOT`, `SLOT_NOT_ACTIVE`, `NO_CHALLAN`, `FEE_UNPAID`, `FEE_REJECTED`, `FEE_DEFAULTER`, `WRONG_SEMESTER`, `WRONG_PROGRAM`, `CREDIT_LIMIT`, `PREREQUISITE_MISSING`, `COURSE_INACTIVE`, `ACCOUNT_INACTIVE`.

### Example: register for a course

```http
POST /api/registrations
Authorization: Bearer eyJ...
Content-Type: application/json

{ "courseCode": "CSC363", "joinWaitlist": false }
```
`201` → `{ "success": true, "data": { "status": "registered", "course": "CSC363", "remainingSeats": 0 } }`
`409` → `{ "error": { "code": "COURSE_FULL", "details": { "waitlistAvailable": true } } }` (retry with `joinWaitlist: true`)
`403` → `{ "error": { "code": "NOT_ELIGIBLE", "details": { "reasons": [ { "code": "CREDIT_LIMIT", "message": "..." } ] } } }`

### Example: public challan verification

```http
POST /api/challans/verify
{ "challanNumber": "CH-2027S-00040", "verificationCode": "T3VPD4EV" }
```
→ `{ "data": { "result": "GENUINE_PAID", "message": "...", "challanNumber": "...", "term": "Spring 2027", "paidOn": "...", "amountPaid": 64000 } }`
Possible results: `GENUINE_PAID`, `INVALID_CODE`, `UNPAID`, `REJECTED`, `NOT_FOUND`. No student identity is disclosed.

## Endpoints

### /api/auth

| Method | Path | Authorization | Description |
|---|---|---|---|
| `POST` | `/api/auth/login` | public | Login with roll number or email; sets HttpOnly refresh cookie, returns access token |
| `POST` | `/api/auth/refresh` | cookie + CSRF | Rotate refresh token and issue a new access token |
| `POST` | `/api/auth/logout` | cookie + CSRF | Revoke refresh token |
| `GET` | `/api/auth/csrf` | public | Issue CSRF cookie |
| `GET` | `/api/auth/me` | any | Current user |

### /api/users

| Method | Path | Authorization | Description |
|---|---|---|---|
| `GET` | `/api/users/me/dashboard` | student | Student dashboard (live data) |
| `GET` | `/api/users` | admin | Search students/teachers (paginated: page, limit, q, semester, feeStatus, role) |
| `GET` | `/api/users/{id}` | admin | Student profile with fees, registrations, results |
| `PATCH` | `/api/users/{id}/fee-defaulter` | admin | Set/clear fee-defaulter flag (reason required, audited) |
| `PATCH` | `/api/users/{id}/active` | admin | Activate/deactivate account |

### /api/courses

| Method | Path | Authorization | Description |
|---|---|---|---|
| `GET` | `/api/courses/public` | public | Lightweight cached course list |
| `GET` | `/api/courses` | student | Courses with seats and my registration status |
| `GET` | `/api/courses/planner` | student | Planner options (sections, credits) |
| `POST` | `/api/courses/planner/check` | student | Check a plan for clashes/credits (does not register) |
| `GET` | `/api/courses/admin` | admin | Course management list |
| `POST` | `/api/courses` | admin | Create course |
| `PATCH` | `/api/courses/{id}` | admin | Edit course / seats (cannot go below enrolled) / activate |
| `GET` | `/api/courses/{id}/roster` | admin | Registered + waitlisted students |
| `GET` | `/api/courses/{id}/roster.csv` | admin | Export registrations CSV |
| `PATCH` | `/api/courses/{id}/instructors` | admin | Assign/remove teacher |

### /api/fees

| Method | Path | Authorization | Description |
|---|---|---|---|
| `GET` | `/api/fees/my` | student | My challans (history) |
| `GET` | `/api/fees/my/current` | student | Current-term challan |
| `POST` | `/api/fees/{id}/pay` | student | Simulated payment (idempotent; optional Idempotency-Key header) |
| `GET` | `/api/fees/{id}/qr` | student | QR code for verification |
| `GET` | `/api/fees/{id}/receipt.pdf` | owner/admin | PDF receipt |
| `GET` | `/api/fees/summary` | admin | Fee collection summary |
| `GET` | `/api/fees/report.csv` | admin | Fee report CSV |

### /api/challans

| Method | Path | Authorization | Description |
|---|---|---|---|
| `POST` | `/api/challans/verify` | public | Verify challan → GENUINE_PAID \| INVALID_CODE \| UNPAID \| REJECTED \| NOT_FOUND |
| `GET` | `/api/challans` | admin | Search/filter challans |
| `PATCH` | `/api/challans/{id}/reject` | admin | Reject unpaid challan |

### /api/registrations

| Method | Path | Authorization | Description |
|---|---|---|---|
| `GET` | `/api/registrations/my` | student | My registered + waitlisted courses |
| `POST` | `/api/registrations` | student | Register {courseCode, joinWaitlist} — atomic seat allocation |
| `DELETE` | `/api/registrations/{id}` | student | Drop course / leave waitlist (auto-promotes waitlist) |
| `GET` | `/api/registrations/preferences` | student | Lottery preferences |
| `POST` | `/api/registrations/preferences` | student | Submit lottery preference |
| `GET` | `/api/registrations` | admin | All registrations (filter status, courseCode, q) |
| `DELETE` | `/api/registrations/admin/{id}` | admin | Administrative drop |
| `GET` | `/api/registrations/utilisation` | admin | Seat utilisation |
| `DELETE` | `/api/registrations/preferences/{code}` | student | Withdraw lottery preference |

### /api/admin

| Method | Path | Authorization | Description |
|---|---|---|---|
| `GET` | `/api/admin/overview` | admin | Dashboard cards & charts data |
| `GET` | `/api/admin/windows` | admin | Registration windows + settings + clock |
| `PATCH` | `/api/admin/windows/{id}` | admin | Open/close/configure window (credit limit, mode) |
| `GET` | `/api/admin/slots` | admin | Registration slots |
| `PATCH` | `/api/admin/slots/{id}` | admin | Change slot |
| `PUT` | `/api/admin/registration-clock` | admin | Set/clear simulated registration clock (audited) |
| `POST` | `/api/admin/lottery/{courseId}/commit` | admin | Commit lottery seed hash |
| `POST` | `/api/admin/lottery/{courseId}/draw` | admin | Run reproducible lottery |
| `GET` | `/api/admin/activity` | admin | Registrations per day (?days) |
| `PATCH` | `/api/admin/settings` | admin | Update institution settings (credit limit, drop policy) |
| `GET` | `/api/admin/lottery` | admin | Lottery runs (seed revealed only after draw) |

### /api/exams

| Method | Path | Authorization | Description |
|---|---|---|---|
| `GET` | `/api/exams/datesheet` | admin/teacher | Date sheet with clash annotations |
| `GET` | `/api/exams/datesheet/clashes` | admin/teacher | Room/student/cohort clashes |
| `GET` | `/api/exams/datesheet/my` | student | My published date sheet + conflicts + fee restriction |
| `POST` | `/api/exams/datesheet/publish` | admin | Publish date sheet (409 while clashes exist) |
| `POST` | `/api/exams/scheduled` | admin/teacher | Create scheduled exam |
| `PATCH` | `/api/exams/scheduled/{id}` | admin/teacher | Reschedule (revision + notification if published) |
| `GET` | `/api/exams/online` | any | Online exams for my role |
| `POST` | `/api/exams/online` | admin/teacher | Create MCQ exam (≥10 questions) |
| `POST` | `/api/exams/online/{id}/start` | student | Start/resume attempt (server deadline) |
| `PUT` | `/api/exams/online/{id}/answer` | student | Save one answer |
| `POST` | `/api/exams/online/{id}/submit` | student | Submit (idempotent; rejected after deadline) |
| `GET` | `/api/exams/online/{id}/attempts` | admin/teacher | Review attempts |
| `POST` | `/api/exams/online/{id}/publish-results` | admin | Publish quiz scores |
| `GET` | `/api/exams/{id}/marks` | admin/teacher | Marks sheet |
| `PUT` | `/api/exams/{id}/marks` | admin/teacher | Enter marks (draft) |
| `POST` | `/api/exams/{id}/marks/submit` | admin/teacher | Submit for approval |

### /api/results

| Method | Path | Authorization | Description |
|---|---|---|---|
| `GET` | `/api/results/my` | student | Published results, GPA, CGPA, history |
| `GET` | `/api/results/my/target` | student | Target CGPA calculator (?target&futureCredits) |
| `GET` | `/api/results` | admin | Results list |
| `POST` | `/api/results/exams/{id}/publish` | admin | Approve & publish submitted results |
| `PATCH` | `/api/results/{id}/correct` | admin | Mark correction (audited, recalculates) |
| `GET` | `/api/results/export.csv` | admin | Results CSV |
| `GET` | `/api/results/my/cgpa` | student | Alias of /results/my |

### /api/teacher

| Method | Path | Authorization | Description |
|---|---|---|---|
| `GET` | `/api/teacher/courses` | teacher | Assigned courses |
| `GET` | `/api/teacher/courses/{id}/students` | teacher | Registered students (authorized course only) |
| `GET` | `/api/teacher/performance` | teacher | Course & quiz performance |

### /api/notifications

| Method | Path | Authorization | Description |
|---|---|---|---|
| `GET` | `/api/notifications` | any | Notifications (unread=true filter) |
| `PATCH` | `/api/notifications/{id}/read` | any | Mark as read |
| `PATCH` | `/api/notifications/read-all` | any | Mark all as read |
| `GET` | `/api/notifications/unread-count` | any | Unread notification count (used for polling) |

### /api/audit

| Method | Path | Authorization | Description |
|---|---|---|---|
| `GET` | `/api/audit` | admin | Audit log (read-only) |
| `GET` | `/api/audit/security` | admin | Security findings |
| `GET` | `/api/audit/actions` | admin | Distinct audit actions (filter list) |

### /api/scholarships

| Method | Path | Authorization | Description |
|---|---|---|---|
| `GET` | `/api/scholarships` | any | Scholarships |
| `POST` | `/api/scholarships` | admin | Create scholarship |
| `POST` | `/api/scholarships/{id}/apply` | student | Apply |
| `GET` | `/api/scholarships/applications` | admin | Applications |
| `PATCH` | `/api/scholarships/applications/{id}/decision` | admin | Approve/reject (adjusts challan) |
| `PATCH` | `/api/scholarships/{id}` | admin | Edit scholarship |
| `GET` | `/api/scholarships/applications/my` | student | My applications |

### /api/analytics

| Method | Path | Authorization | Description |
|---|---|---|---|
| `GET` | `/api/analytics/me` | student | Academic analytics |
| `GET` | `/api/analytics/admin` | admin | Institution analytics |
| `GET` | `/api/analytics/lottery/{id}/verify` | any | Independently verify a drawn lottery |

### /api/assistant

| Method | Path | Authorization | Description |
|---|---|---|---|
| `POST` | `/api/assistant/ask` | any | Rule-based academic assistant |
| `GET` | `/api/assistant/suggestions` | any | Example questions |

### /api/health

| Method | Path | Authorization | Description |
|---|---|---|---|
| `GET` | `/api/health` | public | Health check |
