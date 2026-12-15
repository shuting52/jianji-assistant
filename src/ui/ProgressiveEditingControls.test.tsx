import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AgentPanel } from "./AgentPanel";
import { EditingProfilePicker } from "./EditingProfilePicker";
import { CLIP_TOOL_ITEMS, CLIP_TOOLS_DEFAULT_OPEN } from "./Inspector";

describe("progressive editing controls", () => {
  it("keeps one compact profile summary while preserving every profile choice", () => {
    const html = renderToStaticMarkup(<EditingProfilePicker
      profile="auto"
      hasVideo
      trackingBusy={false}
      onChange={() => undefined}
      onStartSpeakerDirector={() => undefined}
    />);
    expect(html).toContain("<details");
    expect(html).not.toMatch(/<details[^>]*\sopen(?:=|\s|>)/);
    expect(html).toContain("视频类型：");
    expect((html.match(/role="radio"/g) ?? []).length).toBe(6);
  });

  it("keeps auto edit visible and puts free-form and secondary actions behind one disclosure", () => {
    const html = renderToStaticMarkup(<AgentPanel
      status="准备完成"
      hasMedia
      onSubmit={() => undefined}
      onSemanticAutoEdit={() => undefined}
      onSmartCut={() => undefined}
      onAutomaticCaptions={() => undefined}
      onSceneSplit={() => undefined}
    />);
    expect(html).toContain("data-testid=\"semantic-edit-panel-button\"");
    expect(html).toContain("data-testid=\"agent-panel-disclosure\"");
    expect(html).toContain("自订修改与更多功能");
    expect(html).toContain("data-testid=\"agent-input\"");
    expect(html).not.toMatch(/data-testid="agent-panel-disclosure"[^>]*\sopen(?:=|\s|>)/);
  });

  it("uses one non-duplicated inspector tool strip", () => {
    const labels = CLIP_TOOL_ITEMS.map(([, , label]) => label);
    expect(labels).toEqual(["调整", "文本", "滤镜", "特效", "转场剪法", "遮罩", "画中画"]);
    expect(new Set(labels).size).toBe(labels.length);
    expect(labels).not.toContain("更多");
    expect(CLIP_TOOLS_DEFAULT_OPEN).toBe(false);
  });
});
