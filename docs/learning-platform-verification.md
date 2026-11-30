# Learning platform verification — 30 November 2026

## Local validation

- Full Vitest suite: **246 passed in 22 files**.
- TypeScript validation: passed.
- Optimized Next.js build: passed.
- Browser: English student password login, privacy choice, five-step onboarding,
  persisted preferences, Arabic preference editing, instructor login and Arabic
  assignment creation/publication, approved-bank assessment creation, student
  delivery/answer/finish, persisted **100/100** formative result, advisor login and
  correctly pre-populated course/review/publication grants.
- Browser assessment and assignment tests used a separate synthetic local
  database. Existing hosted courses and uploaded files were not deleted or
  re-uploaded.
- Automated integration tests cover unknown/wrong credentials, origin checks,
  atomic login limiting, old demo-session rejection (including a real account ID),
  owner and tenant isolation, password changes/session revocation, scoped grants,
  private submissions, schedules, grading limits, approved question delivery,
  resumable assessments, server scoring, mastery updates, personal RAG preferences
  and IDs, reading completion, stale evidence exclusion, protected exams and the
  reset/in-flight-generation race.

The full automated Playwright browser suite was not run for this release; browser
flows above were exercised through the connected browser. Deterministic model
fixtures in automated tests are not reported as live Gemini verification.

## Hosted preservation baseline

Before release, the existing instructor workspace contained **7 courses**.
A private, ignored baseline records existing material identities for comparison
after deployment. No credentials or recovery code are included in this document.

## Hosted checks after account provisioning

The account release `aea066d` was deployed to the personal Vercel project and the
public domain `notch-personal.vercel.app`.

- All three requested password accounts authenticated with their correct roles and
  the same pre-existing knowledge workspace.
- All **7 course identities** and **33 material identities** matched the private
  pre-release baseline. No re-upload or course deletion was needed.
- The advisor could access all 7 courses and the account directory contained the
  three real accounts.
- The student's assessment setup remained pending and their practice record
  contained **0 attempts**. Verification did not choose the student's preferences
  or invent mastery.
- Live tutor verification under the instructor account returned an answer from
  **Gemini 3.5 Flash Lite**, with **1 generation call and 2 source citations**.
  This was a real provider response, separately from deterministic unit fixtures.
- Temporary API verification sessions were signed out. One-time provisioning
  credentials were retired from the project's current environment configuration;
  subsequent Production builds have the migration/provisioning switch disabled.

The final authorization refinement also requires platform consent and completed
student setup inside the server's tutor/practice authorization boundary, including
direct API calls. An automated regression check covers the setup requirement.
The refinement was also confirmed on the public domain: an unconfigured student
tutor request returned **409 / ONBOARDING_REQUIRED** without choosing preferences
or recording a practice attempt. Instructor browser verification displayed the
existing seven-course selector and the university tree's three majors.

The remaining product limitations are listed in [learning-platform.md](learning-platform.md).
