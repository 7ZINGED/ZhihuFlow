import { describe, expect, it, vi } from 'vitest';
import { classifyAiError, retryWithBackoff } from './rateLimit';

describe('rateLimit', () => {
  it('准确区分鉴权失败、余额不足、限流与单条解析失败', () => {
    expect(classifyAiError(new Error('AI 请求失败 [401]: 鉴权失败'))).toMatchObject({
      kind: 'auth',
      shouldStopQueue: true,
      retryable: false,
    });
    expect(classifyAiError(new Error('insufficient_quota'))).toMatchObject({
      kind: 'quota',
      shouldStopQueue: true,
      retryable: false,
    });
    expect(classifyAiError(new Error('AI 请求失败 [429]: 触发限流'))).toMatchObject({
      kind: 'rate_limit',
      shouldStopQueue: false,
      retryable: true,
    });
    expect(classifyAiError(new Error('JSON 格式解析异常'))).toMatchObject({
      kind: 'item',
      shouldStopQueue: false,
      retryable: false,
    });
  });

  it('遇到限流错误按退避间隔自动重试并最终成功', async () => {
    const waits: number[] = [];
    let calls = 0;
    const result = await retryWithBackoff(
      async () => {
        calls += 1;
        if (calls < 3) throw new Error('AI 请求失败 [429]: 触发限流');
        return 'ok';
      },
      {
        maxRetries: 3,
        baseDelayMs: 1000,
        sleep: async () => undefined,
        onWait: (ms) => waits.push(ms),
      }
    );

    expect(result).toBe('ok');
    expect(calls).toBe(3);
    expect(waits).toEqual([12000, 12000]);
  });

  it('鉴权或不可重试错误立即抛出不等待', async () => {
    const sleep = vi.fn(async () => undefined);
    await expect(
      retryWithBackoff(
        async () => {
          throw new Error('AI 请求失败 [401]: 鉴权失败');
        },
        { maxRetries: 3, sleep }
      )
    ).rejects.toThrow('401');
    expect(sleep).not.toHaveBeenCalled();
  });

  it('暂停信号生效时中止重试等待', async () => {
    let aborted = false;
    await expect(
      retryWithBackoff(
        async () => {
          throw new Error('AI 请求失败 [429]: 触发限流');
        },
        {
          maxRetries: 3,
          sleep: async () => {
            aborted = true;
          },
          shouldAbort: () => aborted,
        }
      )
    ).rejects.toThrow('429');
  });
});
