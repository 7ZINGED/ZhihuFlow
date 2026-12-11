import { describe, expect, it } from 'vitest';
import { buildChatExtraParams, detectProviderCapabilities } from './aiCapabilities';

describe('aiCapabilities', () => {
  it('识别 DeepSeek / 智谱 / Kimi / OpenAI 能力矩阵', () => {
    expect(detectProviderCapabilities('https://api.deepseek.com/v1', 'deepseek-chat')).toMatchObject({
      providerId: 'deepseek',
      supportsThinking: true,
      supportsWebSearch: true,
    });
    expect(detectProviderCapabilities('https://open.bigmodel.cn/api/paas/v4', 'glm-4-flash')).toMatchObject({
      providerId: 'zhipu',
      supportsThinking: true,
      supportsWebSearch: false,
    });
    expect(detectProviderCapabilities('https://api.openai.com/v1', 'gpt-4o-mini')).toMatchObject({
      providerId: 'openai',
      supportsThinking: false,
      supportsWebSearch: false,
    });
  });

  it('未显式开启能力开关时不注入额外字段', () => {
    expect(
      buildChatExtraParams({ endpoint: 'https://api.deepseek.com/v1', model: 'deepseek-chat' })
    ).toEqual({});
  });

  it('显式开启思考或精读联网核实时按平台注入参数', () => {
    const params = buildChatExtraParams(
      {
        endpoint: 'https://api.deepseek.com/v1',
        model: 'deepseek-chat',
        enableThinking: true,
        enableWebSearch: true,
      },
      { allowWebSearch: true, maxTokens: 4096 }
    );
    expect(params).toEqual({
      max_tokens: 4096,
      thinking: { type: 'enabled' },
      tools: [{ type: 'deepseek_web_search' }],
    });
  });

  it('非精读阶段即使配置 enableWebSearch 也不注入联网工具', () => {
    const params = buildChatExtraParams(
      {
        endpoint: 'https://api.deepseek.com/v1',
        model: 'deepseek-chat',
        enableWebSearch: true,
      },
      { allowWebSearch: false }
    );
    expect(params).toEqual({});
  });
});
