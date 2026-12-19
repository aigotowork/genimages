import { create } from 'zustand';

interface ToastState {
  message: string | null;
  timerId: ReturnType<typeof setTimeout> | null;
  showToast: (msg: string) => void;
  clearToast: () => void;
}

export const useToastStore = create<ToastState>((set, get) => ({
  message: null,
  timerId: null,
  showToast: (msg) => {
    const prev = get().timerId;
    if (prev) clearTimeout(prev);
    const timerId = setTimeout(() => set({ message: null, timerId: null }), 2400);
    set({ message: msg, timerId });
  },
  clearToast: () => {
    const prev = get().timerId;
    if (prev) clearTimeout(prev);
    set({ message: null, timerId: null });
  },
}));
