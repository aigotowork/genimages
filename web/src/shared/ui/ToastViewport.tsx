import { useToastStore } from '@/shared/store/toastStore';

export function ToastViewport() {
  const message = useToastStore((s) => s.message);
  if (!message) return null;
  return (
    <div
      role="status"
      className="fixed right-5 bottom-5 z-[95] rounded-[10px] border border-slate-700 bg-slate-800/95 px-4 py-2.5 text-[13px] text-white shadow-[0_12px_32px_rgba(0,0,0,0.42)] backdrop-blur-md"
    >
      {message}
    </div>
  );
}
