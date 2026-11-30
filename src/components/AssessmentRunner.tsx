"use client";
import { useState } from "react";
import { Button, localized, request, type Translate } from "./Workspace";
export function AssessmentRunner({
  row,
  data,
  act,
  busy,
  lang,
  t,
  onError,
}: {
  row: any;
  data: any;
  act: (a: any) => Promise<any>;
  busy: boolean;
  lang: "ar" | "en";
  t: Translate;
  onError: (s: string) => void;
}) {
  const [items, I] = useState<any[] | null>(null);
  const submitted = data.rows.find(
    (r: any) =>
      r.kind === "submission" &&
      r.data.assignmentId === row.id &&
      r.data.status !== "draft",
  );
  if (submitted)
    return (
      <p className="saved">
        {t(
          "تم تسجيل التقييم. النتيجة في التسليمات والدرجات.",
          "Assessment recorded. See Submissions & grades for your result.",
        )}
      </p>
    );
  if (!items)
    return (
      <>
        <small>
          {t(
            "التقييم ده من بنك الأسئلة المعتمد. إجاباتك بتحدّث سجلّ التعلّم؛ الأسئلة المفتوحة بتحتاج مراجعة المدرّس.",
            "This assessment uses the approved question bank. Responses update your learning record; open questions require instructor review.",
          )}
        </small>
        <Button
          primary
          disabled={busy}
          onClick={async () => {
            const r = await act({ action: "start-assessment", id: row.id });
            if (r) I(r.items);
          }}
        >
          {t("ابدأ / كمّل التقييم", "Start / resume assessment")}
        </Button>
      </>
    );
  return (
    <div className="assessment-run">
      <progress
        max={items.length}
        value={items.filter((i) => i.attempt).length}
        aria-label={t("إجابات محفوظة", "Saved responses")}
      />
      {items.map((i, index) => (
        <AssessmentQuestion
          key={i.deliveryId}
          delivery={i}
          index={index}
          lang={lang}
          t={t}
          onError={onError}
          done={(r) =>
            I((all) =>
              all!.map((x, n) => (n === index ? { ...x, attempt: r } : x)),
            )
          }
        />
      ))}
      <Button
        primary
        disabled={busy || items.some((i) => !i.attempt)}
        onClick={() => act({ action: "finish-assessment", id: row.id })}
      >
        {t("إنهاء التقييم", "Finish assessment")}
      </Button>
    </div>
  );
}
function AssessmentQuestion({
  delivery,
  index,
  lang,
  t,
  onError,
  done,
}: {
  delivery: any;
  index: number;
  lang: "ar" | "en";
  t: Translate;
  onError: (s: string) => void;
  done: (r: any) => void;
}) {
  const [answer, A] = useState(delivery.attempt?.attempt?.answer ?? ""),
    [explanation, E] = useState(delivery.attempt?.attempt?.explanation ?? ""),
    [busy, B] = useState(false),
    [started] = useState(() => Date.now());
  const item = delivery.item.data,
    result = delivery.attempt;
  return (
    <form
      className="assessment-question stack-form"
      onSubmit={async (e) => {
        e.preventDefault();
        B(true);
        try {
          const r = await request(
            "/api/learning",
            {
              action: "attempt",
              deliveryId: delivery.deliveryId,
              answer,
              explanation,
              idempotencyKey: `assessment:${delivery.deliveryId}`,
              elapsedMs: Math.min(Date.now() - started, 3600000),
            },
            lang,
          );
          done(r);
        } catch (e) {
          onError((e as Error).message);
        } finally {
          B(false);
        }
      }}
    >
      <h3>
        {index + 1}. {localized(item.stem, lang)}
      </h3>
      {item.steps && (
        <ol>
          {item.steps.map((s: any, n: number) => (
            <li key={n}>{localized(s, lang)}</li>
          ))}
        </ol>
      )}
      {item.options?.length ? (
        <fieldset disabled={!!result || busy}>
          <legend>{t("اختار إجابة", "Choose a response")}</legend>
          {item.options.map((o: any) => (
            <label key={o.id} className="inline">
              <input
                type="radio"
                name={`answer${delivery.deliveryId}`}
                value={o.id}
                required
                checked={answer === o.id}
                onChange={() => A(o.id)}
              />
              {localized(o.label, lang)}
            </label>
          ))}
        </fieldset>
      ) : (
        <label>
          {t("إجابتك", "Your response")}
          <textarea
            value={answer}
            onChange={(e) => A(e.target.value)}
            required
            maxLength={4000}
            disabled={!!result || busy}
          />
        </label>
      )}
      {item.kind === "critique" && (
        <label>
          {t("فسّر إجابتك", "Explain your reasoning")}
          <textarea
            value={explanation}
            onChange={(e) => E(e.target.value)}
            minLength={5}
            required
            maxLength={5000}
            disabled={!!result || busy}
          />
        </label>
      )}
      {result ? (
        <div className="grade-card">
          <strong>
            {result.attempt.correct === null
              ? t("في انتظار مراجعة المدرّس", "Awaiting instructor review")
              : result.attempt.correct
                ? t("إجابة صحيحة", "Correct response")
                : t(
                    "راجع الفكرة وجرّبها في تدريب لاحق",
                    "Review the idea and revisit it in practice",
                  )}
          </strong>
          <p>{localized(result.feedback, lang)}</p>
        </div>
      ) : (
        <Button primary type="submit" disabled={busy || !answer.trim()}>
          {t("حفظ الإجابة", "Save response")}
        </Button>
      )}
    </form>
  );
}
