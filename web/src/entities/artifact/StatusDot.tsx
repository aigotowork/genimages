import type { ReviewStatus } from '@/shared/api/types';

const DOT_COLOR: Record<ReviewStatus, string> = {
  approved: 'bg-[var(--success)]',
  rejected: 'bg-[var(--danger)]',
  pending: 'bg-[#c3bdb1]',
};

export function StatusDot({
  status = 'pending',
  className = '',
}: { status?: ReviewStatus; className?: string }) {
  return (
    <span
      title={status}
      className={`inline-block h-[7px] w-[7px] flex-none rounded-full ${DOT_COLOR[status] || DOT_COLOR.pending} ${className}`}
    />
  );
}
