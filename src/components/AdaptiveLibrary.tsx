"use client";
import { useEffect, useState } from "react";
import { BookOpen, Sparkles } from "lucide-react";
import {
  Box,
  Button,
  request,
  localized,
  useModalFocus,
  type Translate,
} from "./Workspace";
export function AdaptiveLibrary({
  lang,
  t,
  onError,
  courseId,
}: {
  lang: "ar" | "en";
  t: Translate;
  onError: (s: string) => void;
  courseId?: string;
}) {
  const [data, D] = useState<any>(null),
    [selected, S] = useState<any>(null),
    [busy, B] = useState(false),
    [filter, F] = useState("");
  useModalFocus(!!selected, () => S(null));
  const load = () => request("/api/learning-content", undefined, lang).then(D);
  useEffect(() => {
    load().catch((e) => onError(e.message));
  }, [lang, courseId]);
  const generate = async (c: any) => {
    B(true);
    try {
      const result = await request(
        "/api/learning-content",
        { conceptId: c.id },
        lang,
      );
      if (result.disposition !== "answered") onError(result.answer);
      else {
        S({ ...result, label: c.label });
        await load();
      }
    } catch (e) {
      onError((e as Error).message);
    } finally {
      B(false);
    }
  };
  return (
    <>
      <div className="pageHead">
        <span className="overline">
          <Sparkles size={16} />
          {t("معرفة بتكبر معاك", "Understanding that grows with you")}
        </span>
        <h1>{t("مكتبة تعلّمك", "Your learning library")}</h1>
        <p>
          {t(
            "شرح خاص بيك من المحاضرات والمراجع المعتمدة، حسب اختياراتك وتقدّمك الفعلي.",
            "Personal explanations from approved lectures and references, shaped by your preferences and demonstrated progress.",
          )}
        </p>
      </div>
      <label className="search-field">
        {t("ابحث عن مفهوم", "Find a concept")}
        <input value={filter} onChange={(e) => F(e.target.value)} />
      </label>
      {!data ? (
        <p role="status">{t("جارٍ التحميل…", "Loading…")}</p>
      ) : (
        <>
          <div className="concept-library">
            {data.concepts
              .filter((c: any) =>
                localized(c.label, lang)
                  .toLowerCase()
                  .includes(filter.toLowerCase()),
              )
              .map((c: any) => {
                const saved = data.content.find(
                  (r: any) => r.data.conceptId === c.id,
                );
                return (
                  <Box key={c.id}>
                    <span className="sq mint">
                      <BookOpen />
                    </span>
                    <h2>{localized(c.label, lang)}</h2>
                    <span className="badge lavender">{c.status}</span>
                    <p>
                      {t(
                        "الشرح من مصادر المقرر، والمستوى من إجاباتك. طلب المساعدة لوحده مش بيغير درجاتك.",
                        "Course sources support the explanation. Your answers provide progress evidence. Asking for help alone does not change grades.",
                      )}
                    </p>
                    <div className="actions">
                      {saved && (
                        <Button
                          onClick={() =>
                            S({ ...saved.data, id: saved.id, label: c.label })
                          }
                        >
                          {t("فتح الشرح المحفوظ", "Open saved explanation")}
                        </Button>
                      )}
                      <Button
                        primary
                        disabled={busy}
                        onClick={() => generate(c)}
                      >
                        {busy
                          ? t("جارٍ إعداد الشرح…", "Preparing explanation…")
                          : saved
                            ? t(
                                "شرح جديد حسب مستوايا",
                                "Refresh for my progress",
                              )
                            : t("ابدأ التعلّم", "Start learning")}
                      </Button>
                    </div>
                  </Box>
                );
              })}
          </div>
          {!data.concepts.length && (
            <Box>
              <h2>
                {t("المحتوى بيبدأ من الشجرة", "Learning starts with the tree")}
              </h2>
              <p>
                {t(
                  "المفاهيم هتظهر لما المدرّس يراجع الشجرة وينشرها.",
                  "Concepts appear after your instructor reviews and publishes the tree.",
                )}
              </p>
            </Box>
          )}
        </>
      )}
      {selected && (
        <div className="reader-backdrop">
          <section
            className="adaptive-reader"
            role="dialog"
            aria-modal="true"
            aria-label={localized(selected.label, lang)}
          >
            <div className="sectionTop">
              <h2>{localized(selected.label, lang)}</h2>
              <Button onClick={() => S(null)}>{t("إغلاق", "Close")}</Button>
            </div>
            <p className="preserve-lines" dir="auto">
              {selected.answer}
            </p>
            <Button
              primary
              disabled={busy || data?.completed?.includes(selected.id)}
              onClick={async () => {
                B(true);
                try {
                  await request(
                    "/api/learning-content",
                    { action: "complete", contentId: selected.id },
                    lang,
                  );
                  await load();
                } catch (e) {
                  onError((e as Error).message);
                } finally {
                  B(false);
                }
              }}
            >
              {data?.completed?.includes(selected.id)
                ? t("تمت القراءة", "Reading completed")
                : t("علّم الشرح كمقروء", "Mark explanation as read")}
            </Button>
            <small>
              {t(
                "إكمال القراءة منفصل عن إتقان المفهوم.",
                "Reading completion is separate from concept mastery.",
              )}
            </small>
            <h3>{t("الأدلة المعتمدة", "Approved evidence")}</h3>
            {selected.citations?.map((c: any) => (
              <a key={c.id} href={c.url} target="_blank" rel="noreferrer">
                {c.title ?? c.sourceKey} · {c.page ?? c.section}
              </a>
            ))}
            <small>
              {t("معرّف المحتوى", "Content ID")}: <bdi>{selected.id}</bdi> ·{" "}
              {t("المفهوم", "Concept")}: <bdi>{selected.conceptId}</bdi>
            </small>
          </section>
        </div>
      )}
    </>
  );
}
