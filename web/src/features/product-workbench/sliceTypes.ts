export type StudioMode =
  | { kind: 'slice'; screenId: string }
  | { kind: 'flow' }
  | { kind: 'foundations' }
  | { kind: 'decisions' };

export type SelectedDeskObject =
  | { kind: 'breadboard'; screenId: string }
  | { kind: 'comp'; screenId: string }
  | { kind: 'prototype'; screenId: string }
  | { kind: 'exploration'; topicId: string }
  | { kind: 'pin'; refId: string };
