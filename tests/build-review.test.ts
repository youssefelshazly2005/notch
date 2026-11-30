import { describe, it, expect } from "vitest";
import { recoverableBuildProposals } from "../src/lib/build-review";

describe("build review recovery", () => {
  it("reopens saved approvals after publication failed without extracting again", () => {
    const graph = { concepts: [{id: "a"}], edges: [] };
    const proposal = {id:"lecture", data:{status:"approved", kind:"prerequisite-extraction", graph}};
    expect(recoverableBuildProposals([proposal], new Set(["lecture"]))[0]).toBe(proposal);
    expect(proposal.data.graph).toBe(graph);
  });
  it("includes older approved extractions that publication would merge, but not published or rejected results", () => {
    const proposals = ["pending", "approved", "published", "rejected"].map(status => ({id:status, data:{status,kind:"prerequisite-extraction"}}));
    expect(recoverableBuildProposals(proposals, new Set(["pending","published","rejected"])).map(p=>p.id)).toEqual(["pending","approved"]);
  });
});
