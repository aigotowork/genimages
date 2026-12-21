import { create } from 'zustand';

export interface ConfirmOptions {
  title: string;
  description?: string;
  confirmText?: string;
  cancelText?: string;
  variant?: 'danger' | 'primary';
}

interface ConfirmState {
  open: boolean;
  options: ConfirmOptions | null;
  resolveFn: ((value: boolean) => void) | null;
  ask: (options: ConfirmOptions) => Promise<boolean>;
  finish: (result: boolean) => void;
}

export const useConfirmStore = create<ConfirmState>((set, get) => ({
  open: false,
  options: null,
  resolveFn: null,

  ask: (options) => {
    const prev = get().resolveFn;
    if (prev) prev(false);
    return new Promise<boolean>((resolve) => {
      set({ open: true, options, resolveFn: resolve });
    });
  },

  finish: (result) => {
    const fn = get().resolveFn;
    set({ open: false, options: null, resolveFn: null });
    if (fn) fn(result);
  },
}));

export function confirmAction(options: ConfirmOptions): Promise<boolean> {
  return useConfirmStore.getState().ask(options);
}
