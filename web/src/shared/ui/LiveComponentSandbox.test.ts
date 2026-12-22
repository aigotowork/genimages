import { describe, expect, it } from 'vitest';
import { buildSandboxSrcDoc, normalizeComponentStates } from './LiveComponentSandbox';

describe('LiveComponentSandbox helpers', () => {
  it('appends long-text stress pill without duplicating existing states', () => {
    expect(normalizeComponentStates(['default', 'playing', 'disabled'])).toEqual([
      'default',
      'playing',
      'disabled',
      'long-text',
    ]);
    expect(normalizeComponentStates(['default', 'long-text', 'hover'])).toEqual([
      'default',
      'long-text',
      'hover',
    ]);
    expect(normalizeComponentStates([])).toEqual(['default', 'long-text']);
  });

  it('wraps HTML fragments with state-bridge script and initial dataset.state', () => {
    const doc = buildSandboxSrcDoc('<button class="btn">Play</button>', 'playing', 'dark');
    expect(doc).toContain('<!doctype html>');
    expect(doc).toContain('data-state="playing"');
    expect(doc).toContain("msg.type === 'set-state'");
    expect(doc).toContain('<button class="btn">Play</button>');
  });

  it('injects state-bridge script before </body> for full HTML documents', () => {
    const full = '<!doctype html><html><body><div>Hi</div></body></html>';
    const doc = buildSandboxSrcDoc(full, 'default', 'light');
    expect(doc).toContain("msg.type === 'set-state'");
    expect(doc.indexOf('__live_component_state_bridge__')).toBeLessThan(doc.indexOf('</body>'));
  });

  it('returns empty string when preview html is blank', () => {
    expect(buildSandboxSrcDoc('   ', 'default')).toBe('');
  });
});
