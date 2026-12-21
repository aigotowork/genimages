export type Locale = "zh" | "en";

export interface LocalizedText {
  zh: string;
  en: string;
}

export type LensId = "L1" | "L2" | "L3" | "L4";

export type RootCauseLayerId = "Style" | "Interaction" | "IA" | "DomainModel";

export type FrameType = "keyframe" | "delta" | "waypoint";

export type FrictionDelta = "smooth" | "hesitation" | "mismatch" | "frustrated";

export type FrictionTargetLevel = "control" | "component" | "scene";

export interface PipelineStage {
  id: "ontology" | "walkthrough" | "diff" | "atlas";
  step: string;
  command: string;
  title: LocalizedText;
  subtitle: LocalizedText;
  artifactPath: string;
  snippet: string;
  catches: LocalizedText[];
  imageSrc: string;
}

export interface StateFrameAssertion {
  key: string;
  value: boolean;
  label: LocalizedText;
}

interface FrameIdentity {
  frameId: string;
  sceneId: string;
  sceneLabel: LocalizedText;
  fromFrameId: string | null;
  viaUxId: string | null;
}

interface Observation {
  frictionDelta: FrictionDelta;
  frictionTarget?: {
    level: FrictionTargetLevel;
    ref: string;
  };
  cognition: LocalizedText;
  violatedInvariants?: readonly string[];
  assertions: readonly StateFrameAssertion[];
}

export type StateFrameSample = FrameIdentity & (
  | { frameType: "waypoint"; frictionDelta: "smooth" }
  | (Observation & { frameType: "keyframe"; viewport: string; runtimeState: Record<string, LocalizedText> })
  | (Observation & { frameType: "delta"; baseFrameId: string; focusScope: string;
      changes: Record<string, LocalizedText | null> })
);

export interface ResolvedFrame {
  observation: Exclude<StateFrameSample, { frameType: "waypoint" }>;
  viewport: string;
  runtimeState: Record<string, LocalizedText>;
  assertions: ReadonlyMap<string, StateFrameAssertion>;
  violatedInvariants: readonly string[];
}

/** Same-scene teaching samples only. Journey order and visual inheritance are independent. */
export class FrameTrace {
  private readonly frames = new Map<string, ResolvedFrame>();
  private readonly scopes = new Map<string, ResolvedFrame>();

  constructor(readonly samples: readonly StateFrameSample[]) {
    const seen = new Set<string>();
    const counts = new Map<string, number>();
    for (const frame of samples) {
      if (seen.has(frame.frameId) || (frame.fromFrameId !== null && !seen.has(frame.fromFrameId))) {
        throw new Error(`Invalid journey: ${frame.frameId}`);
      }
      seen.add(frame.frameId);
      if (frame.frameType === "waypoint") continue;
      const base = frame.frameType === "delta" ? this.resolve(frame.baseFrameId) : undefined;
      if (base && base.observation.sceneId !== frame.sceneId) throw new Error("Cross-scene base");
      const viewport = frame.frameType === "keyframe" ? frame.viewport : base!.viewport;
      const runtimeState = { ...base?.runtimeState };
      const changes = frame.frameType === "delta" ? frame.changes : frame.runtimeState;
      for (const [key, value] of Object.entries(changes)) {
        if (value === null) delete runtimeState[key];
        else runtimeState[key] = value;
      }
      const assertions = new Map(base?.assertions);
      for (const check of frame.assertions) {
        if (!/^[a-z][a-z0-9_]+\.\d+__[a-z0-9_]+$/.test(check.key)) throw new Error(`Invalid assertion: ${check.key}`);
        assertions.set(check.key, check);
      }
      const resolved = { observation: frame, viewport, runtimeState, assertions,
        violatedInvariants: frame.violatedInvariants ?? base?.violatedInvariants ?? [] };
      this.frames.set(frame.frameId, resolved);
      const focus = frame.frameType === "delta" ? frame.focusScope : "baseline";
      const key = `${frame.sceneId}::${viewport}::${focus}`;
      const count = (counts.get(key) ?? 0) + 1;
      counts.set(key, count);
      this.scopes.set(count === 1 ? key : `${key}#${count}`, resolved);
    }
  }

  resolve(id: string): ResolvedFrame {
    const frame = this.frames.get(id);
    if (!frame) throw new Error(`Expected an earlier I/P frame: ${id}`);
    return frame;
  }

