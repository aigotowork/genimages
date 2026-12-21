export type Capability = { secure: boolean; canWrite: boolean };
export type Transfer = 'empty' | 'copy' | 'pending' | 'confirmed' | 'select' | 'selected' | 'manual';
export type Event = 'activate' | 'resolved' | 'rejected' | 'selection-ok' | 'selection-failed' | 'reset';

// One instance per payload. A new payload discards the previous instance.
export function initial(text: string, capability: Capability): Transfer {
  if (!text) return 'empty';
  return capability.secure && capability.canWrite ? 'copy' : 'select';
}

const transitions: Record<Transfer, Partial<Record<Event, Transfer>>> = {
  empty: {}, copy: { activate: 'pending' }, pending: { resolved: 'confirmed', rejected: 'select' },
  confirmed: { reset: 'copy' }, select: { 'selection-ok': 'selected', 'selection-failed': 'manual' },
  selected: { activate: 'select' }, manual: { activate: 'select' },
};

export function next(state: Transfer, event: Event): Transfer {
  return transitions[state][event] ?? state;
}

export const brief = ['brief', '--ontology', 'examples/minimal/.pm/ux-scene-graph.yaml',
  '--phase', 'explore', '--scenes', 'gallery_home', '--out-dir', 'examples/minimal/.pm/experiments'] as const;
