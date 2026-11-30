import { describe, expect, it } from "vitest";
import { normalizeWorkspaceCode, workspaceCodeFromFragment } from "../src/lib/workspace-recovery";

describe("workspace recovery across browsers", () => {
  it("removes Arabic text direction marks and copy decoration without changing credential case", () => {
    expect(normalizeWorkspaceCode("\u200F`AbC_def-123\u200B\n456789`\u2069")).toBe("AbC_def-123456789");
    expect(normalizeWorkspaceCode("abc")).not.toBe(normalizeWorkspaceCode("Abc"));
  });
  it("reads only explicit workspace fragments and round trips a recovery link", () => {
    const code = "AbC_def-123456789";
    expect(workspaceCodeFromFragment(`#workspace=${encodeURIComponent(code)}`)).toBe(code);
    expect(workspaceCodeFromFragment("#concept=123")).toBeNull();
    expect(workspaceCodeFromFragment("#workspace=%E2%80%8FAbC_def-123456789")).toBe(code);
  });
});
