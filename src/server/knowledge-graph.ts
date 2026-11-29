import { z } from "zod";
import { authorizeCourseInTransaction, type AuthContext } from "./auth";
import { db, type Queryable } from "./db";
import { SourceError } from "./sources";
import {
  semanticRelations,
  type KGDetail,
  type KGEdge,
  type KGKind,
  type KGNode,
  type KGRequirement,
  type KGSourceCourse,
  type KGText,
  type KGView,
} from "../lib/knowledge-graph";

const kinds = ["major", "course", "lecture", "concept"] as const;
const key = z.string().min(1).max(200);
const input = z.object({
  level: z.enum(kinds).optional(),
  kind: z.enum(kinds).optional(),
  id: key.optional(),
  majorId: key.optional(),
  courseId: key.optional(),
  lectureId: key.optional(),
  focus: key.optional(),
  cursor: z.coerce.number().int().min(0).max(10_000_000).default(0),
});
const PAGE = 30;
const unassigned = "~unassigned";
const text = (v: KGText | string | null, fallback: string): KGText =>
  v && typeof v === "object"
    ? { en: v.en || fallback, ar: v.ar || fallback }
    : { en: v || fallback, ar: v || fallback };
type Row = {
  id: string;
  label: KGText | string;
  major_id?: string;
  course_id?: string;
  code?: string;
};
function node(kind: KGKind, r: Row): KGNode {
  return {
    kind,
    id: r.id,
    label: text(r.label, r.id),
    ...(r.major_id && { majorId: r.major_id }),
    ...(r.course_id && { courseId: r.course_id }),
    ...(r.code && { code: r.code }),
    ...(kind === "lecture" && { lectureId: r.id }),
  };
}
export const lectureKey = `CASE WHEN v.metadata->>'documentPages' IS NOT NULL AND
  COALESCE(NULLIF(v.metadata->>'firstPage',''),'1') <> '' AND
  ((v.metadata->>'firstPage')::int > 1 OR (v.metadata->>'lastPage')::int < (v.metadata->>'documentPages')::int)
  THEN COALESCE(v.metadata->>'documentHash',v.source_key) ELSE v.source_key END`;

// Every query, including reverse lookups from external concepts, starts from active access.
const visible = `WITH visible AS (
  SELECT a.course_id, COALESCE(m.id,'~unassigned') major_id, m.data->'name' major_label,
    COALESCE(c.data->'title',to_jsonb(a.course_id)) label, COALESCE(c.data->>'code',a.course_id) code,
    COALESCE(c.data->'prerequisites','[]') prerequisites,
    COALESCE(c.data->'relatedCourses','[]') related_courses
  FROM course_access a JOIN memberships u ON u.tenant_id=a.tenant_id AND u.user_id=a.user_id
  LEFT JOIN records c ON c.tenant_id=a.tenant_id AND c.kind='course' AND c.course_id=a.course_id
  LEFT JOIN records m ON m.tenant_id=a.tenant_id AND m.kind='major' AND m.id=c.data->>'majorId'
  WHERE a.tenant_id=$1 AND a.user_id=$2 AND u.role=$3 AND u.active AND a.active
)`;
const lectureRows = `SELECT DISTINCT ON (v.course_id,${lectureKey}) ${lectureKey} id,
  COALESCE(v.metadata->>'originalFilename',v.title) label,v.course_id,a.major_id
  FROM material_versions v JOIN visible a ON a.course_id=v.course_id
  WHERE v.tenant_id=$1 AND v.current_version AND v.role='instructor'`;
const evidenceJoins = `FROM km_citations k
  JOIN visible a ON a.course_id=k.course_id
  JOIN evidence_chunks e ON e.tenant_id=k.tenant_id AND e.id=k.evidence_id AND e.status='approved'
  JOIN material_versions v ON v.tenant_id=e.tenant_id AND v.id=e.version_id AND v.current_version
  JOIN visible material_access ON material_access.course_id=v.course_id
  WHERE k.tenant_id=$1 AND v.rights->>'displayExcerpt'='true'`;
