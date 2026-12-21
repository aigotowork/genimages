import { useToastStore } from '@/shared/store/toastStore';

export function ToastViewport() {
  const message = useToastStore((s) => s.message);
  if (!message) return null;
  return (
    <output className="ui-pop fixed bottom-6 left-1/2 z-[95] -translate-x-1/2 rounded-xl bg-[#1f1e1c] px-4 py-2.5 text-[13px] font-medium text-[#faf9f6] shadow-[var(--shadow-lg)]">
      {message}
    </output>
  );
}
