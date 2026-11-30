export type Locale = "ar" | "en";
const messages: Record<string, { ar: string; en: string }> = {
  ONBOARDING_REQUIRED: {
    ar: "كمّل إعداد التعلّم والموافقة على استخدام المنصة أولًا.",
    en: "Complete your learning setup and platform consent first.",
  },
  INVALID_CREDENTIALS: {
    ar: "البريد أو كلمة المرور غير صحيحة.",
    en: "Email or password is incorrect.",
  },
  LEARNING_RESET: {
    ar: "تم تصفير بيانات التعلّم. افتح الجلسة من جديد.",
    en: "Your learning was reset. Start a new session.",
  },
  COURSEWORK_CLOSED: {
    ar: "التسليم مغلق أو تم تسليمه بالفعل.",
    en: "Submissions are closed or this work has already been submitted.",
  },
  ACCOUNT_CONFLICT: {
    ar: "تعذّر استخدام بيانات الحساب دي. جرّب بريدًا آخر.",
    en: "These account details cannot be used. Try another email.",
  },
  UNAUTHORIZED: { ar: "سجّل الدخول للمتابعة.", en: "Sign in to continue." },
  FORBIDDEN: {
    ar: "ليس لديك صلاحية لهذا الإجراء.",
    en: "You do not have permission for this action.",
  },
  COURSE_LOCKED: {
    ar: "هذا المقرر مقفل حتى تنهي المقررات التي تسبقه في خطة الدراسة.",
    en: "This course is locked until you finish the courses that come before it in the study plan.",
  },
  STUDY_MAP_LOOP: {
    ar: "خطة الدراسة فيها حلقة: مقرر يسبق نفسه عبر مقررات أخرى.",
    en: "The study plan has a loop: a course ends up coming before itself.",
  },
  COURSE_ALREADY_EXISTS: {
    ar: "يوجد مقرر بهذا الاسم أو الرمز في التخصص.",
    en: "This major already has a course with that name or code.",
  },
  STRUCTURE_HAS_CHILDREN: {
    ar: "أزل العناصر الموجودة داخل هذا القسم أولًا.",
    en: "Remove the items inside this section first.",
  },
  STRUCTURE_PARENT_REMOVED: {
    ar: "استرجع التخصص أو الكلية الأم أولًا.",
    en: "Restore the parent major or faculty first.",
  },
  STRUCTURE_LAST_COURSE: {
    ar: "اترك مقررًا واحدًا على الأقل في مساحة العمل.",
    en: "Keep at least one accessible course in the workspace.",
  },
  STRUCTURE_COURSE_IN_USE: {
    ar: "أنه المعالجة أو الاختبار، وأزل المقرر من متطلبات المقررات الأخرى قبل إزالته.",
    en: "Finish active builds and exams, and remove prerequisite references from other courses before removing this course.",
  },
  COURSE_FORBIDDEN: {
    ar: "هذا المقرر غير متاح لحسابك.",
    en: "This course is not available to your account.",
  },
  EXAM_PROTECTED: {
    ar: "المساعد والتدريب غير متاحين أثناء الاختبار المحمي. يمكنك الرجوع لتعليمات الاختبار.",
    en: "Tutoring and practice are unavailable during a protected exam. Refer to the exam instructions.",
  },
  DATABASE_UNAVAILABLE: {
    ar: "قاعدة البيانات غير متاحة الآن. حاول مرة أخرى؛ لن نولّد إجابة دون الأدلة المعتمدة.",
    en: "The database is currently unavailable. Please retry; we cannot generate an answer without approved evidence.",
  },
  DEMO_DISABLED: {
    ar: "تسجيل الدخول التجريبي غير مفعّل في هذه البيئة.",
    en: "Demo sign-in is not enabled in this environment.",
  },
  INVITE_REQUIRED: {
    ar: "أدخل رمز الوصول إلى مساحة التجربة المرسَل إليك للمتابعة.",
    en: "Enter your invited pilot workspace access code to continue.",
  },
  WORKSPACE_CREATION_DISABLED: {
    ar: "تتيح هذه التجربة الدخول إلى المساحات المدعوة الموجودة فقط.",
    en: "This pilot only allows access to existing invited workspaces.",
  },
  INVALID_WORKSPACE: {
    ar: "رمز مساحة التجربة غير صحيح.",
    en: "The workspace recovery code is invalid.",
  },
  INVALID_INPUT: {
    ar: "تحقق من البيانات المطلوبة وحاول مرة أخرى.",
    en: "Check the required fields and try again.",
  },
  SESSION_CONFIG: {
    ar: "يلزم إعداد تسجيل الدخول على الخادم.",
    en: "Server sign-in configuration is required.",
  },
  NOT_FOUND: {
    ar: "لم يتم العثور على المحتوى المطلوب.",
    en: "The requested content was not found.",
  },
  PROVIDER_UNAVAILABLE: {
    ar: "خدمة الذكاء الاصطناعي غير متاحة حاليًا. حاول مرة أخرى.",
    en: "The AI provider is currently unavailable. Please retry.",
  },
  RATE_LIMITED: {
    ar: "وصلت للحد المؤقت للطلبات. حاول بعد قليل.",
    en: "The temporary request limit was reached. Please retry shortly.",
  },
  CONCEPT_ALIAS_CONFLICT: {
    ar: "التسمية مستخدمة لمفهوم آخر. استخدم الدمج أو تسمية مختلفة.",
    en: "This label belongs to another concept. Use a reviewed merge or a distinct label.",
  },
  STALE_GRAPH: {
    ar: "تغيّرت نسخة خريطة المفاهيم. راجع اقتراحًا جديدًا على النسخة الحالية.",
    en: "The graph release changed. Propose and review a mapping against the current release.",
  },
  STALE_EVIDENCE: {
    ar: "تغيّر الدليل أو لم يعد معتمدًا. راجع المصادر الحالية أولًا.",
    en: "Evidence changed or is no longer approved. Review the current sources first.",
  },
  GRAPH_RELEASE_REQUIRED: {
    ar: "انشر خريطة مفاهيم معتمدة قبل إنشاء التحويل.",
    en: "Publish an approved concept graph before creating a mapping.",
  },
  INTERNAL: {
    ar: "تعذر إتمام الطلب. حاول مرة أخرى.",
    en: "The request could not be completed. Please retry.",
  },
};
export class AppError extends Error {
  constructor(
    public status: number,
    public code: string,
    message?: string,
  ) {
    super(message ?? messages[code]?.en ?? code);
    this.name = "AppError";
  }
}
export async function readJson(
  request: Request,
  limit = 25000,
): Promise<unknown> {
  if (Number(request.headers.get("content-length") ?? 0) > limit)
    throw new AppError(413, "INVALID_INPUT");
  const raw = await request.text();
  if (new TextEncoder().encode(raw).length > limit)
    throw new AppError(413, "INVALID_INPUT");
  try {
    return JSON.parse(raw);
  } catch {
    throw new AppError(400, "INVALID_INPUT");
  }
}
export function errorResponse(error: unknown, locale: Locale = "ar"): Response {
  const e =
    error instanceof AppError
      ? error
      : new AppError(
          error && typeof error === "object" && "issues" in error ? 400 : 503,
          error && typeof error === "object" && "issues" in error
            ? "INVALID_INPUT"
            : "DATABASE_UNAVAILABLE",
        );
  const pair = messages[e.code] ?? messages.INTERNAL;
  return Response.json(
    { error: { code: e.code, message: pair[locale], messages: pair } },
    { status: e.status, headers: { "Cache-Control": "no-store" } },
  );
}
export function localeFrom(request: Request): Locale {
  return request.headers.get("x-language") === "en" ||
    request.headers.get("accept-language")?.startsWith("en")
    ? "en"
    : "ar";
}
export function checkOrigin(request: Request): void {
  if (["GET", "HEAD", "OPTIONS"].includes(request.method)) return;
  const origin = request.headers.get("origin");
  if (request.headers.get("sec-fetch-site") === "cross-site")
    throw new AppError(403, "FORBIDDEN");
  if (origin) {
    // Next may expose an internal request.url hostname; Host is the browser's destination.
    const internal = new URL(request.url);
    const host = request.headers.get("host") || internal.host;
    const forwardedProto = process.env.VERCEL
      ? request.headers.get("x-forwarded-proto")
      : null;
    const protocol = forwardedProto === "https" ? "https:" : internal.protocol;
    let expected: string;
    try {
      expected = new URL(`${protocol}//${host}`).origin;
    } catch {
      throw new AppError(403, "FORBIDDEN");
    }
    if (origin !== expected) throw new AppError(403, "FORBIDDEN");
  }
  const type = request.headers.get("content-type") ?? "";
  if (
    !type.startsWith("application/json") &&
    !type.startsWith("multipart/form-data") &&
    !type.startsWith("application/pdf")
  )
    throw new AppError(400, "INVALID_INPUT");
}
