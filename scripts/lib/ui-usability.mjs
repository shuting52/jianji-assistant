const EXPECTED_THEMES = {
  sky: "#175cd3",
  candy: "#b11e55",
  volt: "#8bbf65",
};

export function assessUiMeasurement(measurement) {
  const findings = [];
  const fail = (code, message, details) => findings.push({ status: "FAIL", code, message, details });
  const pass = (code, message) => findings.push({ status: "PASS", code, message });

  const overflowX = measurement.document.scrollWidth - measurement.document.clientWidth;
  const overflowY = measurement.document.scrollHeight - measurement.document.clientHeight;
  if (overflowX > 0 || overflowY > 0) fail("document-overflow", "编辑器文档层不得溢出", { overflowX, overflowY });
  else pass("document-overflow", "文档层无水平或垂直溢出");

  const missingFlow = Object.entries(measurement.primaryFlow).filter(([, visible]) => !visible).map(([name]) => name);
  if (missingFlow.length) fail("primary-flow", "四步主流程必须直接可见", { missingFlow });
  else pass("primary-flow", "加入素材、自动剪辑、拖拽微调、输出视频皆直接可见");

  const welcomeMode = measurement.workspaceMode === "welcome";
  const expectedBeginnerActions = welcomeMode ? ["加入视频"] : ["加入素材", "一键自动完成", "输出视频"];
  const wrongBeginnerActions = measurement.beginnerActions.length !== expectedBeginnerActions.length
    || expectedBeginnerActions.some((label) => !measurement.beginnerActions.some((actual) => actual.includes(label)));
  if (wrongBeginnerActions) fail("beginner-actions", welcomeMode ? "首次画面只能有一个清楚的主行动" : "剪辑工作区只能有三个清楚的主行动", { expectedBeginnerActions, actual: measurement.beginnerActions });
  else pass("beginner-actions", welcomeMode ? "首次画面的单一主行动正确" : "剪辑工作区的三个主行动正确");

  const decisionLimit = welcomeMode ? 6 : 14;
  if (measurement.visibleDecisionCount > decisionLimit) fail("decision-density", `目前画面同时可见的操作选择不得超过 ${decisionLimit} 个`, { workspaceMode: measurement.workspaceMode, visibleDecisionCount: measurement.visibleDecisionCount });
  else pass("decision-density", "目前画面的操作选择密度符合新手模式");

  const disabledDecisionLimit = welcomeMode ? 0 : 3;
  if ((measurement.disabledDecisionCount ?? 0) > disabledDecisionLimit) fail("disabled-clutter", `目前画面不可操作的提示控制不得超过 ${disabledDecisionLimit} 个`, { workspaceMode: measurement.workspaceMode, disabledDecisionCount: measurement.disabledDecisionCount });
  else pass("disabled-clutter", "不可操作的流程提示数量符合新手模式");

  if (welcomeMode) {
    const firstProject = measurement.firstProject ?? {};
    if (!firstProject.welcomeVisible || firstProject.editorChromeVisible) {
      fail("welcome-focus", "尚未加入视频时只显示开始画面，不得同时展开检查器与时间轴", firstProject);
    } else pass("welcome-focus", "首次画面已隐藏专业剪辑工作区");
    if (firstProject.displayedUserAssetCount !== 0 || firstProject.demoListedAsUserMedia) {
      fail("demo-isolation", "示范素材不得计入或显示成用户视频", firstProject);
    } else pass("demo-isolation", "示范素材与用户素材已清楚分离");
    if (firstProject.currentStep !== 1) fail("welcome-workflow-state", "尚未加入视频时流程必须停在第 1 步", firstProject);
    else pass("welcome-workflow-state", "首次画面正确停在第 1 步");
  }

  if (measurement.visibilityFixture.collapsed !== 1 || measurement.visibilityFixture.opened !== 2) fail("visibility-calibration", "可见操作量尺必须排除收合区内容", measurement.visibilityFixture);
  else pass("visibility-calibration", "收合／展开操作的可见性量尺已校准");

  const undersized = measurement.primaryControls.filter((control) => control.height < 40 || control.width < 40);
  if (undersized.length) fail("primary-control-size", "主要操作必须至少 40×40 CSS px", { undersized });
  else pass("primary-control-size", "主要操作皆达 40×40 CSS px");

  const smallText = Object.entries(measurement.fontSamples).filter(([, pixels]) => Number.isFinite(pixels) && pixels < 12).map(([name, pixels]) => ({ name, pixels }));
  if (smallText.length) fail("core-font-size", "内核操作文本不得小于 12px", { smallText });
  else pass("core-font-size", "内核区域文本皆至少 12px");

  const wrongThemes = Object.entries(EXPECTED_THEMES).filter(([name, accent]) => measurement.themeSamples[name] !== accent);
  if (wrongThemes.length || measurement.persistedTheme !== "sky") {
    fail("theme-contract", "三套主题与保存状态必须符合产品 token", { wrongThemes, persistedTheme: measurement.persistedTheme });
  } else pass("theme-contract", "蓝白、粉白、黑绿主题 token 与保存状态正确");

  const lowContrast = Object.entries(measurement.themeTokens).flatMap(([theme, tokens]) => {
    const pairs = [
      ["ink", tokens.ink, tokens.surface],
      ["soft", tokens.soft, tokens.surface],
      ["muted", tokens.muted, tokens.surface],
      ["accentButton", tokens.accentInk, tokens.accent],
    ];
    return pairs.map(([role, foreground, background]) => ({ theme, role, ratio: contrastRatio(foreground, background) })).filter((item) => item.ratio < 4.5);
  });
  if (lowContrast.length) fail("theme-contrast", "内核文本与按钮对比必须至少 4.5:1", { lowContrast });
  else pass("theme-contrast", "三套主题的内核文本与按钮对比皆至少 4.5:1");

  if (measurement.advancedOpen !== 0) fail("progressive-disclosure", "高级调整默认必须收合", { advancedOpen: measurement.advancedOpen });
  else pass("progressive-disclosure", "高级调整默认收合");

  return { status: findings.some((finding) => finding.status === "FAIL") ? "BLOCK" : "GREEN", findings };
}

