import type { RenderContext, UsageData } from '../types.js';
import { hasUsageNumbers } from '../types.js';
import {
  getContextPercent,
  getBufferedPercent,
  getModelName,
  getTotalTokens,
  getEffortLevel,
  isThinkingEnabled,
  isFastMode,
} from '../stdin.js';
import { redBar, cyan, dim, green, yellow, getContextColor, greenBar, blueBar, RESET } from './colors.js';
import path from 'node:path';

/**
 * Renders the session lines.
 * Line 1: [Model | Effort] PLAN Project
 * Line 2-4: 컨텍스트/5시간/주간 세로 정렬
 */
export function renderSessionLine(ctx: RenderContext): string {
  const model = getModelName(ctx.stdin);
  const display = ctx.config?.display;

  const autocompactMode = display?.autocompactBuffer ?? 'enabled';
  const contextPercent = autocompactMode === 'disabled'
    ? getContextPercent(ctx.stdin)
    : getBufferedPercent(ctx.stdin);

  // Token usage display (캐시 포함 총 토큰)
  const contextSize = ctx.stdin.context_window?.context_window_size ?? 200000;
  const currentTokens = getTotalTokens(ctx.stdin);
  const tokenDisplay = `${formatTokens(currentTokens)}/${formatTokens(contextSize)}`;

  // Bracket holds what the model actually is: name + reasoning effort.
  const effort = getEffortLevel(ctx.stdin);
  const segments = [model];
  if (display?.showEffort !== false && effort) {
    segments.push(effort);
  }
  const modelDisplay = segments.join(' | ');

  // Plan sits outside the bracket in green: it's the subscription tier
  // ('MAX5' = Max 5x) and is constant regardless of model settings.
  const planLabel = display?.showUsage !== false ? formatPlanLabel(ctx.usageData) : null;
  const planSuffix = planLabel ? ` ${green(planLabel)}` : '';

  // Toggles that change model behaviour but aren't visible anywhere else
  const flags: string[] = [];
  if (isFastMode(ctx.stdin)) {
    flags.push(yellow('⚡'));
  }
  if (!isThinkingEnabled(ctx.stdin)) {
    flags.push(dim('사고끔'));
  }
  const flagSuffix = flags.length > 0 ? ` ${flags.join(' ')}` : '';

  // Format duration in Korean
  const durationKorean = formatDurationKorean(ctx.sessionDuration);

  // LINE 1: Model + Plan + Project
  const projectName = ctx.stdin.cwd ? path.basename(ctx.stdin.cwd) : '';
  const modelPart = display?.showModel !== false ? cyan(`[${modelDisplay}]`) : '';
  const line1 = [`${modelPart}${planSuffix}${flagSuffix}`.trim(), projectName]
    .filter((part) => part.length > 0)
    .join(' ');

  const lines: string[] = [line1];

  // 라벨 폭: "컨텍스트"=4글자(8칸), 퍼센트 3자리 우측정렬
  const LABEL_WIDTH = 8; // 한글 4글자 기준
  const PERCENT_WIDTH = 3;

  // LINE 2: 컨텍스트 + 토큰 + 시간 (Red)
  const contextLabel = padLabel('컨텍스트', LABEL_WIDTH);
  const contextPct = padPercent(contextPercent, PERCENT_WIDTH);
  const contextWarning = currentTokens >= 100000 ? ' ⚠️' : '';
  const contextParts = [contextLabel, contextPct];
  if (display?.showContextBar !== false) {
    contextParts.push(redBar(contextPercent));
  }
  contextParts.push(dim(tokenDisplay));
  if (display?.showDuration !== false) {
    contextParts.push(dim(durationKorean));
  }
  let contextLine = `${contextParts.join(' ')}${contextWarning}`;

  // Token breakdown once the window is nearly full - tells you whether the
  // pressure is fresh input or accumulated cache.
  if (display?.showTokenBreakdown !== false && contextPercent >= 85) {
    const usageTokens = ctx.stdin.context_window?.current_usage;
    if (usageTokens) {
      const input = formatTokens(usageTokens.input_tokens ?? 0);
      const cache = formatTokens(
        (usageTokens.cache_creation_input_tokens ?? 0) + (usageTokens.cache_read_input_tokens ?? 0)
      );
      contextLine += dim(` (입력: ${input}, 캐시: ${cache})`);
    }
  }
  lines.push(contextLine);

  // LINE 3-4: 5시간/주간 한도 (RGB: Green/Blue)
  // Gate on the numbers, not on planName: the native rate_limits payload has the
  // percentages even when the plan name can't be read from local credentials.
  const usage = ctx.usageData;
  if (usage && hasUsageNumbers(usage)) {
    // 5시간 한도 (Green)
    const fiveHour = usage.fiveHour ?? 0;
    const fiveHourReset = formatResetTimeKorean(usage.fiveHourResetAt);
    const fiveHourBar = greenBar(fiveHour);
    const resetText5h = fiveHourReset ? ` ${dim(fiveHourReset)}` : '';
    const fiveHourLabel = padLabel('5시간', LABEL_WIDTH);
    const fiveHourPct = padPercent(fiveHour, PERCENT_WIDTH);
    lines.push(`${fiveHourLabel} ${fiveHourPct} ${fiveHourBar}${resetText5h}`);

    // 주간 한도 (Blue)
    const sevenDay = usage.sevenDay ?? 0;
    const sevenDayBar = blueBar(sevenDay);
    const sevenDayReset = formatResetTimeKorean(usage.sevenDayResetAt);
    const resetText7d = sevenDayReset ? ` ${dim(sevenDayReset)}` : '';
    const sevenDayLabel = padLabel('주간', LABEL_WIDTH);
    const sevenDayPct = padPercent(sevenDay, PERCENT_WIDTH);
    lines.push(`${sevenDayLabel} ${sevenDayPct} ${sevenDayBar}${resetText7d}`);
  } else if (usage?.apiUnavailable) {
    lines.push(yellow(`사용량 API 불가`));
  }

  return lines.join('\n');
}

