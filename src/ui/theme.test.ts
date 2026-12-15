import { describe, expect, it } from "vitest";
import { normalizeEditorTheme } from "./theme";

describe("editor themes", () => {
  it("accepts the 2027 New Year theme", () => {
    expect(normalizeEditorTheme("newyear2027")).toBe("newyear2027");
  });

  it("fails safely to the 2027 New Year default", () => {
    expect(normalizeEditorTheme("unknown")).toBe("newyear2027");
    expect(normalizeEditorTheme(null)).toBe("newyear2027");
  });
});
