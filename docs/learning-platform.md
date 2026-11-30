# Notch learning platform

The existing published knowledge workspace is retained. This release adds personal
accounts and learner-owned activity; it does not seed fake progress for new students
or replace uploaded ML, NN, Math or AI material.

## Identity and data model

- `users`, `memberships`, `course_access`: identity, university role, per-course access.
- `login_accounts`: server-only normalized email directory and salted scrypt hashes
  using Better Auth's password implementation. No public registration or role picker.
- `auth_sessions`: revocable, signed HttpOnly/Secure/SameSite cookies, with an
  explicit password-authentication provenance. Legacy demo sessions cannot become
  real account sessions, including during an overlapping old/new deployment.
- `login_limits`: atomic database limits, shared by application instances; generic
  credential errors and a dummy password verification for unknown accounts.
- `learner_profiles`: one private logical profile per student, editable preferences,
  onboarding timestamp, and reset generation. Separate physical databases per
  student are unnecessary: tenant RLS plus owner authorization isolates their data.
- Existing `records` retain versioned formative attempts, concept states, personal
  content, submissions, course activities, messages and completion. New portal
  payloads are validated on the server. Source evidence and canonical concepts use
  the existing knowledge tables and immutable graph releases.

Account changes require the current password and revoke every active session.
Advisor grants require password reauthentication; instructors cannot grant roles.
Initial account provisioning is a trusted release operation, never a public API.
Re-running it preserves changed credentials and learning records.

## Student journey

The student's first screen now asks which university courses to study. Machine
Learning is offered as the starting choice for the existing account, and the
student may add other courses. The choice is stored privately and limits the
courses shown and opened for that student; it does not delete earlier course
progress or override an advisor's revoked access. The student can change the
selection later from My courses. The three internal graph test courses stay
available to staff but are omitted from student enrollment. Next come three
short learning-preference questions: goal, explanation form and language.
The student can adjust pace and help approach later in Preferences. Platform
consent is collected before tutoring or practice. These choices remain editable,
are not scientific classifications of learning style, and do not award mastery.
Account-mode tutoring and practice also enforce platform consent and completed
setup on the server, so direct requests cannot bypass the first-login journey.

The library uses published canonical concepts. Each generated explanation has its
own ID, owner, course, concept IDs, exact evidence IDs, model response and profile
generation. Retrieval uses approved, permitted course evidence; the existing
Gemini integration, citation validation, exam restrictions, budget and abstention
rules remain in force. No additional Gemini key is required. Saved explanations
whose evidence is no longer current, published or permitted are excluded.

Explanation form uses the student's saved choice. Depth and prerequisite recall
use application-derived practice status and help signals. Chat frequency indicates
where help is needed; it does not itself increase or lower mastery. Question
families, assistance and instructor moderation govern mastery separately from
coursework grades. Reading completion is tracked separately as well.

The tutor restores the student's own conversation, can start a new conversation,
and can reopen history. The current view loads the latest 100 turns per course;
older turns remain in the database. Instructor/advisor views do not expose private
chat transcripts. Existing content-gap and answer-review mechanisms retain their
separate, authorized review behavior.

## Course and advisor tools

| Workflow                                              | Persistence and behavior                                                                                                                                                                                |
| ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Upload, extraction, tree review, external concepts    | Instructor uploads PDFs from Course content; extraction and relationship checks start automatically, with one review before publication. Existing files and results remain available                    |
| Question generation, review and approval              | Existing evidence-grounded bank and review editor                                                                                                                                                       |
| Assignments and announcements                         | Draft, scheduled, published, closed, archived; edits and draft duplication                                                                                                                              |
| Assessments                                           | Instructor selects approved bank items; private resumable deliveries; answers enter the existing mastery engine; objective items score on the server; open/critique responses require instructor review |
| Submissions and grades                                | Student drafts/final responses, teacher feedback and validated marks; submitted instruction/marks snapshot preserved across later assignment edits                                                      |
| Labs and extra material                               | Published course instructions and readings; downloadable study text                                                                                                                                     |
| Calendar and attendance                               | Month navigation, dated course events and per-student attendance                                                                                                                                        |
| Communication                                         | Persisted in-app student nudges, read status, scoped recipient checks                                                                                                                                   |
| Class analytics, interventions, readiness and reports | Existing database-derived dashboards, evidence thresholds and export paths                                                                                                                              |
| University tree                                       | Advisor can browse all university courses and source concepts                                                                                                                                           |
| Account administration                                | Advisor creates accounts and grants/revokes course access and instructor review/publication permissions; new non-advisor accounts initially have no course grants                                       |

The production roster uses real login accounts; historical synthetic test students
are preserved but excluded from the new account-mode roster. Students can choose
available courses themselves. An advisor-revoked course stays unavailable.

## Reset contract

Only a student can reset their own learning, with typed `RESET` confirmation.
The operation resets preferences/onboarding, progress, private tutor turns,
formative attempts/state and adaptive explanations across courses. It preserves
account identity, consent, university structure, uploads, graph releases, published
course activities, submissions, attendance and grades. Protected exams prevent a
reset. Membership locking plus a profile generation check prevents a model response
already in flight from restoring old content after reset. The old destructive
workspace reset is disabled in account mode.

## Explicit limits

- Coursework assessments are formative course assessments, not an external
  registrar, high-stakes invigilation system or automatic SIS grade publication.
- Notifications are inside Notch. Outbound email delivery, email verification and
  self-service forgotten-password emails are not configured.
- Current history UI loads 100 recent tutor turns per course; full-history paging
  is not yet exposed.
- The existing upload pipeline remains PDF and slide-picture based. Native legacy
  `.ppt`/`.pptx` conversion and the demo's advertised 50 MB upload are not added by
  this release; export slides to PDF for the supported ingestion flow.
- This is an implementation of the core learning and administrative workflows,
  not a claim that every optional control in the separate frontend demo has
  reached feature parity. Instructor profile photos, notification-channel settings
  and a natural-language staff analytics assistant remain follow-up work.

## Release safety

Apply migrations 011 and 012 additively to the existing data branch. Provision the
three requested accounts via a one-time sensitive `INITIAL_ACCOUNT_SETUP` value
and `RUN_ACCOUNT_MIGRATIONS=1`. Never commit that value. Set `ACCOUNT_LOGIN=1` and
`DEMO_MODE=false`. Remove the bootstrap secret after provisioning, then redeploy
without it. Keep the stable Production database connection and session secret.
Future account releases never require re-uploading existing course files.