export function selfTestUiUsability() {
  const shared = {
    document: { clientWidth: 1280, scrollWidth: 1280, clientHeight: 720, scrollHeight: 720 },
    primaryFlow: { import: true, agent: true, fineTune: true, export: true },
    visibilityFixture: { collapsed: 1, opened: 2 },
    fontSamples: { toolbar: 12, inspector: 12, timeline: 12, status: 12 },
    themeSamples: { ...EXPECTED_THEMES },
    themeTokens: {
      sky: { ink: "#172033", soft: "#3c485c", muted: "#5b6678", surface: "#ffffff", accent: "#175cd3", accentInk: "#ffffff" },
      candy: { ink: "#2b1f24", soft: "#56444b", muted: "#6f5b63", surface: "#ffffff", accent: "#b11e55", accentInk: "#ffffff" },
      volt: { ink: "#f2f6f3", soft: "#cbd4ce", muted: "#a3afa7", surface: "#151b17", accent: "#8bbf65", accentInk: "#10180d" },
    },
    persistedTheme: "sky",
    advancedOpen: 0,
  };
  const valid = {
    ...shared,
    workspaceMode: "editor",
    beginnerActions: ["加入素材", "一键自动完成", "输出视频"],
    visibleDecisionCount: 12,
    disabledDecisionCount: 0,
    primaryControls: [{ name: "import", width: 100, height: 44 }],
  };
  const validWelcome = {
    ...shared,
    workspaceMode: "welcome",
    beginnerActions: ["加入视频开始剪"],
    visibleDecisionCount: 4,
    disabledDecisionCount: 0,
    primaryControls: [{ name: "import", width: 260, height: 58 }],
    firstProject: { welcomeVisible: true, editorChromeVisible: false, displayedUserAssetCount: 0, demoListedAsUserMedia: false, currentStep: 1 },
  };
  if (assessUiMeasurement(valid).status !== "GREEN") throw new Error("UI evaluator rejected its valid control");
  if (assessUiMeasurement(validWelcome).status !== "GREEN") throw new Error("UI evaluator rejected its valid welcome control");
  const mutations = [
    ["document-overflow", { document: { ...valid.document, scrollWidth: 1281 } }],
    ["primary-flow", { primaryFlow: { ...valid.primaryFlow, agent: false } }],
    ["beginner-actions", { beginnerActions: ["加入素材", "输出视频"] }],
    ["decision-density", { visibleDecisionCount: 15 }],
    ["disabled-clutter", { disabledDecisionCount: 4 }],
    ["visibility-calibration", { visibilityFixture: { collapsed: 2, opened: 2 } }],
    ["primary-control-size", { primaryControls: [{ name: "import", width: 39, height: 40 }] }],
    ["core-font-size", { fontSamples: { ...valid.fontSamples, timeline: 11 } }],
    ["theme-contract", { themeSamples: { ...valid.themeSamples, candy: "#000000" } }],
    ["theme-contrast", { themeTokens: { ...valid.themeTokens, sky: { ...valid.themeTokens.sky, muted: "#dddddd" } } }],
    ["progressive-disclosure", { advancedOpen: 1 }],
  ];
  for (const [expectedCode, patch] of mutations) {
    const measured = { ...valid, ...patch };
    const report = assessUiMeasurement(measured);
    if (report.status !== "BLOCK" || !report.findings.some((finding) => finding.code === expectedCode && finding.status === "FAIL")) {
      throw new Error(`UI evaluator missed ${expectedCode}`);
    }
  }
  const welcomeMutations = [
    ["beginner-actions", { beginnerActions: ["加入视频开始剪", "输出视频"] }],
    ["decision-density", { visibleDecisionCount: 7 }],
    ["welcome-focus", { firstProject: { ...validWelcome.firstProject, editorChromeVisible: true } }],
    ["demo-isolation", { firstProject: { ...validWelcome.firstProject, displayedUserAssetCount: 1, demoListedAsUserMedia: true } }],
    ["welcome-workflow-state", { firstProject: { ...validWelcome.firstProject, currentStep: 2 } }],
  ];
  for (const [expectedCode, patch] of welcomeMutations) {
    const measured = { ...validWelcome, ...patch };
    const report = assessUiMeasurement(measured);
    if (report.status !== "BLOCK" || !report.findings.some((finding) => finding.code === expectedCode && finding.status === "FAIL")) {
      throw new Error(`UI evaluator missed welcome ${expectedCode}`);
    }
  }
  return { status: "GREEN", detected: [...mutations, ...welcomeMutations].map(([code]) => code), negativeControl: "PASS" };
}

function contrastRatio(foreground, background) {
  const first = relativeLuminance(foreground);
  const second = relativeLuminance(background);
  return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05);
}

function relativeLuminance(hex) {
  const channels = hex.slice(1).match(/../g)?.map((value) => Number.parseInt(value, 16) / 255);
  if (!channels || channels.length !== 3) return 0;
  const [red, green, blue] = channels.map((value) => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}
