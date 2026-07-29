import type { StdinData } from './types.js';
import { AUTOCOMPACT_BUFFER_PERCENT } from './constants.js';

export async function readStdin(): Promise<StdinData | null> {
  if (process.stdin.isTTY) {
    return null;
  }

  const chunks: string[] = [];

  try {
    process.stdin.setEncoding('utf8');
    for await (const chunk of process.stdin) {
      chunks.push(chunk as string);
    }
    const raw = chunks.join('');
    if (!raw.trim()) {
      return null;
    }
    return JSON.parse(raw) as StdinData;
  } catch {
    return null;
  }
}

export function getTotalTokens(stdin: StdinData): number {
  // Prefer the pre-summed total (Claude Code v2.1.x+). This is the same number
  // used_percentage is derived from, so the bar and the token readout agree.
  // Without it the display can show "23% ... 0/1.0M" early in a session, because
  // current_usage is still empty while used_percentage already counts the system
  // prompt, tools and CLAUDE.md files.
  const total = stdin.context_window?.total_input_tokens;
  if (typeof total === 'number' && Number.isFinite(total) && total >= 0) {
    return total;
  }

  const usage = stdin.context_window?.current_usage;
  return (
    (usage?.input_tokens ?? 0) +
    (usage?.cache_creation_input_tokens ?? 0) +
    (usage?.cache_read_input_tokens ?? 0)
  );
}

/**
 * Reasoning effort level (Claude Code v2.1.x+), e.g. 'low' | 'medium' | 'high' | 'xhigh' | 'max'.
 * Absent for models that don't expose an effort setting.
 */
export function getEffortLevel(stdin: StdinData): string | null {
  const level = stdin.effort?.level;
  return typeof level === 'string' && level.length > 0 ? level : null;
}

/** Extended thinking toggle. Defaults to true when the field is absent (older versions). */
export function isThinkingEnabled(stdin: StdinData): boolean {
  return stdin.thinking?.enabled !== false;
}

/** Fast mode toggle. Defaults to false when the field is absent (older versions). */
export function isFastMode(stdin: StdinData): boolean {
  return stdin.fast_mode === true;
}

/**
 * Get native percentage from Claude Code v2.1.6+ if available.
 * Returns null if not available or invalid, triggering fallback to manual calculation.
 */
function getNativePercent(stdin: StdinData): number | null {
  const nativePercent = stdin.context_window?.used_percentage;
  if (typeof nativePercent === 'number' && !Number.isNaN(nativePercent)) {
    return Math.min(100, Math.max(0, Math.round(nativePercent)));
  }
  return null;
}

export function getContextPercent(stdin: StdinData): number {
  // Prefer native percentage (v2.1.6+) - accurate and matches /context
  const native = getNativePercent(stdin);
  if (native !== null) {
    return native;
  }

  // Fallback: manual calculation without buffer
  const size = stdin.context_window?.context_window_size;
  if (!size || size <= 0) {
    return 0;
  }

  const totalTokens = getTotalTokens(stdin);
  return Math.min(100, Math.round((totalTokens / size) * 100));
}

export function getBufferedPercent(stdin: StdinData): number {
  // Prefer native percentage (v2.1.6+) - accurate and matches /context
  // Native percentage already accounts for context correctly, no buffer needed
  const native = getNativePercent(stdin);
  if (native !== null) {
    return native;
  }

  // Fallback: manual calculation with buffer for older Claude Code versions
  const size = stdin.context_window?.context_window_size;
  if (!size || size <= 0) {
    return 0;
  }

  const totalTokens = getTotalTokens(stdin);
  const buffer = size * AUTOCOMPACT_BUFFER_PERCENT;
  return Math.min(100, Math.round(((totalTokens + buffer) / size) * 100));
}

export function getModelName(stdin: StdinData): string {
  return stdin.model?.display_name ?? stdin.model?.id ?? 'Unknown';
}
