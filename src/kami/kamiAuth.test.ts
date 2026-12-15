import { describe, expect, it } from "vitest";
import { APP_NAME, APP_PACKAGE, formatKamiExpiry, shortMachineCode, tierLabel } from "./kamiAuth";

describe("卡密登录对接", () => {
  it("软件名与包名统一", () => {
    expect(APP_NAME).toBe("剪辑助手工具");
    expect(APP_PACKAGE).toBe("top.jianji.APP");
  });

  it("档位中文标签", () => {
    expect(tierLabel("month")).toBe("月卡");
    expect(tierLabel("forever")).toBe("永久卡");
    expect(tierLabel(undefined)).toBe("授权卡");
  });

  it("机器码短显不暴露完整码", () => {
    expect(shortMachineCode("12345678-90ab-cdef-1234-567890abcdef")).toBe("1234…CDEF");
  });

  it("到期文案为简体", () => {
    const base = { key: "K", machine: "M", verifiedAt: new Date().toISOString() };
    expect(formatKamiExpiry({ ...base, permanent: true })).toBe("永久授权");
    expect(formatKamiExpiry({ ...base, remainingSeconds: 90000 })).toBe("剩余 1 天 1 小时");
    expect(formatKamiExpiry({ ...base, remainingSeconds: 0 })).toBe("已过期");
  });
});
