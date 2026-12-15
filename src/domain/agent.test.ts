import { describe, expect, it } from "vitest";
import { compileAgentInstruction, isAutomaticCaptionInstruction, isSceneSplitInstruction, isSemanticAutoEditInstruction, isSmartCutInstruction } from "./agent";
import { createDemoProject } from "./demo";

describe("high-level agent compiler", () => {
  it("routes silence removal to the asynchronous Smart Cut pipeline", () => {
    expect(isSmartCutInstruction("自动把前面停顿和空白删掉")).toBe(true);
    expect(isSmartCutInstruction("Smart Cut this clip")).toBe(true);
    expect(isSmartCutInstruction("音量 80%")).toBe(false);
  });
  it("routes transcription language to the local automatic caption pipeline", () => {
    expect(isAutomaticCaptionInstruction("帮我自动字幕")).toBe(true);
    expect(isAutomaticCaptionInstruction("transcribe this clip")).toBe(true);
    expect(isAutomaticCaptionInstruction("帮我做中英双语字幕")).toBe(true);
    expect(isAutomaticCaptionInstruction("加字幕：哈啰")).toBe(false);
  });
  it("routes scene detection to the local asynchronous pipeline", () => {
    expect(isSceneSplitInstruction("帮我自动分镜")).toBe(true);
    expect(isSceneSplitInstruction("detect scenes")).toBe(true);
    expect(isSceneSplitInstruction("在这里分割")).toBe(false);
  });
  it("routes highlight requests to the semantic automatic-edit pipeline", () => {
    expect(isSemanticAutoEditInstruction("帮我智能成片，只留下重点")).toBe(true);
    expect(isSemanticAutoEditInstruction("automatic edit this clip")).toBe(true);
    expect(isSemanticAutoEditInstruction("自动分镜")).toBe(false);
  });
  it("compiles natural-language split to one bounded command", () => {
    const plan = compileAgentInstruction(
      createDemoProject(),
      "请在 5 秒切开",
      { selectedClipId: "clip-demo", playhead: 2 },
      "clip-right",
    );
    expect(plan.command).toEqual({
      type: "split_clip",
      clipId: "clip-demo",
      at: 5,
      newClipId: "clip-right",
    });
  });

  it("uses playhead when split time is omitted", () => {
    const plan = compileAgentInstruction(
      createDemoProject(),
      "在这里分割",
      { selectedClipId: "clip-demo", playhead: 3.5 },
      "clip-right",
    );
    expect(plan.command).toMatchObject({ type: "split_clip", at: 3.5 });
  });

  it("fails closed when no clip is selected", () => {
    expect(() => compileAgentInstruction(
      createDemoProject(),
      "删除选择片段",
      { playhead: 0 },
    )).toThrow("先在 Timeline 选一个片段");
  });

  it("adds a caption at an explicit time", () => {
    const plan = compileAgentInstruction(createDemoProject(), "在 3 秒加字幕：哈啰世界", { playhead: 0 }, "clip-caption");
    expect(plan.command).toEqual({
      type: "add_caption",
      caption: { id: "caption-caption", text: "哈啰世界", start: 3, duration: 3 },
    });
  });

  it("compiles simple audio and out-point instructions", () => {
    const project = createDemoProject();
    expect(compileAgentInstruction(project, "音量 65%", { selectedClipId: "clip-demo", playhead: 0 }).command)
      .toEqual({ type: "set_clip_volume", clipId: "clip-demo", volume: 0.65 });
    expect(compileAgentInstruction(project, "删掉后 2 秒", { selectedClipId: "clip-demo", playhead: 0 }).command)
      .toEqual({ type: "trim_clip_end", clipId: "clip-demo", seconds: 2 });
  });
});
