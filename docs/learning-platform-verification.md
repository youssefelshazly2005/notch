# Learning platform verification — 30 November 2026

## Local validation

- Full Vitest suite: **245 passed in 22 files**.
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

Hosted account, data-preservation and Gemini results are recorded after deployment.
The remaining product limitations are listed in [learning-platform.md](learning-platform.md).
