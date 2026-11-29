import { afterAll, beforeAll, expect, it } from "vitest";
import { db } from "../src/server/db";
import { migrateDatabase } from "../src/server/migrate";
import { readKnowledgeGraph } from "../src/server/knowledge-graph";
import { createWorkspace } from "../src/server/seed";
import { type AuthContext } from "../src/server/auth";
import { catalogAction } from "../src/server/catalog";
import {
  approvePendingUmbrella,
  importExtractedPages,
  knowledgeCourses,
} from "../src/server/sources";
import {
  extractPrerequisites,
  reviewPrerequisiteEdges,
} from "../src/server/prerequisites";
import {
  publishKnowledge,
  queueExistingKnowledge,
} from "../src/server/knowledge";
import { changeBuildDraft, listBuildDrafts } from "../src/server/sources";
import { listJobs } from "../src/server/build-jobs";

let ctx: AuthContext;
const courses: Record<string, string> = {};
const prerequisites = [
  "Chain Rule",
  "Partial Derivatives",
  "Activation Function Derivatives",
  "Forward Propagation",
  "Loss Functions",
];
const prerequisitesOf = (id: string) =>
  prerequisites.map((source) => ({
    from: source,
    to: id,
    type: "prerequisite",
    evidenceIds: [],
    reason: { ar: "دليل اصطناعي", en: "Synthetic dependency fixture" },
  }));
