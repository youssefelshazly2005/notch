# Personal deployment

- GitHub repository: `youssefelshazly2005/notch`.
- Vercel project: `notch-personal` in the owner's personal scope.
- Production branch tracking: `codex/course-connections`.
- Public application domain: `notch-personal.vercel.app`.

## Preserve the uploaded data

The existing courses, PDFs, reviews and published graphs live in Neon project
`weathered-wind-98637842`, branch `br-broad-king-bjmurv0f`
(`preview/codex/course-connections`), compute `ep-curly-paper-bjg8awln`.
This branch is the default branch and has no expiration. Do not reset, delete,
or replace it during deployment, and do not delete its associated Vercel Preview
deployment while the database integration still manages that branch.

Production has a separate secret `DATABASE_URL` pointing to this existing
compute. The Neon project's original `main` branch does not contain the app's
schema or uploads. The automatic Neon connection and deployment actions are
scoped to **Preview only** so a Production redeploy cannot overwrite its stable
connection with the original empty branch's credentials.

Production requires `DEMO_MODE=true`, `TILWA_ENV=pilot`,
`PILOT_ACCESS_MODE=invite-only`, a private `SESSION_SECRET`, and the existing
Gemini secret/model configuration. Keep all credential values in Vercel secrets.
Do not store workspace recovery codes or connection strings in this repository.

## Verify a release

After pushing the tracked branch, verify that Vercel builds a Production
deployment, that the public domain resolves to its exact commit, and that
Instructor recovery opens the existing ML, NN, Math and AI courses and saved
build results. Test the public domain, not only a Preview URL. Recovery links
contain a private fragment credential and grant access to the shared workspace;
a plain URL in a new browser does not select that workspace automatically.
