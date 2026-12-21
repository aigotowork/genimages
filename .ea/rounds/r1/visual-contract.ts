/** Pilot boundary, independent of any image provider or browser driver. */
type Scope = { scene: string; region: string; viewport: `${number}x${number}`; variant: string };
type Source = { runId: string; artifactId: string } | { path: string };
export type Reference =
  | { role: 'inspiration' | 'asset'; source: Source }
  | { role: 'baseline'; source: Source; scope: Scope; decision: string; criteria: readonly [string, ...string[]] };
export type Observation = { frameId: string; type: 'keyframe' | 'delta'; screenshot: string; scope: Scope };

/** Eligibility only. Passing a comparison still requires inspecting the actual capture. */
export function comparisonScope(reference: Reference | undefined, observed: Observation) {
  if (reference?.role !== 'baseline' || !reference.decision.trim()) return 'unassessed';
  const a = reference.scope, b = observed.scope;
  return a.scene === b.scene && a.region === b.region && a.viewport === b.viewport && a.variant === b.variant
    ? 'comparable' : 'out-of-scope';
}
