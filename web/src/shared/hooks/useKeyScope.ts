import { useEffect, useRef } from 'react';

export type KeyScopeName = 'canvas' | 'detail' | 'pack' | 'dialog' | 'drawer' | 'viewer' | 'confirm';

const SCOPE_PRIORITY: Record<KeyScopeName, number> = {
  canvas: 10,
  detail: 20,
  pack: 30,
  dialog: 40,
  drawer: 45,
  viewer: 50,
  confirm: 60,
};

interface ScopeEntry {
  id: number;
  scope: KeyScopeName;
  priority: number;
  allowInInput: boolean;
  handler: (e: KeyboardEvent) => void;
}

let nextScopeId = 1;
const activeScopes: ScopeEntry[] = [];
let listenerAttached = false;

function isEditableTarget(el: Element | null): boolean {
  if (!el) return false;
  const tag = el.tagName.toLowerCase();
  return tag === 'input' || tag === 'textarea' || tag === 'select' || (el as HTMLElement).isContentEditable;
}

function dispatchKeydown(e: KeyboardEvent): void {
  if (e.defaultPrevented || e.isComposing || !activeScopes.length) return;
  if (e.key === 'Escape' && document.querySelector('[data-studio-layer]')) return;
  // Highest priority wins; if tied, most recently registered wins
  let top = activeScopes[0];
  for (let i = 1; i < activeScopes.length; i++) {
    const cur = activeScopes[i];
    if (cur.priority >= top.priority) {
      top = cur;
    }
  }
  if (!top.allowInInput && isEditableTarget(document.activeElement)) return;
  top.handler(e);
}

function ensureListener(): void {
  if (listenerAttached || typeof document === 'undefined') return;
  document.addEventListener('keydown', dispatchKeydown);
  listenerAttached = true;
}

export function registerKeyScope(
  scope: KeyScopeName,
  handler: (e: KeyboardEvent) => void,
  options?: { allowInInput?: boolean },
): () => void {
  ensureListener();
  const entry: ScopeEntry = {
    id: nextScopeId++,
    scope,
    priority: SCOPE_PRIORITY[scope],
    allowInInput: Boolean(options?.allowInInput),
    handler,
  };
  activeScopes.push(entry);
  return () => {
    const idx = activeScopes.findIndex((s) => s.id === entry.id);
    if (idx >= 0) activeScopes.splice(idx, 1);
  };
}

export function getActiveTopScope(): KeyScopeName | null {
  if (!activeScopes.length) return null;
  let top = activeScopes[0];
  for (let i = 1; i < activeScopes.length; i++) {
    if (activeScopes[i].priority >= top.priority) top = activeScopes[i];
  }
  return top.scope;
}

export function useKeyScope(
  scope: KeyScopeName,
  enabled: boolean,
  handler: (e: KeyboardEvent) => void,
  options?: { allowInInput?: boolean },
): void {
  const handlerRef = useRef(handler);
  handlerRef.current = handler;

  const allowInInput = options?.allowInInput;
  useEffect(() => {
    if (!enabled) return;
    return registerKeyScope(scope, (e) => handlerRef.current(e), { allowInInput });
  }, [scope, enabled, allowInInput]);
}
