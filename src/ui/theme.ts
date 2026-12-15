export const EDITOR_THEMES = ["newyear2027"] as const;

export type EditorTheme = (typeof EDITOR_THEMES)[number];

export const THEME_STORAGE_KEY = "jianji.editor-theme";

export const THEME_PARITY_CONTRACT = Object.freeze({
  schema: "editkin.theme-parity/v1",
  mechanism: "root-data-theme-css-custom-properties-only",
  sharedDom: true,
  sharedFeatures: true,
  sharedLayout: true,
  sharedSpacing: true,
  sharedBreakpoints: true,
});

export const THEME_LABELS: Record<EditorTheme, string> = {
  newyear2027: "2027新年",
};

export function normalizeEditorTheme(value: unknown): EditorTheme {
  return typeof value === "string" && EDITOR_THEMES.includes(value as EditorTheme)
    ? value as EditorTheme
    : "newyear2027";
}