  diff(next: FrameTrace): DiffSummary {
    const result: DiffSummary = { changes: [], notRetested: [], firstObserved: [], partialChecks: [] };
    const rank: Record<FrictionDelta, number> = { smooth: 0, hesitation: 1, mismatch: 2, frustrated: 3 };
    for (const [scope, { observation: old }] of this.scopes) {
      const current = next.scopes.get(scope)?.observation;
      if (!current) { result.notRetested.push(scope); continue; }
      const checks = (frame: ResolvedFrame["observation"]) => new Map(frame.assertions.map(a => [a.key, a.value]));
      const before = checks(old), after = checks(current);
      const notRetested = [...before.keys()].filter(k => !after.has(k));
      const firstObserved = [...after.keys()].filter(k => !before.has(k));
      if (notRetested.length || firstObserved.length) result.partialChecks.push({ scope, notRetested, firstObserved });
      const assertionFlips = [...before].flatMap(([key, value]) => {
        const observed = after.get(key);
        return observed === undefined || observed === value ? [] : [{ key, before: value, after: observed }];
      });
      const directions = new Set(assertionFlips.map(f => f.after));
      if (old.frictionDelta !== current.frictionDelta) directions.add(rank[current.frictionDelta] < rank[old.frictionDelta]);
      if (old.violatedInvariants && current.violatedInvariants) {
        if (old.violatedInvariants.some(k => !current.violatedInvariants!.includes(k))) directions.add(true);
        if (current.violatedInvariants.some(k => !old.violatedInvariants!.includes(k))) directions.add(false);
      }
      if (directions.size) result.changes.push({ scope, oldFrame: old.frameId, newFrame: current.frameId,
        status: directions.size > 1 ? "mixed" : directions.has(true) ? "improved" : "regressed",
        frictionBefore: old.frictionDelta, frictionAfter: current.frictionDelta, assertionFlips });
    }
    result.firstObserved = [...next.scopes.keys()].filter(k => !this.scopes.has(k));
    return result;
  }
}

export interface DiffSummary {
  changes: SemanticDiffItem[];
  notRetested: string[];
  firstObserved: string[];
  partialChecks: Array<{ scope: string; notRetested: string[]; firstObserved: string[] }>;
}

export interface SemanticDiffItem {
  scope: string;
  status: "improved" | "regressed" | "mixed" | "changed";
  oldFrame: string;
  newFrame: string;
  frictionBefore: FrictionDelta;
  frictionAfter: FrictionDelta;
  assertionFlips: Array<{
    key: string;
    before: boolean;
    after: boolean;
  }>;
}

export const siteManifest = {
  name: "ui-ux-walkthrough", version: "4.2.0",
  origin: "https://ui-ux-walkthrough.aigotowork.work",
  repository: "https://github.com/aigotowork/ui-ux-walkthrough",
  skill: "https://github.com/aigotowork/ui-ux-walkthrough/blob/main/SKILL.md",
  install: "git clone https://github.com/aigotowork/ui-ux-walkthrough.git\ncd ui-ux-walkthrough\npython3 -m pip install -e .",
  cli: "ux-walkthrough",
  commands: ["lint", "brief", "validate", "summarize", "diff", "merge", "atlas"],
  locales: ["zh", "en"],
} as const;

export interface PatternRule {
  ruleId: string;
  lenses: LensId[];
  title: LocalizedText;
  detail: LocalizedText;
}

export interface PatternInvariant {
  code: string; // P01..P14
  id: string; // e.g. gallery_queue
  name: LocalizedText;
  scenario: LocalizedText;
  lenses: LensId[];
  rules: PatternRule[];
}

export interface RootCauseLayer {
  id: RootCauseLayerId;
  rank: number;
  name: LocalizedText;
  symptom: LocalizedText;
  rootCause: LocalizedText;
  example: LocalizedText;
  fixDirection: LocalizedText;
}

export interface QuickStartTab {
  id: "cli" | "skill" | "probes";
  label: LocalizedText;
  description: LocalizedText;
  code: string;
  note: LocalizedText;
}

export function t(text: LocalizedText, locale: Locale): string {
  return text[locale];
}

export function filterPatterns(
  patterns: readonly PatternInvariant[],
  query: string,
  activeLens: LensId | "ALL",
  locale: Locale,
): PatternInvariant[] {
  const q = query.trim().toLowerCase();
  return patterns.filter((p) => {
    if (activeLens !== "ALL" && !p.lenses.includes(activeLens)) {
      return false;
    }
    if (!q) return true;
    const haystack = [
      p.code,
      p.id,
      p.name.zh,
      p.name.en,
      p.scenario[locale],
      ...p.rules.flatMap((r) => [r.ruleId, r.title.zh, r.title.en, r.detail[locale]]),
    ]
      .join(" ")
      .toLowerCase();
    return haystack.includes(q);
  });
}
