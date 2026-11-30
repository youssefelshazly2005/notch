/** Ignore copy/paste decoration, while preserving the case-sensitive credential. */
export function normalizeWorkspaceCode(value: string): string {
  return value.replace(/[\s\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF`]/g, "");
}

export function workspaceCodeFromFragment(fragment: string): string | null {
  const value = new URLSearchParams(fragment.replace(/^#/, "")).get("workspace");
  return value === null ? null : normalizeWorkspaceCode(value);
}
