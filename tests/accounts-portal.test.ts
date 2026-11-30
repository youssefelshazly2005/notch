import { beforeAll, afterAll, describe, it, expect } from "vitest";
import { randomUUID } from "node:crypto";
import { db } from "../src/server/db";
import { migrateDatabase } from "../src/server/migrate";
import { createWorkspace } from "../src/server/seed";
import {
  provisionAccounts,
  signIn,
  updateAccount,
  consumeLoginLimit,
} from "../src/server/accounts";
import {
  createSession,
  requireAuth,
  authorizeCourse,
  SESSION_COOKIE,
  type AuthContext,
} from "../src/server/auth";
import { POST as demoLogin } from "../src/app/api/auth/demo/route";
import { POST as askTutor } from "../src/app/api/tutor/route";
import {
  learnerProfile,
  saveLearnerProfile,
  resetLearner,
  savePersonalContent,
} from "../src/server/learner-profile";
import { portalAction, portalData } from "../src/server/portal";
import { learningLibrary } from "../src/server/learning-content";
import { learningAction } from "../src/server/learning";
import { catalog } from "../src/server/catalog";
import { enrollmentOptions, selectEnrollment } from "../src/server/enrollment";
import { startAssessment, finishAssessment } from "../src/server/assessments";
let student: AuthContext,
  other: AuthContext,
  instructor: AuthContext,
  advisor: AuthContext,
  foreign: AuthContext;
const pass = `Test-only-${randomUUID()}`;
const prefs = {
  goal: "apply",
  presentation: "example",
  pace: "short-sessions",
  help: "guided",
  lessonLanguage: "mixed",
  uiLanguage: "en",
};
const req = (email: string, password = pass) =>
  new Request("https://test.notch/api/auth/login", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      origin: "https://test.notch",
    },
    body: JSON.stringify({ email, password }),
  });