type StoredEdge = {
  source: string;
  target: string;
  kind: keyof typeof semanticRelations;
};
const mapEdge = (e: StoredEdge): KGEdge => ({
  from: e.source,
  to: e.target,
  type: semanticRelations[e.kind],
});
const contains = (parent: KGNode, children: KGNode[]): KGEdge[] =>
  children.map((child) => ({
    from: parent.id,
    to: child.id,
    type: "CONTAINS",
  }));
const emptyDetail = (n: KGNode): KGDetail => ({
  node: n,
  aliases: [],
  parents: [],
  children: [],
  relations: [],
  resources: [],
});
const missing = (): never => {
  throw new SourceError("source_missing", 404);
};

export async function readKnowledgeGraph(
  ctx: AuthContext,
  params: URLSearchParams,
) {
  const q = input.parse(Object.fromEntries(params));
  if (!(q.level || (q.kind && q.id)))
    throw new SourceError("invalid_input", 400);
  return db.tenant(ctx.tenantId).transaction(async (tx) => {
    await authorizeCourseInTransaction(
      ctx,
      q.courseId || ctx.courseId,
      "read",
      tx,
    );
    return graphReader(tx, ctx, q);
  });
}

async function graphReader(
  tx: Queryable,
  ctx: AuthContext,
  q: z.infer<typeof input>,
) {
  const rows = async <T>(sql: string, args: unknown[] = []) =>
    (
      await tx.query<T>(visible + " " + sql, [
        ctx.tenantId,
        ctx.userId,
        ctx.role,
        ...args,
      ])
    ).rows;
  const majors = async (id?: string) =>
    (
      await rows<Row>(
        `SELECT DISTINCT major_id id, major_id, COALESCE(major_label,'{"en":"Unassigned courses","ar":"مقررات غير مصنفة"}'::jsonb) label
     FROM visible WHERE ($4::text IS NULL OR major_id=$4) ORDER BY id LIMIT $5 OFFSET $6`,
        [id ?? null, PAGE + 1, id ? 0 : q.cursor],
      )
    ).map((r) => node("major", r));
  const courses = async (major?: string, id?: string, offset = 0) =>
    (
      await rows<Row>(
        `SELECT course_id id,course_id,label,major_id,code FROM visible
     WHERE ($4::text IS NULL OR major_id=$4) AND ($5::text IS NULL OR course_id=$5)
     ORDER BY id LIMIT $6 OFFSET $7`,
        [major ?? null, id ?? null, PAGE + 1, offset],
      )
    ).map((r) => node("course", r));
  const lectures = async (course: string, id?: string, offset = 0) =>
    (
      await rows<Row>(
        `${lectureRows} AND v.course_id=$4 AND ($5::text IS NULL OR ${lectureKey}=$5)
     ORDER BY v.course_id,${lectureKey},v.created_at LIMIT $6 OFFSET $7`,
        [course, id ?? null, PAGE + 1, offset],
      )
    ).map((r) => node("lecture", r));
  const lectureConcepts = async (course: string, lecture: string, offset = 0) =>
    (
      await rows<Row>(
        `SELECT k.concept_id id,m.data->'label' label,k.course_id,a.major_id
     FROM km_memberships m JOIN (
       SELECT DISTINCT k.course_id,k.concept_id ${evidenceJoins} AND k.course_id=$4 AND v.course_id=$4
       AND v.role='instructor' AND ${lectureKey}=$5
     ) k ON k.course_id=m.course_id AND k.concept_id=m.concept_id
     JOIN visible a ON a.course_id=k.course_id WHERE m.tenant_id=$1 AND COALESCE(m.data->>'scope','course') <> 'foundation'
     ORDER BY (k.concept_id IS NOT DISTINCT FROM $8::text) DESC,id LIMIT $6 OFFSET $7`,
        [
          course,
          lecture,
          PAGE + 1,
          offset,
          q.level === "concept" ? (q.focus ?? null) : null,
        ],
      )
    ).map((r) => ({
      ...node("concept", r),
      lectureId: lecture,
      external: false,
    }));
  const conceptNodes = async (ids: string[], preferred?: string) =>
    (
      await rows<Row>(
        `SELECT DISTINCT ON (m.concept_id) m.concept_id id,m.data->'label' label,m.course_id,a.major_id
     FROM km_memberships m JOIN visible a ON a.course_id=m.course_id
     WHERE m.tenant_id=$1 AND m.concept_id=ANY($4::text[])
     ORDER BY m.concept_id,(COALESCE(m.data->>'scope','course')='foundation'),(m.course_id=$5) DESC,m.course_id`,
        [ids, preferred ?? null],
      )
    ).map((r) => node("concept", r));
  const adjacent = async (ids: string[]) =>
    (
      await rows<StoredEdge>(
        `SELECT DISTINCT e.source,e.target,e.kind FROM km_edges e JOIN visible a ON a.course_id=e.course_id
     WHERE e.tenant_id=$1 AND (e.source=ANY($4::text[]) OR e.target=ANY($4::text[]))
     ORDER BY e.kind,e.source,e.target LIMIT 150`,
        [ids],
      )
    ).map(mapEdge);
  const sourceCourses = async (
    course: string,
    ids: string[],
    targets?: string[],
    sourceLecture?: string,
  ) => {
    // Several accessible lectures may teach the same canonical concept. Keep
    // explicit provenance when present; otherwise choose a stable, cited
    // teaching location instead of hiding every source when there are duplicates.
    if (!ids.length) return new Map<string, KGSourceCourse>();
    const matches = await rows<{
      concept_id: string;
      course_id: string;
      label: KGText;
      code: string;
      lecture_id: string;
    }>(
      `, taught AS (
        SELECT DISTINCT ON (k.course_id,k.concept_id) k.course_id,k.concept_id,v.created_at,${lectureKey} lecture_id ${evidenceJoins}
        AND v.role='instructor' AND v.course_id=k.course_id AND k.concept_id=ANY($5::text[])
        ORDER BY k.course_id,k.concept_id,v.created_at,lecture_id
      ), candidates AS (
        SELECT other_taught.concept_id,other_taught.lecture_id,other.course_id,other.label,other.code,
          row_number() OVER (PARTITION BY other_taught.concept_id ORDER BY
            (other.course_id=$4) DESC,(other.major_id=current_course.major_id) DESC,other_taught.created_at,other.course_id,other_taught.lecture_id) preference
        FROM taught other_taught JOIN visible other ON other.course_id=other_taught.course_id
        JOIN visible current_course ON current_course.course_id=$4
        LEFT JOIN km_memberships local ON local.tenant_id=$1 AND local.course_id=$4 AND local.concept_id=other_taught.concept_id
        JOIN km_memberships remote ON remote.tenant_id=$1 AND remote.course_id=other.course_id AND remote.concept_id=other_taught.concept_id
        WHERE (other.course_id<>$4 OR ($7::text IS NOT NULL AND other_taught.lecture_id<>$7))
          AND ($7::text IS NOT NULL OR local.concept_id IS NOT NULL)
          AND COALESCE(remote.data->>'scope','course')<>'foundation'
          AND (other.course_id=local.data->>'importedFrom' OR local.data->>'importedFrom' IS NULL)
          AND ($7::text IS NOT NULL OR NOT EXISTS (SELECT 1 FROM taught own WHERE own.course_id=$4 AND own.concept_id=local.concept_id
            AND COALESCE(local.data->>'scope','course')<>'foundation'))
          AND ($6::text[] IS NULL OR EXISTS (SELECT 1 FROM km_edges e WHERE e.tenant_id=$1 AND e.course_id=$4
            AND e.kind='prerequisite' AND e.source=local.concept_id AND e.target=ANY($6::text[])))
      ) SELECT concept_id,course_id,label,code,lecture_id FROM candidates WHERE preference=1`,
      [course, ids, targets ?? null, sourceLecture ?? null],
    );
    return new Map(
      matches.map((r) => [
        r.concept_id,
        {
          id: r.course_id,
          label: text(r.label, r.course_id),
          code: r.code,
          lectureId: r.lecture_id,
        },
      ]),
    );
  };
  const courseLinks = async (ids: string[], both: boolean) =>
    (
      await rows<StoredEdge>(
        `, prerequisite_links AS (
       SELECT p.id source,a.course_id target FROM visible a CROSS JOIN LATERAL jsonb_array_elements_text(a.prerequisites) p(id)
       JOIN visible before ON before.course_id=p.id
       UNION
       SELECT base.course_id,e.course_id FROM km_edges e
       JOIN visible a ON a.course_id=e.course_id
       JOIN km_memberships here ON here.tenant_id=e.tenant_id AND here.course_id=e.course_id AND here.concept_id=e.source
       JOIN km_memberships base ON base.tenant_id=e.tenant_id AND base.concept_id=e.source
       JOIN visible b ON b.course_id=base.course_id
       JOIN km_memberships target ON target.tenant_id=e.tenant_id AND target.course_id=e.course_id AND target.concept_id=e.target
       WHERE e.tenant_id=$1 AND e.kind='prerequisite'
       AND (here.data->>'scope'='foundation' OR here.data->>'importedFrom'=base.course_id)
       AND COALESCE(base.data->>'scope','course')<>'foundation' AND COALESCE(target.data->>'scope','course')<>'foundation'
     ), related_links AS (
       SELECT a.course_id source,b.course_id target FROM visible a
       CROSS JOIN LATERAL jsonb_array_elements_text(a.related_courses) p(id)
       JOIN visible b ON b.course_id=p.id WHERE a.course_id<b.course_id
       UNION
       SELECT left_course.course_id,right_course.course_id
       FROM km_memberships l
       JOIN km_memberships r ON r.tenant_id=l.tenant_id AND r.concept_id=l.concept_id AND l.course_id<r.course_id
       JOIN visible left_course ON left_course.course_id=l.course_id
       JOIN visible right_course ON right_course.course_id=r.course_id
       WHERE l.tenant_id=$1
       AND (l.course_id=ANY($4::text[]) OR r.course_id=ANY($4::text[]))
       AND COALESCE(l.data->>'scope','course')<>'foundation' AND COALESCE(r.data->>'scope','course')<>'foundation'
     )
     SELECT DISTINCT s.source,s.target,s.kind FROM (
       SELECT source,target,'prerequisite' kind FROM prerequisite_links
       UNION ALL
       SELECT r.source,r.target,'related' FROM related_links r
       WHERE NOT EXISTS (SELECT 1 FROM prerequisite_links p WHERE
         (p.source,p.target) IN ((r.source,r.target),(r.target,r.source)))
     ) s WHERE s.source<>s.target AND
       (CASE WHEN $5::boolean THEN s.source=ANY($4::text[]) AND s.target=ANY($4::text[])
       ELSE s.source=ANY($4::text[]) OR s.target=ANY($4::text[]) END)
     ORDER BY source,target,kind LIMIT 100`,
        [ids, both],
      )
    ).map(mapEdge);
  const view = (children: KGNode[], parent?: KGNode): KGView => {
    const nextCursor = children.length > PAGE ? q.cursor + PAGE : null;
    const page = children.slice(0, PAGE);
    return {
      nodes: parent ? [parent, ...page] : page,
      edges: parent ? contains(parent, page) : [],
      nextCursor,
    };
  };
  const lectureView = async (
    course: string,
    lecture: string,
    offset: number,
  ) => {
    const parent = (await lectures(course, lecture))[0] ?? missing();
    const data = view(await lectureConcepts(course, lecture, offset), parent);
    const direct = data.nodes
      .filter((n) => n.kind === "concept")
      .map((n) => n.id);
    const edges = direct.length ? await adjacent(direct) : [];
    const externalIds = [
      ...new Set(
        edges
          .flatMap((e) => [e.from, e.to])
          .filter((id) => !direct.includes(id)),
      ),
    ];
    // A direct concept shown on another page remains direct here too.
    const alsoDirect = externalIds.length
      ? new Set(
          (
            await rows<{ id: string }>(
              `SELECT DISTINCT k.concept_id id ${evidenceJoins} AND k.course_id=$4 AND v.course_id=$4
       AND v.role='instructor' AND ${lectureKey}=$5 AND k.concept_id=ANY($6::text[])
       AND EXISTS (SELECT 1 FROM km_memberships m WHERE m.tenant_id=k.tenant_id AND m.course_id=k.course_id
       AND m.concept_id=k.concept_id AND COALESCE(m.data->>'scope','course')<>'foundation')`,
              [course, lecture, externalIds],
            )
          ).map((r) => r.id),
        )
      : new Set<string>();
    const neighbors = await conceptNodes(externalIds.slice(0, PAGE), course);
    const origins = await sourceCourses(
      course,
      neighbors.filter((n) => !alsoDirect.has(n.id)).map((n) => n.id),
      undefined,
      lecture,
    );
    const referenceOnly = neighbors.filter((n) => !alsoDirect.has(n.id) && !origins.has(n.id)).map((n) => n.id);
    const references = referenceOnly.length ? await rows<{
      concept_id: string; course_id: string; label: KGText; code: string; id: string; title: string; page: number | null;
    }>(`SELECT DISTINCT ON (k.concept_id) k.concept_id,v.course_id,material_access.label,material_access.code,v.id,v.title,e.page
      ${evidenceJoins} AND k.concept_id=ANY($4::text[]) AND v.role='umbrella'
      ORDER BY k.concept_id,(v.course_id=$5) DESC,v.created_at,v.id,e.page`, [referenceOnly,course]) : [];
    const referenceByConcept = new Map(references.map(r => [r.concept_id, {
      courseId:r.course_id,label:text(r.label,r.course_id),code:r.code,id:r.id,title:r.title,page:r.page,
    }]));
    for (const n of neighbors) {
      n.external = !alsoDirect.has(n.id);
      const origin = origins.get(n.id);
      if (origin) n.sourceCourse = origin;
      else if (n.external) n.referenceSource = referenceByConcept.get(n.id);
    }
    data.nodes.push(...neighbors);
    data.edges.push(
      ...contains(
        parent,
        neighbors.filter((n) => !n.external),
      ),
    );
    const present = new Set(data.nodes.map((n) => n.id));
    data.edges.push(
      ...edges.filter((e) => present.has(e.from) && present.has(e.to)),
    );
    return data;
  };
  if (!q.kind) {
    if (q.level === "major") return view(await majors());
    if (q.level === "course" && q.majorId) {
      const parent = (await majors(q.majorId))[0] ?? missing();
      const data = view(await courses(q.majorId, undefined, q.cursor), parent);
      data.edges.push(
        ...(await courseLinks(
          data.nodes.filter((n) => n.kind === "course").map((n) => n.id),
          true,
        )),
      );
      return data;
    }
    if (q.level === "lecture" && q.courseId)
      return view(
        await lectures(q.courseId, undefined, q.cursor),
        (await courses(undefined, q.courseId))[0] ?? missing(),
      );
    if (q.level === "concept" && q.courseId && q.lectureId)
      return lectureView(q.courseId, q.lectureId, q.cursor);
    throw new SourceError("invalid_input", 400);
  }
  const id = q.id ?? missing();
  if (q.kind === "major") {
    const detail = emptyDetail((await majors(id))[0] ?? missing());
    detail.children = (await courses(id)).slice(0, PAGE);
    return detail;
  }
  if (q.kind === "course") {
    const course = (await courses(undefined, id))[0] ?? missing();
    const detail = emptyDetail(course);
    detail.parents = await majors(course.majorId);
    detail.children = (await lectures(id)).slice(0, PAGE);
    const links = await courseLinks([id], false);
    const other = [
      ...new Set(links.flatMap((e) => [e.from, e.to]).filter((n) => n !== id)),
    ];
    const siblings = (
      await rows<Row>(
        "SELECT course_id id,course_id,label,major_id,code FROM visible WHERE course_id=ANY($4::text[])",
        [other],
      )
    ).map((r) => node("course", r));
    for (const e of links) {
      const n = siblings.find((n) => n.id === (e.from === id ? e.to : e.from));
      if (n)
        detail.relations.push({
          node: n,
          type: e.type,
          direction: e.from === id ? "out" : "in",
        });
    }
    detail.resources = await rows(
      `SELECT v.id,v.title,v.course_id AS "courseId", NULL::int page,NULL::text section
      FROM material_versions v JOIN visible a ON a.course_id=v.course_id WHERE v.tenant_id=$1 AND v.course_id=$4
      AND v.current_version AND v.role='umbrella' AND v.rights->>'displayExcerpt'='true' ORDER BY v.title,v.id LIMIT 100`,
      [id],
    );
    return detail;
  }
  if (q.kind === "lecture" && q.courseId) {
    const data = await lectureView(q.courseId, id, 0);
    const detail = emptyDetail(data.nodes[0]);
    detail.parents = await courses(undefined, q.courseId);
    detail.children = data.nodes.filter(
      (n) => n.kind === "concept" && !n.external,
    );
    const requirements = await rows<{
      source: string;
      source_label: KGText;
      target: string;
      target_label: KGText;
      evidence: KGRequirement["evidence"];
    }>(
      `SELECT edge.source,s.data->'label' source_label,edge.target,t.data->'label' target_label,
      jsonb_build_object('id',ev.id,'courseId',ev.course_id,'title',ev.title,'page',ev.page) evidence
      FROM km_edges edge
      JOIN km_memberships s ON s.tenant_id=edge.tenant_id AND s.course_id=edge.course_id AND s.concept_id=edge.source
      JOIN km_memberships t ON t.tenant_id=edge.tenant_id AND t.course_id=edge.course_id AND t.concept_id=edge.target
      JOIN LATERAL (
        SELECT v.id,v.course_id,v.title,c.page FROM jsonb_array_elements_text(edge.evidence) ids(id)
        JOIN evidence_chunks c ON c.tenant_id=edge.tenant_id AND c.id=ids.id AND c.status='approved'
        JOIN material_versions v ON v.tenant_id=c.tenant_id AND v.id=c.version_id AND v.current_version
        JOIN visible allowed ON allowed.course_id=v.course_id
        WHERE v.rights->>'displayExcerpt'='true' ORDER BY (v.course_id<>edge.course_id),c.page,c.id LIMIT 1
      ) ev ON true
      WHERE edge.tenant_id=$1 AND edge.course_id=$4 AND edge.kind='prerequisite'
      AND EXISTS (SELECT 1 ${evidenceJoins} AND k.course_id=edge.course_id AND k.concept_id=edge.target
        AND v.course_id=edge.course_id AND v.role='instructor' AND ${lectureKey}=$5)
      ORDER BY edge.source,edge.target LIMIT 100`,
      [q.courseId, id],
    );
    const origins = await sourceCourses(q.courseId, [
      ...new Set(requirements.map((r) => r.source)),
    ]);
    detail.requirements = requirements
      .map((r) => ({
        concept: {
          ...node("concept", {
            id: r.source,
            label: r.source_label,
            course_id: origins.get(r.source)?.id ?? q.courseId,
          }),
          sourceCourse: origins.get(r.source),
        },
        target: node("concept", {
          id: r.target,
          label: r.target_label,
          course_id: q.courseId,
        }),
        course: origins.get(r.source),
        evidence: r.evidence,
      }))
      .sort((a, b) => Number(!a.course) - Number(!b.course));
    const direct = new Set(detail.children.map((n) => n.id));
    for (const e of data.edges.filter((e) => e.type !== "CONTAINS")) {
      const n = data.nodes.find(
        (n) => n.external && (n.id === e.from || n.id === e.to),
      );
      if (n)
        detail.relations.push({
          node: n,
          type: e.type,
          direction: direct.has(e.to) ? "in" : "out",
        });
    }
    const related = await rows<Row>(
      `SELECT DISTINCT ${lectureKey} id,v.title label,v.course_id,material_access.major_id
      ${evidenceJoins} AND v.role='instructor' AND v.course_id=k.course_id AND k.concept_id=ANY($4::text[])
      AND NOT (v.course_id=$5 AND ${lectureKey}=$6) ORDER BY v.course_id,id LIMIT 30`,
      [
        [
          ...new Set(
            data.nodes.filter((n) => n.kind === "concept").map((n) => n.id),
          ),
        ],
        q.courseId,
        id,
      ],
    );
    for (const r of related)
      detail.relations.push({
        node: node("lecture", r),
        type: "RELATED_TO",
        direction: "out",
      });
    detail.resources = await rows(
      `SELECT v.id,v.title,v.course_id "courseId",NULL::int page,NULL::text section FROM material_versions v
      JOIN visible a ON a.course_id=v.course_id WHERE v.tenant_id=$1 AND v.course_id=$4 AND v.current_version
      AND v.role='instructor' AND ${lectureKey}=$5 AND v.rights->>'displayExcerpt'='true' ORDER BY v.id LIMIT 100`,
      [q.courseId, id],
    );
    return detail;
  }
  if (q.kind !== "concept") throw new SourceError("invalid_input", 400);
  const concept = (await conceptNodes([id], q.courseId))[0] ?? missing();
  const detail = emptyDetail(concept);
  const facts = await rows<{
    data: { summary?: KGText; aliases?: string[] };
    has_evidence: boolean;
  }>(
    `SELECT m.data,EXISTS(SELECT 1 ${evidenceJoins} AND k.course_id=m.course_id AND k.concept_id=m.concept_id) has_evidence
     FROM km_memberships m JOIN visible a ON a.course_id=m.course_id WHERE m.tenant_id=$1 AND m.concept_id=$4
     ORDER BY (m.course_id=$5) DESC,m.course_id`,
    [id, concept.courseId],
  );
  detail.definition = facts.find((f) => f.has_evidence && f.data.summary)?.data
    .summary;
  detail.aliases = [...new Set(facts.flatMap((f) => f.data.aliases ?? []))];
  const locations = await rows<Row>(
    `SELECT DISTINCT ${lectureKey} id,COALESCE(v.metadata->>'originalFilename',v.title) label,v.course_id,material_access.major_id
    ${evidenceJoins} AND k.concept_id=$4 AND v.role='instructor' AND v.course_id=k.course_id
    AND EXISTS (SELECT 1 FROM km_memberships m WHERE m.tenant_id=k.tenant_id AND m.course_id=k.course_id AND m.concept_id=k.concept_id AND COALESCE(m.data->>'scope','course')<>'foundation')
    ORDER BY v.course_id,id LIMIT 100`,
    [id],
  );
  detail.parents = locations.map((r) => node("lecture", r));
  const academic = await rows<Row>(
    `SELECT a.course_id id,a.course_id,a.label,a.major_id,a.code FROM km_memberships m
    JOIN visible a ON a.course_id=m.course_id WHERE m.tenant_id=$1 AND m.concept_id=$4 AND COALESCE(m.data->>'scope','course')<>'foundation' ORDER BY a.course_id LIMIT 100`,
    [id],
  );
  detail.parents.push(...academic.map((r) => node("course", r)));
  detail.node.external = !locations.some(
    (r) =>
      r.course_id === (q.courseId ?? concept.courseId) &&
      (!q.lectureId || r.id === q.lectureId),
  );
  detail.resources = await rows(
    `SELECT DISTINCT v.id,v.title,v.course_id "courseId",e.page,e.section,left(e.text_content,420) excerpt
    ${evidenceJoins} AND k.concept_id=$4 ORDER BY v.title,e.page,e.section LIMIT 100`,
    [id],
  );
  const links = await adjacent([id]);
  const neighbors = await conceptNodes(
    [...new Set(links.flatMap((e) => [e.from, e.to]).filter((n) => n !== id))],
    q.courseId,
  );
  for (const e of links) {
    const n = neighbors.find((n) => n.id === (e.to === id ? e.from : e.to));
    if (n)
      detail.relations.push({
        node: n,
        type: e.type,
        direction: e.to === id ? "in" : "out",
      });
  }
  return detail;
}
