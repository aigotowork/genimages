/**
 * Primitive: capability-aware-clipboard
 * Pattern ID: capability-aware-clipboard
 *
 * Separates secure-context Clipboard API write from manual Selection API fallback.
 * Never claims "Copied" before writeText resolves; resets "selected" state whenever
 * the user clears, shrinks, or moves the text selection away from the payload.
 */

export type CopyState = 'idle-copy' | 'pending' | 'confirmed' | 'idle-select' | 'selected';

export interface CopyLabels {
  copy: string;
  copied: string;
  selectAll: string;
  selectedHint: string;
}

export function bindCapabilityClipboard(
  button: HTMLButtonElement,
  codeEl: HTMLElement,
  payload: string,
  labels: CopyLabels,
  statusEl?: HTMLElement,
): () => void {
  const canWrite = window.isSecureContext && typeof navigator.clipboard?.writeText === 'function';
  let state: CopyState = canWrite ? 'idle-copy' : 'idle-select';
  let resetTimer: number | undefined;

  const render = (next: CopyState) => {
    state = next;
    button.hidden = !payload;
    button.dataset.state = next === 'idle-copy' || next === 'idle-select' ? 'idle' : next;
    button.setAttribute('aria-busy', String(next === 'pending'));
    button.setAttribute('aria-disabled', String(next === 'pending' || next === 'confirmed'));
    button.textContent =
      next === 'confirmed' ? labels.copied : next === 'idle-copy' || next === 'pending' ? labels.copy : labels.selectAll;
    if (statusEl) {
      statusEl.textContent = next === 'selected' ? labels.selectedHint : next === 'confirmed' ? labels.copied : '';
    }
  };

  const selectFallback = () => {
    const sel = window.getSelection();
    if (!sel) return;
    sel.removeAllRanges();
    const range = document.createRange();
    range.selectNodeContents(codeEl);
    sel.addRange(range);
    render('selected');
  };

  const onClick = async () => {
    if (state === 'pending' || state === 'confirmed' || !payload) return;
    if (!canWrite) {
      selectFallback();
      return;
    }
    render('pending');
    try {
      await navigator.clipboard.writeText(payload);
      render('confirmed');
      window.clearTimeout(resetTimer);
      resetTimer = window.setTimeout(() => render('idle-copy'), 1800);
    } catch {
      selectFallback();
    }
  };

  const onSelectionChange = () => {
    if (state !== 'selected') return;
    const sel = window.getSelection();
    if (!sel || !codeEl.contains(sel.anchorNode) || !codeEl.contains(sel.focusNode) || sel.toString() !== payload) {
      render(canWrite ? 'idle-copy' : 'idle-select');
    }
  };

  render(state);
  button.addEventListener('click', onClick);
  document.addEventListener('selectionchange', onSelectionChange);
  return () => {
    window.clearTimeout(resetTimer);
    button.removeEventListener('click', onClick);
    document.removeEventListener('selectionchange', onSelectionChange);
  };
}