beforeAll(async () => {
  process.env.LOCAL_DATABASE = "1";
  process.env.LOCAL_DATABASE_PATH = "memory://";
  process.env.DEMO_MODE = "true";
  process.env.SESSION_SECRET =
    "test-only-session-secret-with-more-than-32-characters";
  const a = await migrateDatabase().then(() => createWorkspace()),
    b = await createWorkspace();
  const accounts = [
    { email: "student@test.example", role: "student" },
    { email: "other@test.example", role: "student" },
    { email: "instructor@test.example", role: "instructor" },
    { email: "advisor@test.example", role: "advisor" },
  ];
  await provisionAccounts({
    tenantId: a.tenantId,
    accounts: accounts.map((x) => ({ ...x, password: pass, name: x.role })),
  });
  const rows = (
    await db.query<{ email: string; user_id: string }>(
      "SELECT email,user_id FROM login_accounts",
    )
  ).rows;
  const ctx = (email: string, role: AuthContext["role"]): AuthContext => ({
    tenantId: a.tenantId,
    userId: rows.find((r) => r.email === email)!.user_id,
    role,
    courseId: "CET351",
    locale: "en",
  });
  student = ctx(accounts[0].email, "student");
  other = ctx(accounts[1].email, "student");
  instructor = ctx(accounts[2].email, "instructor");
  advisor = ctx(accounts[3].email, "advisor");
  foreign = { ...student, tenantId: b.tenantId, userId: b.users.student };
  for (const c of [student, other])
    await db
      .tenant(c.tenantId)
      .query(
        "INSERT INTO records(tenant_id,id,kind,course_id,owner_id,data) VALUES($1,$2,'consent',$3,$4,'{\"platform\":true,\"research\":false}')",
        [c.tenantId, `consent:${c.userId}`, c.courseId, c.userId],
      );
  process.env.ACCOUNT_LOGIN = "1";
}, 60000);
afterAll(async () => {
  delete process.env.ACCOUNT_LOGIN;
  await db.close();
});
describe("real account boundaries", () => {
  it("signs in case-insensitively with revocable server sessions and no caller-selected role", async () => {
    const { token } = await signIn(req("STUDENT@TEST.EXAMPLE"));
    const ctx = await requireAuth(
      new Request("https://test.notch/", {
        headers: { cookie: `${SESSION_COOKIE}=${token}`, "x-role": "advisor" },
      }),
    );
    expect(ctx.role).toBe("student");
    expect(ctx.userId).toBe(student.userId);
  });
  it("stores only salted hashes and keeps them on repeated provisioning", async () => {
    const first = (
      await db.query<{ password_hash: string }>(
        "SELECT password_hash FROM login_accounts WHERE email='student@test.example'",
      )
    ).rows[0].password_hash;
    expect(first).not.toContain(pass);
    expect(first.length).toBeGreaterThan(80);
    await provisionAccounts({
      tenantId: student.tenantId,
      accounts: [
        {
          email: "student@test.example",
          role: "student",
          name: "Student",
          password: `Another-${randomUUID()}`,
        },
      ],
    });
    expect(
      (
        await db.query<{ password_hash: string }>(
          "SELECT password_hash FROM login_accounts WHERE email='student@test.example'",
        )
      ).rows[0].password_hash,
    ).toBe(first);
  });
  it("returns the same error for unknown accounts and wrong passwords", async () => {
    await expect(signIn(req("nobody@test.example"))).rejects.toMatchObject({
      code: "INVALID_CREDENTIALS",
    });
    await expect(
      signIn(req("student@test.example", "incorrect")),
    ).rejects.toMatchObject({ code: "INVALID_CREDENTIALS" });
  });
  it("blocks cross-site login and demo role escalation in account mode", async () => {
    await expect(
      signIn(
        new Request("https://test.notch/api/auth/login", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            origin: "https://hostile.example",
          },
          body: "{}",
        }),
      ),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    const response = await demoLogin(
      new Request("https://test.notch/api/auth/demo", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ role: "advisor" }),
      }),
    );
    expect(response.status).toBe(403);
  });
  it("rejects pre-existing demo sessions once accounts are enabled", async () => {
    const token = await createSession(foreign.tenantId, foreign.userId);
    await expect(
      requireAuth(
        new Request("https://test.notch/", {
          headers: { cookie: `${SESSION_COOKIE}=${token}` },
        }),
      ),
    ).rejects.toMatchObject({ code: "UNAUTHORIZED" });
  });
  it("rejects a legacy role-picker session even if it names a real account", async () => {
    const token = await createSession(student.tenantId, student.userId);
    await expect(
      requireAuth(
        new Request("https://test.notch/", {
          headers: { cookie: `${SESSION_COOKIE}=${token}` },
        }),
      ),
    ).rejects.toMatchObject({ code: "UNAUTHORIZED" });
  });
  it("counts login limits atomically across concurrent attempts", async () => {
    const bucket = randomUUID();
    const results = await Promise.allSettled(
      Array.from({ length: 9 }, () => consumeLoginLimit(bucket, 4)),
    );
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(4);
    expect(results.filter((r) => r.status === "rejected")).toHaveLength(5);
  });
});
describe("private adaptive profiles and non-destructive Reset", () => {
  it("enforces initial setup at the server before tutoring or assessment", async () => {
    await expect(learningLibrary(student)).rejects.toMatchObject({
      code: "ONBOARDING_REQUIRED",
    });
    await expect(
      learningAction(student, { action: "select-practice" }),
    ).rejects.toMatchObject({ code: "ONBOARDING_REQUIRED" });
  });
  it("persists an abstaining tutor turn privately as well as successful answers", async () => {
    await saveLearnerProfile(student, prefs);
    const token = await createSession(
      student.tenantId,
      student.userId,
      "password",
    );
    const response = await askTutor(
      new Request("https://test.notch/api/tutor", {
        method: "POST",
        headers: {
          cookie: `${SESSION_COOKIE}=${token}`,
          "content-type": "application/json",
          origin: "https://test.notch",
        },
        body: JSON.stringify({
          question: "Tell me the latest football scores.",
          language: "en",
        }),
      }),
    );
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.memoryId).toBeTruthy();
    const saved = (
      await db
        .tenant(student.tenantId)
        .query<{ owner_id: string; data: any }>(
          "SELECT owner_id,data FROM records WHERE tenant_id=$1 AND id=$2 AND kind='tutor_memory'",
          [student.tenantId, body.memoryId],
        )
    ).rows[0];
    expect(saved.owner_id).toBe(student.userId);
    expect(saved.data.question).toContain("football");
    expect(saved.data.disposition).toBe("out_of_scope");
  });
  it("persists editable onboarding per learner across courses, without awarding mastery", async () => {
    await saveLearnerProfile(student, prefs);
    expect((await learnerProfile(student)).preferences).toMatchObject(prefs);
    expect((await learnerProfile(other)).onboarded).toBe(false);
    expect(
      (
        await db
          .tenant(student.tenantId)
          .query(
            "SELECT 1 FROM records WHERE tenant_id=$1 AND owner_id=$2 AND kind='state'",
            [student.tenantId, student.userId],
          )
      ).rows,
    ).toHaveLength(0);
    await saveLearnerProfile(student, { ...prefs, goal: "exam" });
    expect((await learnerProfile(student)).preferences.goal).toBe("exam");
  });
  it("rejects invalid preferences and non-student reset requests", async () => {
    await expect(
      saveLearnerProfile(student, { ...prefs, goal: "invented" }),
    ).rejects.toBeTruthy();
    await expect(
      resetLearner(instructor, { confirm: "RESET" }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(
      resetLearner(student, { confirm: "yes" }),
    ).rejects.toBeTruthy();
  });
  it("keeps other learners, uploads, courses, tree, submissions and official work", async () => {
    for (const c of [student, other])
      for (const kind of ["progress", "tutor_memory", "submission"])
        await db
          .tenant(c.tenantId)
          .query(
            "INSERT INTO records(tenant_id,id,kind,course_id,owner_id,data) VALUES($1,$2,$3,$4,$5,'{}')",
            [c.tenantId, `${kind}:${c.userId}`, kind, c.courseId, c.userId],
          );
    const count = async (kind: string) =>
      (
        await db
          .tenant(student.tenantId)
          .query<{ n: string }>(
            "SELECT count(*) AS n FROM records WHERE tenant_id=$1 AND kind=$2",
            [student.tenantId, kind],
          )
      ).rows[0].n;
    const before = await count("course");
    await resetLearner(student, { confirm: "RESET" });
    expect((await learnerProfile(student)).onboarded).toBe(false);
    expect(await count("course")).toBe(before);
    expect(
      (
        await db
          .tenant(student.tenantId)
          .query(
            "SELECT kind FROM records WHERE tenant_id=$1 AND owner_id=$2 AND kind<>'consent'",
            [student.tenantId, student.userId],
          )
      ).rows,
    ).toEqual([{ kind: "submission" }]);
    expect(
      (
        await db
          .tenant(other.tenantId)
          .query(
            "SELECT kind FROM records WHERE tenant_id=$1 AND owner_id=$2 AND kind='tutor_memory'",
            [other.tenantId, other.userId],
          )
      ).rows,
    ).toHaveLength(1);
  });
  it("prevents an old in-flight model response from resurrecting reset content", async () => {
    const version = (await learnerProfile(student)).version;
    await resetLearner(student, { confirm: "RESET" });
    await expect(
      savePersonalContent(
        student,
        randomUUID(),
        "tutor_memory",
        { answer: "old" },
        version,
      ),
    ).rejects.toMatchObject({ code: "LEARNING_RESET" });
    await expect(learningLibrary(student)).rejects.toMatchObject({
      code: "ONBOARDING_REQUIRED",
    });
  });
  it("blocks reset during a protected exam", async () => {
    const id = randomUUID();
    await db
      .tenant(student.tenantId)
      .query(
        "INSERT INTO exam_sessions(tenant_id,id,user_id,course_id) VALUES($1,$2,$3,$4)",
        [student.tenantId, id, student.userId, student.courseId],
      );
    await expect(
      resetLearner(student, { confirm: "RESET" }),
    ).rejects.toMatchObject({ code: "EXAM_PROTECTED" });
    await db
      .tenant(student.tenantId)
      .query("DELETE FROM exam_sessions WHERE tenant_id=$1 AND id=$2", [
        student.tenantId,
        id,
      ]);
  });
});
describe("coursework, privacy and access", () => {
  let assignment: string, submission: string;
  it("keeps drafts private, publishes an activity, and rejects learner authoring", async () => {
    const a = {
      action: "save",
      kind: "assignment",
      title: "Explain model evaluation",
      body: "Explain evaluation with an evidence-supported example.",
      status: "draft",
      maxMarks: 20,
    };
    assignment = (await portalAction(instructor, a)).id!;
    expect(
      (await portalData(student)).rows.some((r) => r.id === assignment),
    ).toBe(false);
    await expect(portalAction(student, a)).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    await portalAction(instructor, {
      ...a,
      id: assignment,
      status: "published",
    });
    expect(
      (await portalData(student)).rows.some((r) => r.id === assignment),
    ).toBe(true);
  });
  it("preserves private drafts, final submissions and validates grading", async () => {
    await portalAction(student, {
      action: "submit",
      id: assignment,
      text: "My own response",
      draft: true,
    });
    expect(
      (await portalData(other)).rows.some(
        (r) => r.data.text === "My own response",
      ),
    ).toBe(false);
    submission = (await portalData(student)).rows.find(
      (r) => r.kind === "submission" && r.data.assignmentId === assignment,
    )!.id;
    await expect(
      portalAction(instructor, {
        action: "grade",
        id: submission,
        score: 10,
        feedback: "Review evidence",
      }),
    ).rejects.toMatchObject({ code: "INVALID_INPUT" });
    await portalAction(student, {
      action: "submit",
      id: assignment,
      text: "My completed response",
      draft: false,
    });
    await expect(
      portalAction(instructor, {
        action: "grade",
        id: submission,
        score: 21,
        feedback: "Review evidence",
      }),
    ).rejects.toMatchObject({ code: "INVALID_INPUT" });
    await portalAction(instructor, {
      action: "grade",
      id: submission,
      score: 16,
      feedback: "Clear reasoning",
    });
    expect(
      (await portalData(student)).rows.find((r) => r.id === submission)?.data
        .score,
    ).toBe(16);
    await expect(
      portalAction(other, {
        action: "grade",
        id: submission,
        score: 20,
        feedback: "Override",
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
  it("delivers in-app nudges only to the intended student", async () => {
    await portalAction(advisor, {
      action: "message",
      studentId: student.userId,
      body: "Try a worked example next.",
    });
    const own = (await portalData(student)).rows.find(
      (r) => r.kind === "message",
    );
    expect(own?.data.body).toContain("worked example");
    expect((await portalData(other)).rows.some((r) => r.id === own?.id)).toBe(
      false,
    );
    await expect(
      portalAction(other, { action: "read", id: own!.id }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await portalAction(student, { action: "read", id: own!.id });
  });
  it("rejects cross-tenant IDs and unapproved assessment questions", async () => {
    await expect(
      portalAction(foreign, {
        action: "submit",
        id: assignment,
        text: "Foreign response",
        draft: false,
      }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(
      portalAction(instructor, {
        action: "save",
        kind: "assessment",
        title: "Assessment",
        body: "Answer the questions",
        status: "published",
        itemIds: ["nonexistent"],
      }),
    ).rejects.toMatchObject({ code: "INVALID_INPUT" });
  });
  it("honors schedules and closes late submissions", async () => {
    const a = {
      action: "save",
      kind: "assignment",
      title: "Future assignment",
      body: "Read approved course sources",
      status: "scheduled",
      publishAt: new Date(Date.now() + 3600000).toISOString(),
    };
    const future = (await portalAction(instructor, a)).id!;
    expect((await portalData(student)).rows.some((r) => r.id === future)).toBe(
      false,
    );
    await expect(
      portalAction(student, {
        action: "submit",
        id: future,
        text: "Too early",
        draft: false,
      }),
    ).rejects.toMatchObject({ code: "COURSEWORK_CLOSED" });
  });
  it("requires advisor authority and password reauthentication for grants", async () => {
    const a = {
      action: "grant",
      userId: other.userId,
      courseId: other.courseId,
      active: false,
      canReview: false,
      canPublish: false,
      currentPassword: pass,
    };
    await expect(portalAction(instructor, a)).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    await portalAction(advisor, a);
    await expect(portalData(other)).rejects.toMatchObject({
      code: "COURSE_FORBIDDEN",
    });
    await portalAction(advisor, { ...a, active: true });
  });
  it("resumes approved bank assessments, withholds keys, and scores only owned recorded attempts", async () => {
    await saveLearnerProfile(student, prefs);
    await saveLearnerProfile(other, prefs);
    const item = (
      await db
        .tenant(student.tenantId)
        .query<{ id: string; data: any }>(
          "SELECT id,data FROM records WHERE tenant_id=$1 AND course_id=$2 AND kind='item' AND data->>'approved'='true' AND data->>'kind'='choice' AND COALESCE(data->>'protected','false')='false' LIMIT 1",
          [student.tenantId, student.courseId],
        )
    ).rows[0];
    const { id } = await portalAction(instructor, {
      action: "save",
      kind: "assessment",
      title: "Approved bank check",
      body: "Answer the selected approved question.",
      status: "published",
      itemIds: [item.id],
      maxMarks: 20,
    });
    const run = await startAssessment(student, id!);
    expect(run.items).toHaveLength(1);
    expect(run.items[0].item.data.key).toBeUndefined();
    expect(run.items[0].item.data.rubric).toBeUndefined();
    await expect(finishAssessment(student, id!)).rejects.toMatchObject({
      code: "INVALID_INPUT",
    });
    await expect(
      learningAction(other, {
        action: "attempt",
        deliveryId: run.items[0].deliveryId,
        answer: item.data.key,
        idempotencyKey: "other-assessment-attempt",
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await learningAction(student, {
      action: "attempt",
      deliveryId: run.items[0].deliveryId,
      answer: item.data.key,
      idempotencyKey: "owned-assessment-attempt",
      elapsedMs: 15000,
    });
    const resumed = await startAssessment(student, id!);
    expect(resumed.items[0].deliveryId).toBe(run.items[0].deliveryId);
    expect(resumed.items[0].attempt).toBeTruthy();
    await finishAssessment(student, id!);
    const result = (await portalData(student)).rows.find(
      (r) => r.kind === "submission" && r.data.assignmentId === id,
    );
    expect(result?.data.score).toBe(20);
    expect(result?.data.attemptIds).toHaveLength(1);
    expect(
      (
        await db
          .tenant(student.tenantId)
          .query(
            "SELECT 1 FROM records WHERE tenant_id=$1 AND owner_id=$2 AND kind='state'",
            [student.tenantId, student.userId],
          )
      ).rows.length,
    ).toBeGreaterThan(0);
    await expect(startAssessment(student, id!)).rejects.toMatchObject({
      code: "COURSEWORK_CLOSED",
    });
  });
  it("changes account details with current password and revokes all sessions", async () => {
    const token = await createSession(other.tenantId, other.userId, "password");
    await expect(
      updateAccount(other, {
        name: "Another student",
        email: "other@test.example",
        currentPassword: "wrong",
      }),
    ).rejects.toMatchObject({ code: "INVALID_CREDENTIALS" });
    await updateAccount(other, {
      name: "Another student",
      email: "other@test.example",
      currentPassword: pass,
      newPassword: `New-${randomUUID()}`,
    });
    await expect(
      requireAuth(
        new Request("https://test.notch", {
          headers: { cookie: `${SESSION_COOKIE}=${token}` },
        }),
      ),
    ).rejects.toMatchObject({ code: "UNAUTHORIZED" });
  });
});
describe("student course selection", () => {
  it("saves a first choice, scopes access and respects advisor revocation", async () => {
    const extra = `TEST${randomUUID().slice(0, 6)}`;
    await db
      .tenant(student.tenantId)
      .query(
        "INSERT INTO records(tenant_id,id,kind,course_id,data) VALUES($1,$2,'course',$2,$3::jsonb)",
        [
          student.tenantId,
          extra,
          JSON.stringify({
            code: extra,
            title: { ar: "مقرر إضافي", en: "Extra course" },
          }),
        ],
      );
    await db
      .tenant(student.tenantId)
      .query(
        "INSERT INTO records(tenant_id,id,kind,course_id,data) VALUES($1,'AI-REV','course','AI-REV',$2::jsonb)",
        [
          student.tenantId,
          JSON.stringify({
            code: "AI-REV",
            title: { ar: "اختبار", en: "Internal test" },
          }),
        ],
      );
    const available = await enrollmentOptions(student);
    expect(available.courses.map((c) => c.id)).toContain("CET351");
    expect(available.courses.map((c) => c.id)).toContain(extra);
    expect(available.courses.map((c) => c.id)).not.toContain("AI-REV");
    expect(available.completed).toBe(false);
    await expect(
      selectEnrollment(instructor, { courseIds: [extra] }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(
      selectEnrollment(student, { courseIds: ["missing"] }),
    ).rejects.toMatchObject({ code: "COURSE_FORBIDDEN" });
    await expect(
      selectEnrollment(student, { courseIds: ["AI-REV"] }),
    ).rejects.toMatchObject({ code: "COURSE_FORBIDDEN" });
    await selectEnrollment(student, { courseIds: [extra] });
    expect((await enrollmentOptions(student)).selectedCourseIds).toEqual([
      extra,
    ]);
    expect((await catalog(student)).courses.map((c) => c.id)).toEqual([extra]);
    await expect(authorizeCourse(student, "CET351")).rejects.toMatchObject({
      code: "COURSE_FORBIDDEN",
    });
    const token = await createSession(
      student.tenantId,
      student.userId,
      "password",
    );
    const active = await requireAuth(
      new Request("https://test.notch/", {
        headers: { cookie: `${SESSION_COOKIE}=${token}` },
      }),
    );
    expect(active.courseId).toBe(extra);
    await db
      .tenant(student.tenantId)
      .query(
        "UPDATE course_access SET active=false WHERE tenant_id=$1 AND user_id=$2 AND course_id=$3",
        [student.tenantId, student.userId, extra],
      );
    await expect(
      selectEnrollment(student, { courseIds: [extra] }),
    ).rejects.toMatchObject({ code: "COURSE_FORBIDDEN" });
  });
});
