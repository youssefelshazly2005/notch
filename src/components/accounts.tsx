"use client";
import { useEffect, useState, type FormEvent } from "react";
import {
  ArrowRight,
  BookOpen,
  Check,
  Compass,
  LockKeyhole,
  RotateCcw,
  Sparkles,
} from "lucide-react";
import { Box, Button, request, type Translate } from "./Workspace";
type Lang = "ar" | "en";
export function CourseEnrollment({
  lang,
  t,
  current,
  done,
  onError,
  editing = false,
}: {
  lang: Lang;
  t: Translate;
  current?: string;
  done: () => Promise<unknown> | void;
  onError: (message: string) => void;
  editing?: boolean;
}) {
  const [courses, C] = useState<
    { id: string; code: string; title: { ar: string; en: string } }[]
  >([]);
  const [selected, S] = useState<string[]>([]);
  const [busy, B] = useState(false);
  const [loading, L] = useState(true);
  useEffect(() => {
    let active = true;
    request("/api/enrollment", undefined, lang)
      .then((result) => {
        if (!active) return;
        C(result.courses);
        const initial = result.completed
          ? result.selectedCourseIds.filter((id: string) =>
              result.courses.some((c: { id: string }) => c.id === id),
            )
          : result.courses.some((c: { id: string }) => c.id === current)
            ? [current]
            : [];
        S(initial);
      })
      .catch((error) => active && onError(error.message))
      .finally(() => active && L(false));
    return () => {
      active = false;
    };
  }, [current]);
  const save = async () => {
    B(true);
    try {
      await request("/api/enrollment", { courseIds: selected }, lang);
      await done();
    } catch (error) {
      onError((error as Error).message);
    } finally {
      B(false);
    }
  };
  return (
    <section className="assessment" aria-labelledby="course-enrollment-title">
      <div className="assessment-intro">
        <span className="sq mint">
          <BookOpen />
        </span>
        <span className="overline">{t("خطوتك الأولى", "Your first step")}</span>
        <h1 id="course-enrollment-title">
          {editing
            ? t("موادّي الدراسية", "My study courses")
            : t("اختار المواد اللي هتدرسها", "Choose your courses")}
        </h1>
        <p>
          {t(
            "ابدأ بمادة واحدة أو أكتر. تقدر تغيّر اختيارك بعدين من موادّي.",
            "Start with one or more courses. You can change this later in My courses.",
          )}
        </p>
      </div>
      <Box cls="assessment-card">
        {loading ? (
          <p role="status">{t("بنحمّل المواد…", "Loading courses…")}</p>
        ) : courses.length ? (
          <>
            <div className="choice-grid">
              {courses.map((course) => {
                const checked = selected.includes(course.id);
                return (
                  <button
                    key={course.id}
                    type="button"
                    aria-pressed={checked}
                    className={
                      checked ? "preference-choice chosen" : "preference-choice"
                    }
                    onClick={() =>
                      S((old) =>
                        checked
                          ? old.filter((id) => id !== course.id)
                          : [...old, course.id],
                      )
                    }
                  >
                    <span>
                      <strong>{course.title[lang] || course.code}</strong>
                      <small> {course.code}</small>
                    </span>
                    {checked && <Check size={18} />}
                  </button>
                );
              })}
            </div>
            <div className="actions">
              <span>
                {t(
                  `${selected.length} مادة مختارة`,
                  `${selected.length} selected`,
                )}
              </span>
              <Button
                primary
                disabled={busy || selected.length === 0}
                onClick={save}
              >
                {busy
                  ? t("جارٍ الحفظ…", "Saving…")
                  : editing
                    ? t("احفظ موادّي", "Save my courses")
                    : t("التالي: طريقة تعلّمي", "Next: how I learn")}
                <ArrowRight size={17} />
              </Button>
            </div>
          </>
        ) : (
          <p>
            {t(
              "مفيش مواد متاحة حاليًا. اطلب من المدرّس إضافة مقرر.",
              "No courses are available yet. Ask your instructor to add one.",
            )}
          </p>
        )}
      </Box>
    </section>
  );
}
export function AccountLogin({
  lang,
  t,
  done,
}: {
  lang: Lang;
  t: Translate;
  done: () => Promise<void>;
}) {
  const [email, E] = useState(""),
    [password, P] = useState(""),
    [busy, B] = useState(false),
    [error, X] = useState("");
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    B(true);
    X("");
    try {
      await request("/api/auth/login", { email, password }, lang);
      P("");
      await done();
    } catch (e) {
      X((e as Error).message);
    } finally {
      B(false);
    }
  };
  return (
    <div className="account-entry">
      <div className="entry-story">
        <span className="badge mint">
          <Sparkles size={15} />
          {t("رحلتك، بطريقتك", "Your learning, your way")}
        </span>
        <h2>
          {t(
            "ابدأ بفكرة. وابنِ عليها.",
            "Start with a spark. Build understanding.",
          )}
        </h2>
        <p>
          {t(
            "مصادرك الجامعية، مفاهيم مترابطة، ومساعد يفهم تقدّمك.",
            "Your course evidence, connected concepts, and a tutor that follows your progress.",
          )}
        </p>
        <div className="orbit-art" aria-hidden="true">
          <span>◉</span>
          <span>✦</span>
          <span>⌘</span>
        </div>
      </div>
      <Box>
        <span className="sq lavender">
          <LockKeyhole />
        </span>
        <h2>{t("أهلًا برجوعك", "Welcome back")}</h2>
        <p>
          {t(
            "سجّل بحساب الجامعة الخاص بك.",
            "Sign in to your personal learning space.",
          )}
        </p>
        <form onSubmit={submit} className="stack-form">
          <label>
            {t("البريد الإلكتروني", "Email")}
            <input
              type="email"
              required
              autoComplete="username"
              value={email}
              onChange={(e) => E(e.target.value)}
              dir="ltr"
              maxLength={254}
            />
          </label>
          <label>
            {t("كلمة المرور", "Password")}
            <input
              type="password"
              required
              autoComplete="current-password"
              value={password}
              onChange={(e) => P(e.target.value)}
              maxLength={128}
            />
          </label>
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          <Button primary type="submit" disabled={busy}>
            {busy ? t("جارٍ الدخول…", "Signing in…") : t("دخول", "Sign in")}
            <ArrowRight size={17} />
          </Button>
        </form>
        <small>
          {t(
            "الحسابات والصلاحيات يديرها المرشد الأكاديمي.",
            "Accounts and course access are managed by your advisor.",
          )}
        </small>
      </Box>
    </div>
  );
}
const questions = [
  {
    key: "goal",
    title: ["إيه هدفك دلوقتي؟", "What brings you here?"],
    description: [
      "هنستخدم هدفك عشان نقترح الخطوة المناسبة.",
      "Your goal helps us choose useful next steps.",
    ],
    options: [
      ["understand", "أفهم الأساسيات", "Understand the foundations"],
      ["exam", "أستعد لامتحان", "Prepare for an exam"],
      ["apply", "أطبّق في مشاريع", "Apply ideas in projects"],
      ["explore", "أستكشف وأربط المفاهيم", "Explore connected ideas"],
    ],
  },
  {
    key: "presentation",
    title: ["نبدأ الشرح بإيه؟", "How should an explanation begin?"],
    description: [
      "اختيار مبدئي، مش تصنيف ثابت ليك.",
      "A starting preference, never a fixed label.",
    ],
    options: [
      ["example", "مثال محلول", "A worked example"],
      ["steps", "خطوات واضحة", "Clear steps"],
      ["analogy", "تشبيه بسيط", "A familiar analogy"],
      ["short", "ملخص سريع", "A concise overview"],
      ["detailed", "شرح متعمق", "An in-depth explanation"],
      ["real-world", "تطبيق واقعي", "A real-world use"],
    ],
  },
  {
    key: "pace",
    title: ["أنسب إيقاع ليك؟", "Find your rhythm"],
    description: [
      "تقدر تغيّر الإيقاع في أي وقت.",
      "You can change your rhythm anytime.",
    ],
    options: [
      ["short-sessions", "جلسات قصيرة", "Small, focused sessions"],
      ["deep-focus", "وقت للتعمّق", "Time for deep focus"],
      ["flexible", "حسب وقتي", "Keep it flexible"],
    ],
  },
  {
    key: "help",
    title: ["لو وقفت عند نقطة؟", "When you get stuck…"],
    description: [
      "المساعد هيراعي تفضيلك مع قواعد المدرّس.",
      "The tutor follows your preference within the instructor's guidance rules.",
    ],
    options: [
      ["hints", "اديني تلميح الأول", "Start with a hint"],
      ["guided", "امشي معايا خطوة خطوة", "Guide me step by step"],
      ["example", "ورّيني مثال مشابه", "Show a similar example"],
    ],
  },
  {
    key: "lessonLanguage",
    title: ["لغة الشرح؟", "Your explanation language"],
    description: [
      "المصطلحات العلمية بتفضل دقيقة في كل اللغات.",
      "Technical terms stay precise in every language.",
    ],
    options: [
      ["ar", "العربية", "Arabic"],
      ["en", "الإنجليزية", "English"],
      ["mixed", "عربي مع مصطلحات إنجليزي", "Arabic with English terms"],
    ],
  },
] as const;
export function LearningAssessment({
  lang,
  t,
  initial,
  done,
  onError,
  editing = false,
}: {
  lang: Lang;
  t: Translate;
  initial?: any;
  done: () => Promise<unknown>;
  onError: (s: string) => void;
  editing?: boolean;
}) {
  const [step, S] = useState(0),
    [values, V] = useState<Record<string, string>>(initial ?? {}),
    [busy, B] = useState(false);
  const activeQuestions = editing
    ? questions
    : questions.filter((q) =>
        ["goal", "presentation", "lessonLanguage"].includes(q.key),
      );
  const q = activeQuestions[step],
    i = lang === "ar" ? 0 : 1;
  const save = async () => {
    B(true);
    try {
      await request(
        "/api/learner-profile",
        { pace: "flexible", help: "guided", ...values, uiLanguage: lang },
        lang,
      );
      await done();
    } catch (e) {
      onError((e as Error).message);
    } finally {
      B(false);
    }
  };
  return (
    <section className="assessment" aria-labelledby="assessment-title">
      <div className="assessment-intro">
        <span className="sq mint">
          <Compass />
        </span>
        <span className="overline">
          {t("مساحتك بتبدأ بيك", "A space shaped around you")}
        </span>
        <h1 id="assessment-title">
          {editing
            ? t("جدّد طريقة تعلّمك", "Refresh your learning preferences")
            : t("نجهّز رحلة مناسبة ليك", "Let's shape your learning journey")}
        </h1>
        <p>
          {t(
            editing
              ? "غيّر اختياراتك في أي وقت. تقدّمك الفعلي هو اللي يوجّه التعلّم."
              : "٣ اختيارات سريعة، وتقدر تغيّرها بعدين.",
            editing
              ? "Change any choice whenever you like. Your actual progress guides what comes next."
              : "Three quick choices. You can change them later.",
          )}
        </p>
      </div>
      <Box cls="assessment-card">
        <div className="sectionTop">
          <span>
            {t("خطوة", "Step")} {step + 1} / {activeQuestions.length}
          </span>
          <span className="badge peach">
            {t("أقل من دقيقة", "About a minute")}
          </span>
        </div>
        <progress
          value={step + 1}
          max={activeQuestions.length}
          aria-label={t("تقدّم الإعداد", "Setup progress")}
        />
        <div key={step} className="question-enter">
          <h2>{q.title[i]}</h2>
          <p>{q.description[i]}</p>
          <div className="choice-grid">
            {q.options.map((o) => (
              <button
                key={o[0]}
                className={
                  values[q.key] === o[0]
                    ? "preference-choice chosen"
                    : "preference-choice"
                }
                aria-pressed={values[q.key] === o[0]}
                onClick={() => V((v) => ({ ...v, [q.key]: o[0] }))}
              >
                <span>{o[i + 1]}</span>
                {values[q.key] === o[0] && <Check size={18} />}
              </button>
            ))}
          </div>
        </div>
        <div className="actions">
          <Button disabled={step === 0 || busy} onClick={() => S((s) => s - 1)}>
            {t("رجوع", "Back")}
          </Button>
          <Button
            primary
            disabled={!values[q.key] || busy}
            onClick={() =>
              step < activeQuestions.length - 1 ? S((s) => s + 1) : save()
            }
          >
            {busy
              ? t("جارٍ الحفظ…", "Saving…")
              : step === activeQuestions.length - 1
                ? t("ابدأ رحلتي", "Start my journey")
                : t("التالي", "Continue")}
          </Button>
        </div>
      </Box>
    </section>
  );
}
export function PersonalSettings({
  lang,
  t,
  profile,
  refresh,
  onError,
  signedOut,
  role,
}: {
  lang: Lang;
  t: Translate;
  profile: any;
  refresh: () => Promise<unknown>;
  onError: (s: string) => void;
  signedOut: () => void;
  role: string;
}) {
  const [account, A] = useState<any>(null),
    [editing, E] = useState(false),
    [confirm, C] = useState(""),
    [busy, B] = useState(false),
    [notice, N] = useState("");
  useEffect(() => {
    request("/api/account", undefined, lang)
      .then(A)
      .catch((e) => onError(e.message));
  }, [lang]);
  const reset = async () => {
    B(true);
    try {
      await request("/api/learner-profile", { action: "reset", confirm }, lang);
      C("");
      await refresh();
    } catch (e) {
      onError((e as Error).message);
    } finally {
      B(false);
    }
  };
  if (editing)
    return (
      <LearningAssessment
        lang={lang}
        t={t}
        initial={profile?.preferences}
        editing
        onError={onError}
        done={async () => {
          await refresh();
          E(false);
        }}
      />
    );
  return (
    <div className="settings-grid">
      {role === "student" && (
        <Box>
          <h2>{t("تفضيلات التعلّم", "Learning preferences")}</h2>
          <p>
            {t(
              "اختياراتك قابلة للتغيير، والأداء الفعلي هو أساس متابعة المستوى.",
              "Your preferences can change. Demonstrated performance determines progress.",
            )}
          </p>
          <Button primary onClick={() => E(true)}>
            {t("تعديل اختياراتي", "Edit my preferences")}
          </Button>
        </Box>
      )}
      {account?.email && (
        <Box>
          <h2>{t("حسابي", "My account")}</h2>
          <form
            className="stack-form"
            onSubmit={async (e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              B(true);
              try {
                await request(
                  "/api/account",
                  {
                    name: f.get("name"),
                    email: f.get("email"),
                    currentPassword: f.get("currentPassword"),
                    ...(f.get("newPassword")
                      ? { newPassword: f.get("newPassword") }
                      : {}),
                  },
                  lang,
                );
                signedOut();
              } catch (e) {
                onError((e as Error).message);
              } finally {
                B(false);
              }
            }}
          >
            <label>
              {t("الاسم", "Name")}
              <input
                name="name"
                defaultValue={account.name?.[lang] ?? account.name?.en}
                required
                minLength={2}
                maxLength={100}
              />
            </label>
            <label>
              {t("البريد", "Email")}
              <input
                name="email"
                type="email"
                defaultValue={account.email}
                required
                dir="ltr"
                autoComplete="username"
              />
            </label>
            <label>
              {t("كلمة المرور الحالية للتأكيد", "Current password to confirm")}
              <input
                name="currentPassword"
                type="password"
                autoComplete="current-password"
                required
              />
            </label>
            <label>
              {t("كلمة مرور جديدة (اختياري)", "New password (optional)")}
              <input
                name="newPassword"
                type="password"
                autoComplete="new-password"
                minLength={10}
                maxLength={128}
              />
            </label>
            <small>
              {t(
                "بعد الحفظ هتسجّل الدخول من جديد على كل الأجهزة.",
                "Saving signs you out on every device.",
              )}
            </small>
            <Button type="submit" primary disabled={busy}>
              {t("حفظ الحساب", "Save account")}
            </Button>
          </form>
        </Box>
      )}
      {role === "student" && (
        <Box cls="reset-panel">
          <RotateCcw />
          <h2>{t("بداية جديدة", "A fresh start")}</h2>
          <p>
            {t(
              "يمسح تقدّمك ومحادثاتك وتفضيلاتك في كل المقررات. الملفات والشجرة والمقررات والتسليمات والدرجات الرسمية بتفضل موجودة.",
              "Resets your progress, conversations and preferences across courses. Courses, files, knowledge trees, submissions and official grades are preserved.",
            )}
          </p>
          <label>
            {t("اكتب RESET للتأكيد", "Type RESET to confirm")}
            <input
              value={confirm}
              onChange={(e) => C(e.target.value)}
              autoComplete="off"
            />
          </label>
          <Button disabled={confirm !== "RESET" || busy} onClick={reset}>
            {t("تصفير بيانات تعلّمي", "Reset my learning")}
          </Button>
        </Box>
      )}
      {notice && <p role="status">{notice}</p>}
    </div>
  );
}
