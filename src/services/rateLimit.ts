/**
 * AI 与知乎请求限流分类、退避等待与异常分流（Feature #8）。
 * 区分：配置/鉴权/余额问题（立即停机）、限流 429/412（退避倒计时重试）、单条内容问题（跳过不中断整批）。
 */

export type AiErrorKind = 'config' | 'auth' | 'quota' | 'rate_limit' | 'network' | 'permission' | 'item';

export interface ClassifiedAiError {
  kind: AiErrorKind;
  message: string;
  shouldStopQueue: boolean;
  retryable: boolean;
  retryAfterMs?: number;
}

export function classifyAiError(error: unknown): ClassifiedAiError {
  const message = error instanceof Error ? error.message : String(error ?? '未知错误');
  const lower = message.toLowerCase();

  if (message.includes('未授权访问') || lower.includes('permission')) {
    return { kind: 'permission', message, shouldStopQueue: true, retryable: false };
  }
  if (message.includes('未配置 AI 接口') || message.includes('端点不存在')) {
    return { kind: 'config', message, shouldStopQueue: true, retryable: false };
  }
  if (
    message.includes('[401]') ||
    message.includes('[403]') ||
    message.includes('API Key') ||
    message.includes('鉴权失败')
  ) {
    return { kind: 'auth', message, shouldStopQueue: true, retryable: false };
  }
  if (
    lower.includes('insufficient_quota') ||
    lower.includes('quota') && lower.includes('exceeded') ||
    message.includes('余额不足') ||
    message.includes('额度不足') && !message.includes('限流')
  ) {
    return { kind: 'quota', message, shouldStopQueue: true, retryable: false };
  }
  if (
    message.includes('[429]') ||
    message.includes('[412]') ||
    message.includes('限流') ||
    message.includes('风控') ||
    lower.includes('rate limit') ||
    lower.includes('too many requests')
  ) {
    return {
      kind: 'rate_limit',
      message,
      shouldStopQueue: false,
      retryable: true,
      retryAfterMs: 12_000,
    };
  }
  if (
    message.includes('网络连接') ||
    message.includes('超时') ||
    lower.includes('failed to fetch') ||
    lower.includes('network')
  ) {
    return { kind: 'network', message, shouldStopQueue: false, retryable: true, retryAfterMs: 3_000 };
  }
  return { kind: 'item', message, shouldStopQueue: false, retryable: false };
}

export interface RetryBackoffOptions {
  maxRetries?: number;
  baseDelayMs?: number;
  sleep?: (ms: number) => Promise<void>;
  shouldAbort?: () => boolean;
  onWait?: (waitMs: number, attempt: number, classified: ClassifiedAiError) => void;
}

export async function retryWithBackoff<T>(
  fn: () => Promise<T>,
  options: RetryBackoffOptions = {}
): Promise<T> {
  const maxRetries = options.maxRetries ?? 2;
  const baseDelayMs = options.baseDelayMs ?? 5_000;
  const sleep = options.sleep ?? ((ms: number) => new Promise((resolve) => setTimeout(resolve, ms)));

  let attempt = 0;
  while (true) {
    try {
      return await fn();
    } catch (error) {
      const classified = classifyAiError(error);
      if (!classified.retryable || attempt >= maxRetries || options.shouldAbort?.()) {
        throw error;
      }
      attempt += 1;
      const waitMs = Math.max(classified.retryAfterMs ?? baseDelayMs, baseDelayMs * attempt);
      options.onWait?.(waitMs, attempt, classified);
      await sleep(waitMs);
      if (options.shouldAbort?.()) {
        throw error;
      }
    }
  }
}