async function publish(
  subject: string,
  terms: string[],
  external: string[] = [],
  edges: unknown[] = [],
  evidenceByConcept: Record<string, string[]> = {},
) {
  const graph = {
    concepts: terms.map((id) => ({
      id,
      label: { ar: id === "Arabic Grammar" ? "النحو العربي" : id, en: id },
      scope: external.includes(id) ? "foundation" : "course",
      evidenceIds: evidenceByConcept[id] ?? [],
      aliases: [],
    })),
    edges,
  };
  await db
    .tenant(ctx.tenantId)
    .query(
      "INSERT INTO records(tenant_id,course_id,id,kind,data) VALUES($1,$2,$3,'graph_release',$4)",
      [
        ctx.tenantId,
        courses[subject],
        crypto.randomUUID(),
        JSON.stringify({ graph }),
      ],
    );
}
beforeAll(async () => {
  process.env.DEMO_MODE = "true";
  process.env.LOCAL_DATABASE = "1";
  process.env.LOCAL_DATABASE_PATH = "memory://";
  await migrateDatabase();
  const ws = await createWorkspace();
  const { rows } = await db
    .tenant(ws.tenantId)
    .query<{ user_id: string }>(
      "SELECT user_id FROM memberships WHERE tenant_id=$1 AND role='instructor'",
      [ws.tenantId],
    );
  ctx = {
    role: "instructor",
    locale: "en",
    tenantId: ws.tenantId,
    userId: rows[0].user_id,
    courseId: "CET351",
  };
  const faculty = await catalogAction(ctx, {
    action: "create-faculty",
    name: "Synthetic university",
  });
  if (!("id" in faculty)) throw new Error("Expected faculty");
  const major = await catalogAction(ctx, {
    action: "create-major",
    name: "Synthetic curriculum",
    facultyId: faculty.id,
  });
  if (!("id" in major)) throw new Error("Expected major");
  for (const [code, title] of [
    ["M1", "Math 1"],
    ["ML", "Machine Learning"],
    ["NN", "Neural Networks"],
    ["AR", "Arabic Grammar"],
  ]) {
    const course = await catalogAction(ctx, {
      action: "create-course",
      code,
      title,
      majorId: major.id,
    });
    if (!("id" in course)) throw new Error("Expected course");
    courses[code] = course.id;
  }
  // Math is deliberately in another major: discovery must depend on file
  // evidence and access, never on the academic-structure boundary.
  const mathMajor = await catalogAction(ctx, {action:"create-major",facultyId:faculty.id,name:"Mathematics department"});
  if (!("id" in mathMajor)) throw new Error("Expected Math major");
  await catalogAction(ctx, {action:"assign-course",courseId:courses.M1,majorId:mathMajor.id});
  await catalogAction(ctx, {action:"assign-course",courseId:courses.ML,majorId:mathMajor.id});
});
afterAll(() => db.close());
it("keeps a cited source label when multiple courses teach the same external prerequisite", async () => {
  const shared = "Shared AI foundation fixture", target = "ML method fixture";
  const majorId = (await db.tenant(ctx.tenantId).query<{id:string}>("SELECT data->>'majorId' id FROM records WHERE tenant_id=$1 AND course_id=$2 AND kind='course'",[ctx.tenantId,courses.NN])).rows[0].id;
  const sources: {code: string; evidence: string; lecture: string}[] = [];
  for (const code of ["AI-ORIGINAL", "AI-DUPLICATE", "ML-DEPENDENT"]) {
    const created = await catalogAction(ctx, {action:"create-course",code,title:code,majorId});
    if (!("id" in created)) throw new Error("Expected course");
    courses[code] = created.id;
    const context = {...ctx,courseId:created.id};
    const upload = await importExtractedPages(context, {mode:"lecture",title:code,pages:[{page:1,text:`${shared} explains intelligent systems. ${target} requires this foundation.`}]});
    await approvePendingUmbrella(context, upload.id);
    const evidence = (await db.tenant(ctx.tenantId).query<{id:string}>("SELECT id FROM evidence_chunks WHERE tenant_id=$1 AND version_id=$2",[ctx.tenantId,upload.id])).rows[0].id;
    sources.push({code,evidence,lecture:upload.sourceKey});
    await publish(code, code === "ML-DEPENDENT" ? [shared,target] : [shared], code === "ML-DEPENDENT" ? [shared] : [], code === "ML-DEPENDENT" ? [{from:shared,to:target,type:"prerequisite",evidenceIds:[evidence]}] : [], {[code === "ML-DEPENDENT" ? target : shared]:[evidence]});
  }
  const dependent = {...ctx,courseId:courses["ML-DEPENDENT"]};
  const read = () => readKnowledgeGraph(dependent,new URLSearchParams({kind:"lecture",courseId:dependent.courseId,id:sources[2].lecture}));
  const detail = await read();
  if (!("requirements" in detail)) throw new Error("Expected requirements");
  expect(detail.requirements?.[0].course?.id).toBe(courses["AI-ORIGINAL"]);
  const map = await readKnowledgeGraph(dependent,new URLSearchParams({level:"concept",courseId:dependent.courseId,lectureId:sources[2].lecture}));
  if (!("nodes" in map)) throw new Error("Expected graph");
  expect(map.nodes.find(n=>n.id===shared)?.sourceCourse?.id).toBe(courses["AI-ORIGINAL"]);
  // A dependent concept taught only in the other course is also navigable,
  // although it has no membership or prerequisite edge in the current course.
  const remoteOnly = "AI consumer fixture";
  await publish("AI-ORIGINAL", [shared,target,remoteOnly], [target], [{from:target,to:remoteOnly,type:"prerequisite",evidenceIds:[sources[0].evidence]}], {[shared]:[sources[0].evidence],[remoteOnly]:[sources[0].evidence]});
  const relatedMap = await readKnowledgeGraph(dependent,new URLSearchParams({level:"concept",courseId:dependent.courseId,lectureId:sources[2].lecture}));
  if (!("nodes" in relatedMap)) throw new Error("Expected graph");
  expect(relatedMap.nodes.find(n=>n.id===remoteOnly)).toMatchObject({external:true,sourceCourse:{id:courses["AI-ORIGINAL"],lectureId:sources[0].lecture}});
  await db.tenant(ctx.tenantId).query("UPDATE km_memberships SET data=data || jsonb_build_object('importedFrom',$4::text) WHERE tenant_id=$1 AND course_id=$2 AND concept_id=$3",[ctx.tenantId,dependent.courseId,shared,courses["AI-DUPLICATE"]]);
  const explicit = await read();
  if (!("requirements" in explicit)) throw new Error("Expected requirements");
  expect(explicit.requirements?.[0].course?.id).toBe(courses["AI-DUPLICATE"]);
  await db.tenant(ctx.tenantId).query("UPDATE course_access SET active=false WHERE tenant_id=$1 AND user_id=$2 AND course_id=$3",[ctx.tenantId,ctx.userId,courses["AI-DUPLICATE"]]);
  const revoked = await read();
  if (!("requirements" in revoked)) throw new Error("Expected requirements");
  expect(revoked.requirements?.[0].course).toBeUndefined();
  const reference = await importExtractedPages(dependent, {mode:"umbrella",title:"Reference-only background",rightsConfirmed:true,rightsReference:"Original synthetic fixture",pages:[{page:1,text:"Reference background fixture is a supporting definition used by the ML method fixture."}]});
  await approvePendingUmbrella(dependent, reference.id);
  const refEvidence = (await db.tenant(ctx.tenantId).query<{id:string}>("SELECT id FROM evidence_chunks WHERE tenant_id=$1 AND version_id=$2",[ctx.tenantId,reference.id])).rows[0].id;
  const refOnly = "Reference background fixture";
  await publish("ML-DEPENDENT", [target,refOnly], [refOnly], [{from:refOnly,to:target,type:"prerequisite",evidenceIds:[refEvidence]}], {[target]:[sources[2].evidence],[refOnly]:[refEvidence]});
  const referenceMap = await readKnowledgeGraph(dependent,new URLSearchParams({level:"concept",courseId:dependent.courseId,lectureId:sources[2].lecture}));
  if (!("nodes" in referenceMap)) throw new Error("Expected graph");
  const referenceNode = referenceMap.nodes.find(n=>n.id===refOnly);
  expect(referenceNode?.sourceCourse).toBeUndefined();
  expect(referenceNode?.referenceSource).toMatchObject({id:reference.id,courseId:dependent.courseId,page:1});
});
it("discovers readable courses across majors and excludes revoked access", async () => {
  const viewer = {...ctx,courseId:courses.NN};
  expect(await knowledgeCourses(viewer)).toEqual(expect.arrayContaining([courses.M1,courses.ML]));
  await db.tenant(ctx.tenantId).query("UPDATE course_access SET active=false WHERE tenant_id=$1 AND user_id=$2 AND course_id=$3",[ctx.tenantId,ctx.userId,courses.M1]);
  try {
    expect(await knowledgeCourses(viewer)).not.toContain(courses.M1);
  } finally {
    await db.tenant(ctx.tenantId).query("UPDATE course_access SET active=true WHERE tenant_id=$1 AND user_id=$2 AND course_id=$3",[ctx.tenantId,ctx.userId,courses.M1]);
  }
});
it("resolves reviewed dependencies when the dependent course is published first and keeps unrelated courses independent", async () => {
  await publish(
    "NN",
    ["Backpropagation", ...prerequisites],
    prerequisites,
    prerequisitesOf("Backpropagation"),
  );
  await publish("AR", ["Arabic Grammar"]);
  await publish("M1", [...prerequisites.slice(0, 2), "Integration"]);
  await publish("ML", [
    ...prerequisites.slice(2),
    "Reinforcement Learning",
    "Integration",
  ]);
  const detail = await readKnowledgeGraph(
    ctx,
    new URLSearchParams({
      kind: "concept",
      id: "Backpropagation",
      courseId: courses.NN,
    }),
  );
  if (!("relations" in detail)) throw new Error("Expected concept details");
  expect(
    detail.relations
      .filter((r) => r.direction === "in")
      .map((r) => r.node.id)
      .sort(),
  ).toEqual([...prerequisites].sort());
  const grammar = await readKnowledgeGraph(
    ctx,
    new URLSearchParams({
      kind: "concept",
      id: "Arabic Grammar",
      courseId: courses.AR,
    }),
  );
  expect(grammar).toMatchObject({
    relations: [],
    node: { label: { ar: "النحو العربي" } },
  });
  const course = (id: string) =>
    readKnowledgeGraph(ctx, new URLSearchParams({ kind: "course", id }));
  const courseRelation = (id: string, type: string) =>
    expect.objectContaining({ node: expect.objectContaining({ id }), type });
  expect(await course(courses.NN)).toMatchObject({
    relations: expect.arrayContaining([
      courseRelation(courses.ML, "PREREQUISITE_OF"),
    ]),
  });
  expect(await course(courses.ML)).toMatchObject({
    relations: expect.arrayContaining([
      courseRelation(courses.M1, "RELATED_TO"),
    ]),
  });
  expect(await course(courses.AR)).toMatchObject({ relations: [] });
  await catalogAction(ctx, {
    action: "set-related-courses",
    courseId: courses.NN,
    relatedCourses: [courses.AR],
  });
  expect(await course(courses.AR)).toMatchObject({
    relations: [courseRelation(courses.NN, "RELATED_TO")],
  });
  await catalogAction(ctx, {
    action: "set-related-courses",
    courseId: courses.AR,
    relatedCourses: [],
  });
  expect(await course(courses.AR)).toMatchObject({ relations: [] });
  await expect(
    publish(
      "M1",
      ["Backpropagation", "Chain Rule"],
      [],
      [{ from: "Backpropagation", to: "Chain Rule", type: "prerequisite" }],
    ),
  ).rejects.toThrow();
});

