/** Visible plugin text in the interface language (ctx.language). */
export type Language = "en" | "zh";

let current: Language = "en";

export function setLanguage(language: unknown): void {
  current = language === "zh" ? "zh" : "en";
}

export function language(): Language {
  return current;
}

const en = {
  // Actions and the surface
  draw: "Draw",
  drawUnsent: "Draw (unsent)",
  undoDrawing: "Undo drawing",
  togglePenEraser: "Toggle pen/eraser",
  hand: "Hand",
  drawingPad: "Drawing pad",
  // The sheet
  pen: "Pen",
  eraser: "Eraser",
  undo: "Undo",
  clear: "Clear",
  drawingSheet: "Drawing sheet",
  frozenReference: "Frozen question reference",
  canvasHint: "Draw with a mouse or pen; pan with Hand or a right mouse drag",
  toolbar: (tool: string) => `Drawing tools. ${tool} selected.`,
  preparing: "Preparing drawing sheet…",
  prepareFailed: (cause: string) => `Could not prepare the drawing background. ${cause} Close and reopen Draw to try again.`,
  // The question reference drawn onto the sheet (as the host's question card shows it)
  reference: {
    problem: "Problem", probe: "Probe", recall: "Recall", prediction: "Prediction",
    check: "Check", explain: "Explain", question: "Question",
  },
  selectAll: " · select all that apply",
  dontKnow: "I don't know",
  other: "Other…",
  // Errors the learner sees
  noSessionView: "This Lumen Study build does not expose the session view context required by Drawing Pad.",
  sheetReset: "The captured drawing sheet was reset. Review the current input and submit again.",
  noCanvas: "Could not create the drawing canvas.",
  readCanvas: "Could not read the drawing canvas.",
  sheetHidden: "The drawing sheet is not visible.",
  noBrowserDrawing: "Drawing is unavailable in this browser.",
  referenceHidden: "The question reference is not visible.",
  referenceIncomplete: "Could not capture the complete question reference.",
  noInk: "No visible ink could be captured. Your drawing has been kept.",
  noInkAtScale: "No visible ink could be captured at the export resolution. Your drawing has been kept.",
  exportFailed: "Could not export your drawing. Your drawing has been kept.",
  encodeFailed: "Could not encode your drawing. Your drawing has been kept.",
  boundsFailed: "The drawing bounds cannot be exported. Your drawing has been kept.",
  problemUnconfirmed: "Could not confirm the current practice problem. Your drawing has been kept.",
  // Settings
  darkInk: "Dark mode ink color", lightInk: "Light mode ink color",
  inkHint: "Six-digit hex color. Recolors all unsent ink when this app theme mode is active.",
  inkInvalid: "Use a six-digit hex color, for example #facc15.",
  scale: "Image scale",
  scaleHint: "Export percentage (default 50%). Applied before the fixed 2000 × 2000 pixel cap. Does not change the drawing surface.",
  scaleInvalid: "Enter a percentage greater than 0 and at most 100.",
};

export type Strings = typeof en;

// Typed as Strings so a missing or extra Chinese key fails the typecheck.
const zh: Strings = {
  draw: "画图",
  drawUnsent: "画图（未发送）",
  undoDrawing: "撤销笔迹",
  togglePenEraser: "切换画笔/橡皮",
  hand: "抓手",
  drawingPad: "画板",
  pen: "画笔",
  eraser: "橡皮",
  undo: "撤销",
  clear: "清空",
  drawingSheet: "画纸",
  frozenReference: "题目参考图（已固定）",
  canvasHint: "用鼠标或手写笔作画；用抓手或按住鼠标右键拖动来平移",
  toolbar: (tool: string) => `绘图工具。当前：${tool}。`,
  preparing: "正在准备画纸…",
  prepareFailed: (cause: string) => `无法准备画纸背景。${cause} 请关闭后重新打开「画图」再试。`,
  reference: {
    problem: "题目", probe: "摸底", recall: "回忆", prediction: "预测",
    check: "检验", explain: "解释", question: "提问",
  },
  selectAll: " · 可多选",
  dontKnow: "我不知道",
  other: "其他…",
  noSessionView: "当前版本的 Lumen Study 没有提供画板所需的会话视图信息。",
  sheetReset: "截取时的画纸已被重置。请检查当前输入后重新提交。",
  noCanvas: "无法创建画布。",
  readCanvas: "无法读取画布。",
  sheetHidden: "画纸当前不可见。",
  noBrowserDrawing: "这个浏览器无法使用画板。",
  referenceHidden: "题目参考图当前不可见。",
  referenceIncomplete: "无法完整截取题目参考图。",
  noInk: "没有截取到可见的笔迹。你的画已保留。",
  noInkAtScale: "按导出分辨率没有截取到可见的笔迹。你的画已保留。",
  exportFailed: "无法导出你的画。你的画已保留。",
  encodeFailed: "无法编码你的画。你的画已保留。",
  boundsFailed: "画的范围无法导出。你的画已保留。",
  problemUnconfirmed: "无法确认当前的练习题。你的画已保留。",
  darkInk: "深色模式墨水颜色", lightInk: "浅色模式墨水颜色",
  inkHint: "六位十六进制颜色。应用处于这种主题时，会给所有未发送的笔迹换成这个颜色。",
  inkInvalid: "请填六位十六进制颜色，例如 #facc15。",
  scale: "图片缩放",
  scaleHint: "导出时的百分比（默认 50%），在 2000 × 2000 像素的上限之前应用，不改变画板本身。",
  scaleInvalid: "请输入大于 0、不超过 100 的百分比。",
};

const STRINGS: Record<Language, Strings> = { en, zh };

export function t(): Strings {
  return STRINGS[current];
}
