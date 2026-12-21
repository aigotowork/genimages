import { describe, expect, it } from "vitest";
import {
  filterPatterns,
  FrameTrace,
  type StateFrameSample,
  t,
  type PatternInvariant,
} from "../src/domain/contracts";

const label = { zh: "搜索", en: "Search" };
const check = { key: "empty_and_edge_state.1__reset", value: false, label };
const baseline = {
  frameType: "keyframe", frameId: "I", sceneId: "library", sceneLabel: label,
  fromFrameId: null, viaUxId: null, viewport: "390x844", runtimeState: { search: label, grid: label },
  cognition: label, frictionDelta: "smooth", assertions: [check],
} satisfies StateFrameSample;
const waypoint = { ...baseline, frameType: "waypoint", frameId: "T", fromFrameId: "I" } as const;
const delta = {
  frameType: "delta", frameId: "P", sceneId: "library", sceneLabel: label,
  fromFrameId: "T", viaUxId: "library.search.submit", baseFrameId: "I", focusScope: "empty",
  changes: { grid: null, empty: label }, cognition: label, frictionDelta: "mismatch", assertions: [check],
} satisfies StateFrameSample;

describe("StateFrame evidence", () => {
  const trace = new FrameTrace([baseline, waypoint, delta]);
  it("inherits from the base, not the previous waypoint", () => {
    expect(trace.resolve("P").runtimeState).toEqual({ search: label, empty: label });
    expect(trace.resolve("I").runtimeState).toHaveProperty("grid");
    expect(() => new FrameTrace([baseline, waypoint, { ...delta, baseFrameId: "T" }])).toThrow(/I\/P/);
  });
  it("does not count inherited facts as retests", () => {
    const next = new FrameTrace([baseline, waypoint, { ...delta, assertions: [] }]);
    expect(next.resolve("P").assertions.get(check.key)?.value).toBe(false);
    expect(trace.diff(next).partialChecks[0].notRetested).toEqual([check.key]);
    expect(trace.diff(next).changes).toHaveLength(0);
  });
  it("separates viewport coverage and identifies opposing signals", () => {
    const other = new FrameTrace([{ ...baseline, viewport: "1440x900" }, waypoint, delta]);
    expect(trace.diff(other).notRetested).toEqual(["library::390x844::baseline", "library::390x844::empty"]);
    const next = new FrameTrace([baseline, waypoint, { ...delta, frictionDelta: "frustrated", assertions: [{ ...check, value: true }] }]);
    expect(trace.diff(next).changes[0].status).toBe("mixed");
  });
});

const SAMPLE_PATTERNS: PatternInvariant[] = [
  {
    code: "P01",
    id: "gallery_queue",
    name: { zh: "沉浸式队列看图器", en: "Immersive Gallery Queue" },
    scenario: { zh: "高频看图与细节检视", en: "High-frequency media review" },
    lenses: ["L1", "L2", "L3"],
    rules: [
      {
        ruleId: "gallery_queue.1",
        lenses: ["L1"],
        title: { zh: "1-click 直达", en: "1-click entry" },
        detail: { zh: "点击图片直接进入", en: "Click media directly to enter" },
      },
    ],
  },
  {
    code: "P10",
    id: "empty_and_edge_state",
    name: { zh: "空态与边界兜底", en: "Empty & Edge States" },
    scenario: { zh: "无搜索结果、窄屏断点", en: "Zero hits and narrow viewports" },
    lenses: ["L2", "L4"],
    rules: [
      {
        ruleId: "empty_and_edge_state.1",
        lenses: ["L2", "L4"],
        title: { zh: "明确原因 + 下一步动作", en: "Clear cause + next action" },
        detail: { zh: "说明为空原因并提供重置", en: "Explain cause and offer reset" },
      },
    ],
  },
];

describe("site domain contracts", () => {
  it("resolves localized text by locale", () => {
    expect(t({ zh: "中文", en: "English" }, "zh")).toBe("中文");
    expect(t({ zh: "中文", en: "English" }, "en")).toBe("English");
  });

  it("filters patterns by lens and bilingual keyword", () => {
    expect(filterPatterns(SAMPLE_PATTERNS, "", "ALL", "zh")).toHaveLength(2);
    expect(filterPatterns(SAMPLE_PATTERNS, "", "L4", "zh").map((p) => p.code)).toEqual(["P10"]);
    expect(filterPatterns(SAMPLE_PATTERNS, "gallery_queue.1", "ALL", "en").map((p) => p.code)).toEqual(["P01"]);
    expect(filterPatterns(SAMPLE_PATTERNS, "窄屏", "L2", "zh").map((p) => p.code)).toEqual(["P10"]);
    expect(filterPatterns(SAMPLE_PATTERNS, "nonexistent", "ALL", "en")).toHaveLength(0);
  });
});
