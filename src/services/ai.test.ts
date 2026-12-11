import { afterEach, describe, expect, it, vi } from 'vitest';
import { getAISettings, normalizeEndpoint, streamChatCompletions, suggestTagsWithAI, testApiConnection } from './ai';
import { DEFAULT_AI_SETTINGS, pinSettings } from './apiProfiles';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('normalizeEndpoint', () => {
  it('为 base URL 补全 chat/completions 路径', () => {
    expect(normalizeEndpoint('https://api.deepseek.com/v1')).toBe(
      'https://api.deepseek.com/v1/chat/completions'
    );
  });

  it('已经是完整端点时保持不变', () => {
    expect(normalizeEndpoint('https://api.openai.com/v1/chat/completions')).toBe(
      'https://api.openai.com/v1/chat/completions'
    );
  });

  it('去掉首尾空白与多余斜杠', () => {
    expect(normalizeEndpoint('  http://127.0.0.1:11434/v1///  ')).toBe(
      'http://127.0.0.1:11434/v1/chat/completions'
    );
  });
});

describe('getAISettings', () => {
  it('队列运行期间优先返回钉住的入队快照', async () => {
    const pinned = { ...DEFAULT_AI_SETTINGS, model: 'pinned-model' };
    const release = pinSettings(pinned);
    try {
      expect((await getAISettings()).model).toBe('pinned-model');
    } finally {
      release();
    }
  });
});

describe('testApiConnection', () => {
  const settings = {
    ...DEFAULT_AI_SETTINGS,
    endpoint: 'https://api.deepseek.com/v1',
    model: 'deepseek-chat',
    apiKey: 'sk-test-connectivity',
  };

  it('发送 max_tokens=1 的极小请求并返回模型与耗时', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ model: 'deepseek-chat', choices: [] }),
    });
    vi.stubGlobal('fetch', fetchMock);

    const result = await testApiConnection(settings);

    expect(result.ok).toBe(true);
    expect(result.model).toBe('deepseek-chat');
    expect(result.latencyMs).toBeGreaterThanOrEqual(0);
    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(url).toBe('https://api.deepseek.com/v1/chat/completions');
    expect(init?.headers?.Authorization).toBe('Bearer sk-test-connectivity');
    const body = JSON.parse(init?.body);
    expect(body.max_tokens).toBe(1);
    expect(body.stream).toBe(false);
    expect(body.model).toBe('deepseek-chat');
  });

  it('自动剔除误粘的 Bearer 前缀并在 404 时给出完整请求路径提示', async () => {
    const fetchMock = vi.fn(async (url: string, _init?: RequestInit) => {
      if (url.endsWith('/models')) {
        return { ok: true, status: 200, text: async () => '{}' };
      }
      return { ok: false, status: 404, text: async () => '' };
    });
    vi.stubGlobal('fetch', fetchMock);

    const res = await testApiConnection({
      ...settings,
      endpoint: 'http://localhost:8083/v1',
      model: 'gemini-4-hydrogen',
      apiKey: 'Bearer sk-test-clean',
    });

    const firstInit = fetchMock.mock.calls[0]?.[1] as any;
    expect(firstInit?.headers?.Authorization).toBe('Bearer sk-test-clean');
    expect(res.ok).toBe(false);
    expect(res.message).toContain('http://localhost:8083/v1/chat/completions');
    expect(res.message).toContain('/models 可访问');
  });

  it('配置缺失时不发请求', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    const result = await testApiConnection({ ...settings, apiKey: '' });

    expect(result.ok).toBe(false);
    expect(result.category).toBe('config');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('鉴权失败归类为 auth', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: false,
      status: 401,
      text: async () => 'invalid api key',
    }));

    const result = await testApiConnection(settings);

    expect(result.ok).toBe(false);
    expect(result.category).toBe('auth');
    expect(result.message).toContain('401');
  });

  it('网络异常归类为 network', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));

    const result = await testApiConnection(settings);

    expect(result.ok).toBe(false);
    expect(result.category).toBe('network');
    expect(result.message).toContain('offline');
  });

  it('非 JSON 响应归类为 response', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => { throw new Error('bad json'); },
    }));

    const result = await testApiConnection(settings);

    expect(result.ok).toBe(false);
    expect(result.category).toBe('response');
  });

  it('未授权第三方主机权限时返回 permission 分类', async () => {
    vi.stubGlobal('chrome', {
      permissions: { contains: vi.fn(async () => false) },
    });
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    const result = await testApiConnection({
      ...settings,
      endpoint: 'https://relay.example.com/v1',
    });

    expect(result.ok).toBe(false);
    expect(result.category).toBe('permission');
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('streamChatCompletions & suggestTagsWithAI', () => {
  const settings = {
    ...DEFAULT_AI_SETTINGS,
    endpoint: 'https://api.deepseek.com/v1',
    model: 'deepseek-chat',
    apiKey: 'sk-test-stream',
  };

  it('支持 SSE 流式增量解析与完整文本拼接', async () => {
    const encoder = new TextEncoder();
    const stream = new ReadableStream({
      start(controller) {
        controller.enqueue(encoder.encode('data: {"choices":[{"delta":{"content":"你好"}}]}\n\n'));
        controller.enqueue(encoder.encode('data: {"choices":[{"delta":{"content":"，知流"}}]}\n\n'));
        controller.enqueue(encoder.encode('data: [DONE]\n\n'));
        controller.close();
      },
    });
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(stream, {
          status: 200,
          headers: { 'content-type': 'text/event-stream' },
        })
      )
    );

    const chunks: string[] = [];
    const full = await streamChatCompletions([{ role: 'user', content: 'hi' }], {
      settings,
      onChunk: (delta) => chunks.push(delta),
    });

    expect(chunks).toEqual(['你好', '，知流']);
    expect(full).toBe('你好，知流');
  });

  it('suggestTagsWithAI 严格钳制新建标签上限与 allowRemove=false', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    newTags: [
                      { name: '新A', description: '说明A' },
                      { name: '新B', description: '说明B' },
                    ],
                    items: [{ id: 'k1', addTags: ['新A'], removeTags: ['不该删'] }],
                  }),
                },
              },
            ],
          }),
          { status: 200 }
        )
      )
    );

    const res = await suggestTagsWithAI({
      unitLabel: '内容',
      instruction: '分类',
      candidates: [{ id: 'k1', title: '标题', brief: '摘要', existingTags: ['不该删'] }],
      availableTags: [],
      newTagLimit: 1,
      allowRemove: false,
      settings,
    });

    expect(res.newTags).toHaveLength(1);
    expect(res.newTags[0]?.name).toBe('新A');
    expect(res.items[0]?.removeTags).toEqual([]);
  });
});
