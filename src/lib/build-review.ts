/** Approval is a saved draft until publication succeeds. Include every approved
 * extraction because publish merges them all, including earlier failed attempts. */
export function recoverableBuildProposals<T extends { id: string; data: { status: string; kind?: string } }>(
  proposals: T[], documentIds: Set<string>,
): T[] {
  return proposals.filter(p =>
    (documentIds.has(p.id) && ["pending", "approved"].includes(p.data.status)) ||
    (p.data.status === "approved" && p.data.kind === "prerequisite-extraction"),
  );
}
