# CITE 2026 - University Chaos: Student Dataset

All names, roll numbers, emails and amounts in this pack are **fictional (synthetic)**. Emails use the reserved `.test` domain. Use this data only for the competition.

Every table is provided as **CSV and JSON**. Pick whichever suits your seed script. Records refer to each other by **roll number** and **course code** (not MongoDB ObjectIds), so your seed script must resolve them into your own references.

## Files

| File | Rows | Purpose |
|---|---|---|
| `users` | 202 | 1 admin, 1 teacher, 200 students. Plain `password` column: **hash it (bcrypt) in your seed script, never store it as is.** |
| `challans` | 200 | One Spring 2027 fee challan per student: 151 paid, 42 unpaid (`generated`), 7 `rejected`. Paid challans have `paidAt` and an 8-character `verificationCode`. |
| `courses` | 24 | Courses offered this term (semesters 2, 4, 6, 8) with `totalSeats` and `enrolledCount` (already consistent with `registrations`). |
| `registrations` | 77 | Courses already taken before the demo. |
| `registration_windows` | 4 | One window per semester. Semester 4's window is **closed on purpose**. |
| `registration_slots` | 200 | Staggered time slot for every student (use it for the load-handling module). |
| `date_sheet_exams` | 24 | Final exam entries for the date sheet. Not yet published. Includes deliberate clashes (see `demoNote`). |
| `online_exams` | 3 | MCQ quizzes with 10 questions each, answer keys, and open/close windows (see below). |
| `results_history` | 4,220 | Past-semester results (semesters 1 to 7), all published, used for CGPA. |
| `expected_cgpa` | 200 | Correct CGPA for each student with history, so you can verify your calculation. |
| `grading_scale.json` | 9 | Marks to grade and grade points. |
| `course_catalog` | 44 | All courses from semesters 1 to 8, with credit hours. History rows point to it. |
| `challan_verification_tests` | 22 | Challan numbers and codes with the **expected** verify result. |

`generate_dataset.py` recreates everything (seeded, so the output is identical). Organizers can edit it to change sizes.

## Demo accounts

All student passwords are `Student@123`. Admin is `Admin@123`, teacher is `Teacher@123`. Log in with the roll number or the email.

| Account | Roll number | Situation |
|---|---|---|
| Admin | `ADMIN-001` | Full access |
| Teacher | `TCH-001` | Creates exams |
| Ayesha Malik | `FA24-BCS-001` | Semester 6, **fee paid**. Already in CSC361 and CSC362. Happy-path user. |
| Hamza Qureshi | `FA24-BCS-002` | Semester 6, fee paid. Races Ayesha for the last seat. |
| Sana Iqbal | `FA24-BCS-003` | Semester 6, **fee unpaid**. Registration and exam entry must be blocked. |
| Usman Tariq | `FA24-BSE-001` | Semester 6, paid. Already registered in CSC363 (duplicate test). |
| Zara Khan | `FA24-BAI-001` | Semester 6, paid. Already registered in CSC363. |
| Bilal Ahmed | `FA24-BAI-002` | Semester 6, paid. Already has **17 credit hours**. Adding CSC363 (3 credits) must fail on the 18-credit limit. |
| Maryam Aslam | `FA25-BCS-001` | Semester 4, paid, but the **semester 4 window is closed**. |
| Noor Fatima | `FA25-BCS-002` | Semester 4, **fee unpaid and marked defaulter**. |
| Daniyal Raza | `FA23-BCS-001` | Semester 8, paid. Strong history (CGPA 3.68) for result checks. |
| Iqra Shah | `FA26-BCS-001` | Semester 2, paid. Fresh student with only semester 1 history. |

## Test scenarios built into the data

**Seats and registration**
- `CSC363 Cloud Computing` has 3 seats and 2 are taken. Send simultaneous requests: exactly **1** more student must succeed.
- `CSC366 Mobile App Development` has 5 seats (1 taken) and `CSC485 Entrepreneurship` has 4 seats (0 taken). Use them for the load test: fire about 50 simultaneous requests from different **paid** semester 6 (or 8) students and exactly the remaining seats must be filled.
- Students whose challan is `generated` or `rejected` must not be able to register.
- The maximum credit load is 18 hours.

**Fees and challans**
- `challan_verification_tests` lists 22 cases. Your Verify Challan page must return the expected result for each: `GENUINE_PAID`, `INVALID_CODE`, `UNPAID`, `REJECTED`, `NOT_FOUND`.
- Paying an already paid challan, or clicking Pay twice, must not create a second payment.

**Date sheet**
- Final exams are scheduled 10 to 15 May 2027 at 09:00 and 14:00.
- **Room clash:** `CSC241` and `CSC361` use room `LH-2` at the same time.
- **Student clash:** `CSC362` and `CSC365` (both semester 6) share the same date and time.
- All other entries are clash free. Publishing should be blocked or warned until the admin resolves the clashes.

**Online exams** (`online_exams.json`; `opensInMinutes` and `closesInMinutes` are offsets from the moment you run the seed script)
- `CSC361` Web Engineering Quiz: **open** when seeded. Use it for the live demo.
- `CSC362` AI Quiz: opens tomorrow. Starting it now must be rejected.
- `CSC241` Data Structures Quiz: window already ended. Starting it must be rejected.
- `correctIndex` is the answer key. It must **never** be sent to the browser before submission.

**Results and CGPA**
- `results_history` rows are already published. Your Results module should combine them with new published exam marks.
- CGPA = sum(grade points x credit hours) / sum(credit hours). Check your output against `expected_cgpa`.

## Loading the data

For MongoDB, convert references in your seed script, for example:

```bash
mongoimport --db universitychaos --collection courses --jsonArray --file data/courses.json
```

Import `users` through your own script so passwords get hashed. Look up users by `rollNumber` and courses by `code` when you create `registrations`, `challans` and `results`.

## Rules

- Do not invent extra "answer" data to pass the checks. The expected results above come from this data.
- Keep the dataset local. No real student data may be added.