it("adds cited requirements from another course to a published lecture without another upload", async () => {
  const nn = { ...ctx, courseId: courses.NN };
  const upload = await importExtractedPages(nn, {
    mode: "lecture",
    title: "Training fixture",
    pages: [
      {
        page: 1,
        text: "Training a neural network with gradient descent uses a loss function to measure prediction error before taking an update step.",
      },
    ],
  });
  await approvePendingUmbrella(nn, upload.id);
  const evidence = (
    await db
      .tenant(nn.tenantId)
      .query<{ id: string }>(
        "SELECT id FROM evidence_chunks WHERE tenant_id=$1 AND version_id=$2",
        [nn.tenantId, upload.id],
      )
  ).rows[0].id;
  await db
    .tenant(nn.tenantId)
    .query(
      "INSERT INTO records(tenant_id,course_id,id,kind,data,created_at) VALUES($1,$2,$3,'graph_release',$4,now()+interval '1 second')",
      [
        nn.tenantId,
        nn.courseId,
        crypto.randomUUID(),
        JSON.stringify({
          graph: {
            concepts: [
              {
                id: "Training",
                label: { en: "Training", ar: "التدريب" },
                aliases: [],
                evidenceIds: [evidence],
                scope: "course",
              },
            ],
            edges: [],
          },
        }),
      ],
    );
  const read = () =>
    readKnowledgeGraph(
      nn,
      new URLSearchParams({
        kind: "lecture",
        id: upload.sourceKey,
        courseId: nn.courseId,
      }),
    );
  const ml = { ...ctx, courseId: courses.ML };
  const mlUpload = await importExtractedPages(ml, {
    mode: "lecture",
    title: "Loss fixture",
    pages: [
      {
        page: 1,
        text: "A loss function measures prediction error. Mean squared error is a loss function that averages the squared differences between predictions and targets.",
      },
    ],
  });
  await approvePendingUmbrella(ml, mlUpload.id);
  const mlEvidence = (
    await db
      .tenant(ml.tenantId)
      .query<{ id: string }>(
        "SELECT id FROM evidence_chunks WHERE tenant_id=$1 AND version_id=$2",
        [ml.tenantId, mlUpload.id],
      )
  ).rows[0].id;
  const mlEdge = {
    from: "Loss Function",
    to: "Mean Squared Error",
    type: "prerequisite",
    evidenceIds: [mlEvidence],
  };
  // The prerequisite is taught in ML, without a course-level dependency.
  const mlGraph = {
    concepts: ["Loss Function", "Mean Squared Error"].map((id) => ({
      id,
      label: { en: id, ar: id },
      aliases: [],
      scope: "course",
      evidenceIds: [mlEvidence],
    })),
    edges: [mlEdge],
  };
  await db
    .tenant(ml.tenantId)
    .query(
      "INSERT INTO records(tenant_id,course_id,id,kind,data) VALUES($1,$2,$3,'knowledge_proposal',$4)",
      [
        ml.tenantId,
        ml.courseId,
        crypto.randomUUID(),
        JSON.stringify({ status: "approved", graph: mlGraph }),
      ],
    );
  expect((await publishKnowledge(ml)).recheckCourses.sort()).toEqual([nn.courseId, ml.courseId].sort());
  expect(await listJobs(ml)).toMatchObject([{status:"queued", documents:[{recheckPublished:true, automatic:true}]}]);
  expect(await listJobs(nn)).toMatchObject([
    {
      status: "queued",
      documents: [
        { versionId: upload.id, recheckPublished: true, automatic: true },
      ],
    },
  ]);
  expect((await publishKnowledge(ml)).recheckCourses).toEqual([]);
  expect(await listJobs(nn)).toHaveLength(1);
  expect(await read()).toMatchObject({ requirements: [] });
  const proposal = await extractPrerequisites(
    nn,
    {
      modelId: "cross-course-fixture",
      async generate({ payload }) {
        expect(payload).not.toHaveProperty("evidence");
        expect(payload).toMatchObject({
          candidates: expect.arrayContaining([
            expect.objectContaining({
              key: "Loss Function",
              taughtInCourse: "ML",
            }),
          ]),
        });
        return {
          tokens: 10,
          value: {
            foundations: [],
            edges: [
              {
                from: "Loss Function",
                to: "Training",
                type: "prerequisite",
                evidenceIds: [evidence],
                reason: {
                  en: "Training uses a loss function",
                  ar: "التدريب يعتمد على دالة الخسارة",
                },
              },
            ],
          },
        };
      },
    },
    {
      lectureSourceKey: upload.sourceKey,
      lectureOnlyAllowed: true,
      recheckPublished: true,
    },
  );
  expect(await read()).toMatchObject({ requirements: [] });
  await reviewPrerequisiteEdges(nn, {
    id: proposal.id,
    accept: [{ from: "Loss Function", to: "Training" }],
  });
  expect((await publishKnowledge(nn)).recheckCourses).toEqual([]);
  expect(await read()).toMatchObject({
    requirements: [
      {
        concept: { id: "Loss Function" },
        target: { id: "Training" },
        course: { id: courses.ML },
        evidence: { id: upload.id, page: 1 },
      },
    ],
  });
  const nnMap = await readKnowledgeGraph(
    nn,
    new URLSearchParams({
      level: "concept",
      courseId: nn.courseId,
      lectureId: upload.sourceKey,
    }),
  );
  if (!("nodes" in nnMap)) throw new Error("Expected lecture graph");
  expect(nnMap.nodes.find((n) => n.id === "Loss Function")).toMatchObject({
    external: true,
    sourceCourse: {
      id: ml.courseId,
      lectureId: mlUpload.sourceKey,
      code: "ML",
      label: { en: "Machine Learning" },
    },
  });
  expect(nnMap.edges).toContainEqual({
    from: "Loss Function",
    to: "Training",
    type: "PREREQUISITE_OF",
  });
  const focused = await readKnowledgeGraph(
    ml,
    new URLSearchParams({
      level: "concept",
      courseId: ml.courseId,
      lectureId: mlUpload.sourceKey,
      focus: "Mean Squared Error",
    }),
  );
  if (!("nodes" in focused)) throw new Error("Expected source lecture graph");
  expect(focused.nodes[1]).toMatchObject({
    id: "Mean Squared Error",
    external: false,
  });

  // A sibling can also teach this concept. ML's own published lecture still owns its local prerequisite.
  await publish(
    "NN",
    ["Loss Function", "Training"],
    [],
    [
      {
        from: "Loss Function",
        to: "Training",
        type: "prerequisite",
        evidenceIds: [evidence],
      },
    ],
    { "Loss Function": [evidence], Training: [evidence] },
  );
  const mlDetail = await readKnowledgeGraph(
    ml,
    new URLSearchParams({
      kind: "lecture",
      courseId: ml.courseId,
      id: mlUpload.sourceKey,
    }),
  );
  if (!("requirements" in mlDetail))
    throw new Error("Expected lecture requirements");
  expect(mlDetail.requirements).toHaveLength(1);
  expect(mlDetail.requirements?.[0]).toMatchObject({
    concept: { id: "Loss Function", courseId: ml.courseId },
    target: { id: "Mean Squared Error" },
  });
  expect(mlDetail.requirements?.[0].course).toBeUndefined();
  const mlMap = await readKnowledgeGraph(
    ml,
    new URLSearchParams({
      level: "concept",
      courseId: ml.courseId,
      lectureId: mlUpload.sourceKey,
    }),
  );
  if (!("nodes" in mlMap)) throw new Error("Expected lecture graph");
  const mlConcept = mlMap.nodes.find((n) => n.id === "Loss Function");
  expect(mlConcept).toMatchObject({ external: false, courseId: ml.courseId });
  expect(mlConcept?.sourceCourse).toBeUndefined();
  const reference = await importExtractedPages(ml, {
    mode: "umbrella",
    title: "Training companion",
    rightsConfirmed: true,
    rightsReference: "Synthetic fixture",
    pages: [
      {
        page: 1,
        text: "Training with a loss function gives a numerical objective for the model to minimize.",
      },
    ],
  });
  await approvePendingUmbrella(ml, reference.id);
  expect((await publishKnowledge(ml)).recheckCourses.sort()).toEqual([nn.courseId, ml.courseId].sort());
  expect(await listJobs(nn)).toHaveLength(2);
  expect((await publishKnowledge(ml)).recheckCourses).toEqual([]);
  expect((await queueExistingKnowledge(ml)).sort()).toEqual([nn.courseId, ml.courseId].sort());
  expect(await queueExistingKnowledge(ml)).toEqual([]);
  const draft = await importExtractedPages(ml, {
    mode: "lecture",
    title: "Unpublished practice",
    pages: [
      {
        page: 1,
        text: "This new practice source provides a separate example for a future lecture.",
      },
    ],
  });
  expect(await listBuildDrafts(ml)).toMatchObject([
    { id: draft.id, removed: false },
  ]);
  await changeBuildDraft(ml, draft.id, true);
  expect(await listBuildDrafts(ml)).toMatchObject([
    { id: draft.id, removed: true },
  ]);
  await changeBuildDraft(ml, draft.id, false);
  expect(await listBuildDrafts(ml)).toMatchObject([
    { id: draft.id, removed: false },
  ]);
  const draftRef = await importExtractedPages(ml, {
    mode: "umbrella",
    title: "Unpublished practice reference",
    rightsConfirmed: true,
    rightsReference: "Synthetic fixture",
    pages: [
      {
        page: 1,
        text: "A separate companion excerpt prepared for the next practice session.",
      },
    ],
  });
  await changeBuildDraft(ml, draftRef.id, true);
  expect(await listBuildDrafts(ml)).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        id: draftRef.id,
        role: "umbrella",
        removed: true,
      }),
    ]),
  );
  await expect(changeBuildDraft(ml, mlUpload.id, true)).rejects.toMatchObject({
    code: "draft_in_use",
  });
});
