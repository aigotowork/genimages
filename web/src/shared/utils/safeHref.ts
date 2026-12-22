/**
 * Defensive URL guards preventing javascript:/data: XSS when rendering
 * user- or agent-supplied links and image sources.
 */
export function safeHref(raw?: string | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

export function safeImageUrl(raw?: string | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (
    trimmed.startsWith('/files/') ||
    trimmed.startsWith('/thumb/') ||
    trimmed.startsWith('/api/references/assets/') ||
    trimmed.startsWith('/api/catalog/')
  ) {
    return trimmed;
  }
  return safeHref(trimmed);
}

export function formatUrlHost(raw?: string | null): string {
  const safe = safeHref(raw);
  if (!safe) return '';
  try {
    return new URL(safe).hostname.replace(/^www\./i, '');
  } catch {
    return '';
  }
}