function padLabel(label: string, width: number): string {
  // 한글은 2칸, 숫자/영문은 1칸
  const labelWidth = [...label].reduce((w, c) => w + (c.charCodeAt(0) > 127 ? 2 : 1), 0);
  const padding = Math.max(0, width - labelWidth);
  return label + ' '.repeat(padding);
}

function padPercent(percent: number, width: number): string {
  const pctStr = `${percent}%`;
  const padding = Math.max(0, width + 1 - pctStr.length); // +1 for %
  return ' '.repeat(padding) + getContextColor(percent) + pctStr + RESET;
}

function formatDurationKorean(duration: string): string {
  if (!duration) return '0분';
  // Convert "1h 30m" to "1시간 30분"
  return duration
    .replace(/(\d+)h/, '$1시간')
    .replace(/(\d+)m/, '$1분')
    .replace('<1m', '1분 미만');
}

function formatResetTimeKorean(resetAt: Date | null): string {
  if (!resetAt) return '';
  const now = new Date();
  const diffMs = resetAt.getTime() - now.getTime();
  if (diffMs <= 0) return '';

  const diffMins = Math.floor(diffMs / 60000);
  const totalHours = Math.floor(diffMins / 60);
  const mins = diffMins % 60;
  const days = Math.floor(totalHours / 24);
  const hours = totalHours % 24;

  const parts: string[] = [];
  if (days > 0) parts.push(`${days}일`);
  if (hours > 0) parts.push(`${hours}시간`);
  if (mins > 0) parts.push(`${mins}분`);

  if (parts.length === 0) return '1분 미만';
  return parts.join(' ');
}

/**
 * Statusline plan badge: 'Max' + tier '5' -> 'MAX5', 'Pro' (no tier) -> 'PRO'.
 * Returns null for API users, who have no subscription limits to label.
 */
function formatPlanLabel(usage: UsageData | null | undefined): string | null {
  if (!usage?.planName) return null;
  return `${usage.planName.toUpperCase()}${usage.planTier ?? ''}`;
}

function formatTokens(n: number): string {
  if (n >= 1000000) {
    return `${(n / 1000000).toFixed(1)}M`;
  }
  if (n >= 1000) {
    return `${(n / 1000).toFixed(0)}k`;
  }
  return n.toString();
}
