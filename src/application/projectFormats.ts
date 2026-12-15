export type ProjectFormatId = "landscape" | "vertical" | "square" | "portrait" | "classic";

export interface ProjectFormat {
  id: ProjectFormatId;
  label: string;
  ratio: string;
  width: number;
  height: number;
  use: string;
}

export const PROJECT_FORMATS: readonly ProjectFormat[] = [
  { id: "landscape", label: "YouTube 横式", ratio: "16:9", width: 1920, height: 1080, use: "YouTube 长片、电脑屏幕" },
  { id: "vertical", label: "Shorts／Reels", ratio: "9:16", width: 1080, height: 1920, use: "手机直式短影音" },
  { id: "square", label: "正方形", ratio: "1:1", width: 1080, height: 1080, use: "社群贴文、方形广告" },
  { id: "portrait", label: "直式贴文", ratio: "4:5", width: 1080, height: 1350, use: "Instagram 动态墙" },
  { id: "classic", label: "经典横式", ratio: "4:3", width: 1440, height: 1080, use: "演示文稿、复古图像" },
] as const;

export function projectFormatLabel(width: number, height: number): string {
  const known = PROJECT_FORMATS.find((format) => format.width === width && format.height === height);
  return known ? `${known.ratio} · ${known.label}` : `${width}:${height} · 自订`;
}
