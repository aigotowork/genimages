export type Scope = 'control' | 'component' | 'scene';
export type DemoState = {
  locale: 'en' | 'zh';
  lensPercent: number;
  selected: Scope | null;
  preview: Scope | null;
  stage: 1 | 2 | 3 | 4;
  atlas: keyof typeof routes;
  quickstart: 'cli' | 'example' | 'skill';
  copy: 'idle' | 'pending' | 'confirmed' | 'manual';
};
export type FrameExample = {
  scope: Scope;
  ontologyPath: string;
  documentPath: string;
  frameId: string;
};
export const routes = {
  map: '#mode=map', studio: '#mode=studio',
  issues: '#mode=journeys&tab=issues', diff: '#mode=audit&tab=diff',
} as const;
export const brief = ['brief', '--ontology', 'examples/minimal/.pm/ux-scene-graph.yaml',
  '--phase', 'explore', '--scenes', 'gallery_home'] as const;
