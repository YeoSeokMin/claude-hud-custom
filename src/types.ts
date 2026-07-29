import type { HudConfig } from './config.js';
import type { GitStatus } from './git.js';

export interface StdinData {
  transcript_path?: string;
  cwd?: string;
  model?: {
    id?: string;
    display_name?: string;
  };
  /** Reasoning effort level (Claude Code v2.1.x+): 'low' | 'medium' | 'high' | 'xhigh' | 'max' */
  effort?: {
    level?: string;
  };
  /** Extended thinking toggle (Claude Code v2.1.x+) */
  thinking?: {
    enabled?: boolean;
  };
  /** Fast mode toggle (Claude Code v2.1.x+) */
  fast_mode?: boolean;
  context_window?: {
    context_window_size?: number;
    // Pre-summed token totals (Claude Code v2.1.x+) - matches used_percentage
    total_input_tokens?: number;
    total_output_tokens?: number;
    current_usage?: {
      input_tokens?: number;
      cache_creation_input_tokens?: number;
      cache_read_input_tokens?: number;
    } | null;
    // Native percentage fields (Claude Code v2.1.6+)
    used_percentage?: number | null;
    remaining_percentage?: number | null;
  };
  /**
   * Native rate limit data (Claude Code v2.1.x+).
   * When present, no OAuth API call is needed - see usage-api.ts.
   * `resets_at` is a Unix timestamp in SECONDS (not milliseconds).
   */
  rate_limits?: {
    five_hour?: { used_percentage?: number; resets_at?: number };
    seven_day?: { used_percentage?: number; resets_at?: number };
  };
}

export interface ToolEntry {
  id: string;
  name: string;
  target?: string;
  status: 'running' | 'completed' | 'error';
  startTime: Date;
  endTime?: Date;
}

export interface AgentEntry {
  id: string;
  type: string;
  model?: string;
  description?: string;
  status: 'running' | 'completed';
  startTime: Date;
  endTime?: Date;
}

export interface TodoItem {
  content: string;
  status: 'pending' | 'in_progress' | 'completed';
}

/** Usage window data from the OAuth API */
export interface UsageWindow {
  utilization: number | null;  // 0-100 percentage, null if unavailable
  resetAt: Date | null;
}

export interface UsageData {
  planName: string | null;  // 'Max', 'Pro', or null for API users
  /** Plan multiplier from rateLimitTier, e.g. '5' for Max 5x, '20' for Max 20x */
  planTier?: string | null;
  fiveHour: number | null;  // 0-100 percentage, null if unavailable
  sevenDay: number | null;  // 0-100 percentage, null if unavailable
  fiveHourResetAt: Date | null;
  sevenDayResetAt: Date | null;
  apiUnavailable?: boolean; // true if API call failed (user should check DEBUG logs)
  source?: 'native' | 'api'; // where the numbers came from (debug aid)
}

/** Check if usage limit is reached (either window at 100%) */
export function isLimitReached(data: UsageData): boolean {
  return data.fiveHour === 100 || data.sevenDay === 100;
}

/**
 * True when we have at least one usable usage percentage to render.
 * Deliberately not a type predicate: it also inspects field values, so narrowing
 * the negative branch to `never` would be wrong.
 */
export function hasUsageNumbers(data: UsageData | null | undefined): boolean {
  return !!data && !data.apiUnavailable && (data.fiveHour !== null || data.sevenDay !== null);
}

export interface TranscriptData {
  tools: ToolEntry[];
  agents: AgentEntry[];
  todos: TodoItem[];
  sessionStart?: Date;
}

export interface RenderContext {
  stdin: StdinData;
  transcript: TranscriptData;
  claudeMdCount: number;
  rulesCount: number;
  mcpCount: number;
  mcpNames: string[];
  hooksCount: number;
  sessionDuration: string;
  gitStatus: GitStatus | null;
  usageData: UsageData | null;
  config: HudConfig;
  extraLabel: string | null;
}
