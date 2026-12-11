import { type AISettings } from '../db';
import { DEFAULT_AI_SETTINGS, getActiveSettings, getPinnedSettings, loadProfileStore } from './apiProfiles';
import { mapHttpError, normalizeTags, parseAiJson, stripCodeFence } from './aiParse';
import { buildChatExtraParams } from './aiCapabilities';
import { hasOriginPermission, isBuiltinLocalOrigin } from './permissions';
import { retryWithBackoff } from './rateLimit';
import {
  DEFAULT_CATEGORIZE_PROMPT,
  DEFAULT_TRIAGE_PROMPT,
  buildAiTaggingMessages,
  buildBatchCategorizeMessages,
  buildCategorizeMessages,
  buildCollectionDescriptionMessages,
  buildDeepReadMessages,
  buildQuickTriageMessages,
  buildTaxonomyMessages,
  measureQuickTriageContent,
  resolveBatchCategorizeConfig,
  resolveCategorizeConfig,
  resolveTaxonomyConfig,
  type AiTaggingAvailableTag,
  type AiTaggingCandidate,
  type BatchCategorizeOptions,
  type CategorizeOptions,
  type ChatMessage,
  type TaxonomyOptions,
} from './aiPrompts';

// ticket 11：常量已移到 aiPrompts.ts，保留原导出路径供 SettingsModal 使用
export { DEFAULT_TRIAGE_PROMPT, DEFAULT_CATEGORIZE_PROMPT } from './aiPrompts';
export type { CategorizeOptions } from './aiPrompts';

export async function getAISettings(): Promise<AISettings> {
  // 队列运行期间由 pinSettings 钉住入队快照；此时忽略档案切换（ADR-0007）
  const pinned = getPinnedSettings();
  if (pinned) return pinned;
  const store = await loadProfileStore();
  return getActiveSettings(store) ?? DEFAULT_AI_SETTINGS;
}

export function normalizeEndpoint(url: string): string {
  const clean = url.trim().replace(/\/+$/, '');
  if (clean.endsWith('/chat/completions')) {
    return clean;
  }
  return `${clean}/chat/completions`;
}

type ChatTarget =
  | { ok: true; endpointUrl: string; headers: Record<string, string> }
  | { ok: false; reason: 'config' | 'auth'; message: string };

/** 正式调用与连通性测试共用同一套端点规范化、Key 校验和鉴权头构造。 */
function resolveChatTarget(settings: AISettings): ChatTarget {
  if (!settings.endpoint?.trim() || !settings.model?.trim()) {
    return {
      ok: false,
      reason: 'config',
      message: '未配置 AI 接口或模型名称，请前往右上角「设置」面板配置！',
    };
  }

  const endpointUrl = normalizeEndpoint(settings.endpoint);
  const cleanKey = (settings.apiKey || '').replace(/^Bearer\s+/i, '').trim();
  const isLocal = endpointUrl.includes('127.0.0.1') || endpointUrl.includes('localhost') || endpointUrl.includes(':11434');
  if (!isLocal && !cleanKey) {
    return {
      ok: false,
      reason: 'auth',
      message: '当前大模型接口需要 API Key，请先前往右上角「设置」面板填写 API Key！',
    };
  }

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (cleanKey) {
    headers['Authorization'] = `Bearer ${cleanKey}`;
  }
  return { ok: true, endpointUrl, headers };
}

async function postChatCompletions(
  target: Extract<ChatTarget, { ok: true }>,
  body: Record<string, unknown>,
  signal?: AbortSignal
): Promise<Response> {
  try {
    return await fetch(target.endpointUrl, {
      method: 'POST',
      headers: target.headers,
      body: JSON.stringify(body),
      referrerPolicy: 'no-referrer',
      signal,
    });
  } catch (netErr: any) {
    if (netErr?.name === 'AbortError') {
      throw new Error('请求已取消');
    }
    throw new Error(`网络连接失败（无法连通 ${target.endpointUrl}，请检查网络或代理）: ${netErr?.message || netErr}`);
  }
}

async function ensureEndpointPermission(endpointUrl: string): Promise<void> {
  if (isBuiltinLocalOrigin(endpointUrl)) return;
  const granted = await hasOriginPermission(endpointUrl);
  if (!granted) {
    let origin = endpointUrl;
    try {
      origin = new URL(endpointUrl).origin;
    } catch {
      // keep raw
    }
    throw new Error(`未授权访问 ${origin}，请前往「设置」点击测试连接并授权该域名！`);
  }
}

export type ConnectionTestCategory = 'config' | 'auth' | 'network' | 'response' | 'permission';

export interface ConnectionTestResult {
  ok: boolean;
  latencyMs: number;
  model?: string;
  category?: ConnectionTestCategory;
  message: string;
}

/**
 * ADR-0007 / ticket 16：用极小真实请求验证目标档案的接口、模型与 Key。
 * 接受一份档案（可能是未保存的编辑值），组件不直接 fetch 大模型端点。
 */
export async function testApiConnection(settings: AISettings): Promise<ConnectionTestResult> {
  const startedAt = Date.now();
  const elapsed = () => Date.now() - startedAt;

  const target = resolveChatTarget(settings);
  if (!target.ok) {
    return {
      ok: false,
      latencyMs: 0,
      category: 'config',
      message: target.message,
    };
  }

  try {
    await ensureEndpointPermission(target.endpointUrl);
  } catch (permErr: any) {
    return {
      ok: false,
      latencyMs: 0,
      category: 'permission',
      message: permErr?.message || String(permErr),
    };
  }

  let response: Response;
  try {
    response = await postChatCompletions(target, {
      model: settings.model.trim(),
      messages: [{ role: 'user', content: 'ping' }],
      stream: false,
      max_tokens: 1,
      temperature: 0,
    });
  } catch (error: any) {
    return {
      ok: false,
      latencyMs: elapsed(),
      category: 'network',
      message: error?.message || String(error),
    };
  }

  const latencyMs = elapsed();

  if (!response.ok) {
    const errorText = await response.text();
    const category: ConnectionTestCategory = response.status === 401 || response.status === 403 ? 'auth' : 'response';
    const mapped = mapHttpError(response.status, errorText);
    let extraHint = '';
    if (response.status === 404) {
      const modelsUrl = target.endpointUrl.replace(/\/chat\/completions$/, '/models');
      let modelsOk = false;
      try {
        const modelsRes = await fetch(modelsUrl, {
          method: 'GET',
          headers: target.headers,
          referrerPolicy: 'no-referrer',
        });
        modelsOk = modelsRes.ok;
      } catch {
        modelsOk = false;
      }
      extraHint = modelsOk
        ? `（请求路径 ${target.endpointUrl}，但 ${modelsUrl} 可访问——请核对模型名或 /chat/completions 路由）`
        : `（实际请求 ${target.endpointUrl}）`;
    }
    return {
      ok: false,
      latencyMs,
      category,
      message: `AI 请求失败 [${response.status}]: ${mapped}${extraHint}`,
    };
  }

  let json: any;
  try {
    json = await response.json();
  } catch {
    return {
      ok: false,
      latencyMs,
      category: 'response',
      message: '接口返回了非 JSON 响应，无法确认模型是否可用',
    };
  }

  return {
    ok: true,
    latencyMs,
    model: typeof json?.model === 'string' ? json.model : settings.model.trim(),
    message: '连接成功',
  };
}

export interface ChatCallOverrides {
  settings?: AISettings;
  allowWebSearch?: boolean;
  maxTokens?: number;
  signal?: AbortSignal;
  retryOnRateLimit?: boolean;
}

async function callChatCompletions(
  messages: { role: string; content: string }[],
  temperature = 0.3,
  overrides: ChatCallOverrides = {}
): Promise<string> {
  const settings = overrides.settings ?? (await getAISettings());
  const target = resolveChatTarget(settings);
  if (!target.ok) {
    throw new Error(target.message);
  }

  await ensureEndpointPermission(target.endpointUrl);

  const extraParams = buildChatExtraParams(settings, {
    allowWebSearch: overrides.allowWebSearch,
    maxTokens: overrides.maxTokens,
  });

  const execute = async () => {
    const response = await postChatCompletions(
      target,
      {
        model: settings.model.trim(),
        messages,
        temperature,
        ...extraParams,
      },
      overrides.signal
    );

    if (!response.ok) {
      const errorText = await response.text();
      throw new Error(`AI 请求失败 [${response.status}]: ${mapHttpError(response.status, errorText)}`);
    }

    const json = await response.json();
    const rawText = json.choices?.[0]?.message?.content?.trim() || '';
    return stripCodeFence(rawText);
  };

  if (overrides.retryOnRateLimit) {
    return retryWithBackoff(execute, {
      maxRetries: 2,
      shouldAbort: () => Boolean(overrides.signal?.aborted),
    });
  }
  return execute();
}

export interface StreamChatOptions extends ChatCallOverrides {
  temperature?: number;
  onChunk?: (delta: string, fullText: string) => void;
}

/**
 * 侧边栏与交互式问答使用的流式对话接口：
 * 支持 OpenAI SSE (`text/event-stream`) 增量回调，也自动兼容返回普通 JSON 的代理接口。
 */
export async function streamChatCompletions(
  messages: ChatMessage[],
  options: StreamChatOptions = {}
): Promise<string> {
  const settings = options.settings ?? (await getAISettings());
  const target = resolveChatTarget(settings);
  if (!target.ok) {
    throw new Error(target.message);
  }
  await ensureEndpointPermission(target.endpointUrl);

  const extraParams = buildChatExtraParams(settings, {
    allowWebSearch: options.allowWebSearch,
    maxTokens: options.maxTokens,
  });

  const response = await postChatCompletions(
    target,
    {
      model: settings.model.trim(),
      messages,
      temperature: options.temperature ?? 0.4,
      stream: true,
      ...extraParams,
    },
    options.signal
  );

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`AI 请求失败 [${response.status}]: ${mapHttpError(response.status, errorText)}`);
  }

  const contentType = response.headers?.get?.('content-type') || '';
  if (!response.body || !contentType.includes('text/event-stream')) {
    const json = await response.json();
    const text = stripCodeFence(json?.choices?.[0]?.message?.content?.trim() || '');
    if (text) options.onChunk?.(text, text);
    return text;
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';
  let fullText = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() ?? '';

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line.startsWith('data:')) continue;
      const payload = line.slice(5).trim();
      if (!payload || payload === '[DONE]') continue;
      try {
        const parsed = JSON.parse(payload);
        if (parsed?.error?.message) {
          throw new Error(String(parsed.error.message));
        }
        const delta = parsed?.choices?.[0]?.delta?.content ?? parsed?.choices?.[0]?.message?.content ?? '';
        if (typeof delta === 'string' && delta.length > 0) {
          fullText += delta;
          options.onChunk?.(delta, fullText);
        }
      } catch (e) {
        if (e instanceof Error && !e.message.includes('JSON')) {
          throw e;
        }
      }
    }
  }

  return fullText.trim();
}

// -------------------------------------------------------------
// 阶段 1：快速粗读初筛（不打标签、不进行归类，仅初筛定级）
// -------------------------------------------------------------
export interface QuickTriageResult {
  summary: string;
  keyTakeaways: string[];
  triageRating: 'keep' | 'discard' | 'review';
  triageReason: string;
  isTruncated: boolean;
  totalWordCount: number;
  readingMode: 'quick';
}

export async function quickTriageArticleWithAI(
  article: {
    title: string;
    fullContent?: string;
    authorName?: string;
    voteupCount?: number;
    commentCount?: number;
    collectionTitle?: string;
  },
  options: { criteriaOverride?: string; settingsOverride?: AISettings } = {}
): Promise<QuickTriageResult> {
  const settings = options.settingsOverride ?? (await getAISettings());
  const { isTruncated, totalWordCount } = measureQuickTriageContent(article);

  const effectiveSettings = options.criteriaOverride?.trim()
    ? { ...settings, customTriagePrompt: options.criteriaOverride.trim() }
    : settings;

  const rawJson = await callChatCompletions(
    buildQuickTriageMessages(article, effectiveSettings),
    0.3,
    {
      settings: effectiveSettings,
      maxTokens: settings.maxTokensQuick,
      retryOnRateLimit: true,
    }
  );

  try {
    const parsed = parseAiJson<any>(rawJson);
    if (!parsed) throw new Error('粗读结果不是合法 JSON');
    return {
      summary: parsed.summary || '暂无摘要',
      keyTakeaways: Array.isArray(parsed.keyTakeaways) ? parsed.keyTakeaways : [],
      triageRating: ['keep', 'discard', 'review'].includes(parsed.triageRating)
        ? parsed.triageRating
        : 'review',
      triageReason: parsed.triageReason || 'AI已完成粗读初筛',
      isTruncated,
      totalWordCount,
      readingMode: 'quick',
    };
  } catch (err) {
    return {
      summary: rawJson.slice(0, 150),
      keyTakeaways: [],
      triageRating: 'review',
      triageReason: '解析初步筛选结果异常',
      isTruncated,
      totalWordCount,
      readingMode: 'quick',
    };
  }
}

// -------------------------------------------------------------
// 阶段 2：词条分类与标签提取（严格限制1~2个收敛标签，优先复用标签池）
// -------------------------------------------------------------
export interface CategorizeResult {
  tags: string[]; // 严格 1 ~ maxTagCount 个规范标签
  recommendedCategory: string;
  categorizeReason?: string;
  summary?: string; // AI 生成/提炼的简明描述 (受“描述开关”控制)
}

/**
 * 阶段 2 (Pass 1)：针对一批文章综合自适应提炼收敛的全局核心标签词典 (Taxonomy Synthesis)
 * 基于各文章的粗读/精读摘要，由大模型在全局视角提取规范、互斥、高聚合的标签库
 */
export async function synthesizeBatchTaxonomy(
  articles: {
    title: string;
    aiSummary?: string;
    aiKeyTakeaways?: string[];
    aiCommentsInsight?: string;
  }[],
  options: TaxonomyOptions = {}
): Promise<string[]> {
  if (articles.length === 0) return [];

  const settings = await getAISettings();
  const config = resolveTaxonomyConfig(settings, options);
  const { maxGlobalTags } = config;

  try {
    const rawJson = await callChatCompletions(buildTaxonomyMessages(articles, config), 0.2);

    const parsed = parseAiJson<unknown>(rawJson);
    if (Array.isArray(parsed)) {
      const clean = normalizeTags(parsed, maxGlobalTags);
      if (clean.length > 0) return clean;
    }
  } catch (err) {
    console.warn('全局标签聚类 Pass 1 提炼异常，将回退到默认高频词池:', err);
  }

  return [];
}

export async function categorizeArticleWithAI(
  article: {
    title: string;
    fullContent?: string;
    aiSummary?: string;
    collectionTitle?: string;
  },
  targetCollections: { id: string; title: string; description?: string }[],
  options?: string[] | CategorizeOptions
): Promise<CategorizeResult> {
  const settings = await getAISettings();
  const config = resolveCategorizeConfig(settings, options);
  const { maxTagCount, allowModifyDescription } = config;

  const rawJson = await callChatCompletions(buildCategorizeMessages(article, targetCollections, config));

  try {
    const parsed = parseAiJson<any>(rawJson);
    if (!parsed) throw new Error('词条分类结果不是合法 JSON');
    // 严格限制为 1 ~ maxTagCount 个规范标签，过滤无效空值与符号
    const cleanTags = normalizeTags(parsed.tags, maxTagCount);

    return {
      tags: cleanTags.length > 0 ? cleanTags : ['未归类'],
      recommendedCategory: parsed.recommendedCategory || '默认',
      categorizeReason: parsed.categorizeReason || 'AI已完成分类匹配',
      summary: allowModifyDescription ? parsed.summary?.trim() : undefined,
    };
  } catch (err) {
    return {
      tags: ['未归类'],
      recommendedCategory: '默认',
      categorizeReason: '解析词条分类结果异常',
    };
  }
}

export interface BatchCategorizeItem {
  id: string;
  tags: string[];
  recommendedCategory: string;
  categorizeReason?: string;
  summary?: string;
}

/**
 * 阶段 2 (Pass 2)：整批单次批量打标映射 (Batch One-Shot Categorization)
 * 将当前子批次（如 20 篇）打包在单次请求中，由 AI 在全局收敛的标签词库下，一次性返回整批文章的标签归属与推荐收藏夹
 */
export async function batchCategorizeArticlesWithAI(
  articles: {
    id: string;
    title: string;
    fullContent?: string;
    aiSummary?: string;
    aiKeyTakeaways?: string[];
    aiCommentsInsight?: string;
    collectionTitle?: string;
  }[],
  targetCollections: { id: string; title: string; description?: string }[],
  options: BatchCategorizeOptions = {}
): Promise<Map<string, BatchCategorizeItem>> {
  const resultMap = new Map<string, BatchCategorizeItem>();
  if (articles.length === 0) return resultMap;

  // 若只有 1 篇，直接调用单篇打标接口
  if (articles.length === 1) {
    const single = articles[0];
    if (!single) return resultMap;
    const res = await categorizeArticleWithAI(single, targetCollections, {
      batchTaxonomy: options.batchTaxonomy,
      maxTagCount: options.maxTagCount,
      allowModifyDescription: options.allowModifyDescription,
      existingTags: options.existingTags,
    });
    resultMap.set(single.id, {
      id: single.id,
      tags: res.tags,
      recommendedCategory: res.recommendedCategory,
      categorizeReason: res.categorizeReason,
      summary: res.summary,
    });
    return resultMap;
  }

  const settings = await getAISettings();
  const config = resolveBatchCategorizeConfig(settings, options);
  const { maxTagCount, allowModifyDescription, batchTaxonomy } = config;

  const rawJson = await callChatCompletions(
    buildBatchCategorizeMessages(articles, targetCollections, config)
  );

  try {
    const parsed: any = parseAiJson(rawJson);

    if (Array.isArray(parsed)) {
      for (let i = 0; i < articles.length; i++) {
        const art = articles[i];
        if (!art) continue;
        const item = parsed.find((p: any) => p && String(p.id).trim() === art.id) || parsed[i];
        if (item) {
          const cleanTags = normalizeTags(item.tags, maxTagCount);

          resultMap.set(art.id, {
            id: art.id,
            tags: cleanTags.length > 0 ? cleanTags : (batchTaxonomy.length > 0 ? [batchTaxonomy[0] ?? '未归类'] : ['未归类']),
            recommendedCategory: item.recommendedCategory || '默认',
            categorizeReason: item.categorizeReason || 'AI整批聚类匹配',
            summary: allowModifyDescription ? item.summary?.trim() : undefined,
          });
        }
      }
    }
  } catch (err) {
    console.warn('整批一次性打标 JSON 解析异常，准备自动兜底:', err);
  }

  // 兜底处理：若某篇文章在批量返回中遗漏，为其单独调用单篇打标保证 100% 成功
  for (const art of articles) {
    if (!resultMap.has(art.id)) {
      try {
        const fallbackRes = await categorizeArticleWithAI(art, targetCollections, {
          batchTaxonomy,
          maxTagCount,
          allowModifyDescription,
          existingTags: options.existingTags,
        });
        resultMap.set(art.id, {
          id: art.id,
          tags: fallbackRes.tags,
          recommendedCategory: fallbackRes.recommendedCategory,
          categorizeReason: fallbackRes.categorizeReason,
          summary: fallbackRes.summary,
        });
      } catch {
        resultMap.set(art.id, {
          id: art.id,
          tags: batchTaxonomy.length > 0 ? [batchTaxonomy[0] ?? '未归类'] : ['未归类'],
          recommendedCategory: '默认',
          categorizeReason: 'AI打标完成',
        });
      }
    }
  }

  return resultMap;
}

// -------------------------------------------------------------
// 阶段 3：全文深度精读（无字数截断限制 + 抓取热评Top5争议与实操深度洞察）
// -------------------------------------------------------------
export interface DeepReadResult {
  summary: string;
  keyTakeaways: string[];
  commentsInsight: string;
  hotComments: string[];
  readingMode: 'deep';
  isTruncated: false;
  totalWordCount?: number;
}

export async function deepReadArticleWithAI(
  article: {
    title: string;
    fullContent?: string;
    authorName?: string;
    voteupCount?: number;
    commentCount?: number;
    collectionTitle?: string;
  },
  hotComments: string[] = [],
  options: { settingsOverride?: AISettings } = {}
): Promise<DeepReadResult> {
  const settings = options.settingsOverride ?? (await getAISettings());
  const rawJson = await callChatCompletions(buildDeepReadMessages(article, hotComments), 0.3, {
    settings,
    allowWebSearch: true,
    maxTokens: settings.maxTokensDeep,
    retryOnRateLimit: true,
  });

  try {
    const parsed = parseAiJson<any>(rawJson);
    if (!parsed) throw new Error('精读结果不是合法 JSON');
    return {
      summary: parsed.summary || '暂无深度精读摘要',
      keyTakeaways: Array.isArray(parsed.keyTakeaways) ? parsed.keyTakeaways : [],
      commentsInsight: parsed.commentsInsight || '暂无关键争议补充',
      hotComments,
      readingMode: 'deep',
      isTruncated: false,
    };
  } catch (err) {
    return {
      summary: rawJson.slice(0, 180),
      keyTakeaways: [],
      commentsInsight: '深度解析异常',
      hotComments,
      readingMode: 'deep',
      isTruncated: false,
    };
  }
}

// -------------------------------------------------------------
// 通用多模式分析入口（兼容 AutoOrganizeModal 与历史调用）
// -------------------------------------------------------------
export interface AnalyzeOptions {
  mode?: 'quick' | 'categorize' | 'deep';
  hotComments?: string[];
  existingTags?: string[];
}

export interface AIAnalysisResult {
  summary: string;
  keyTakeaways: string[];
  recommendedCategory: string;
  categorizeReason?: string;
  triageRating: 'keep' | 'discard' | 'review';
  triageReason: string;
  tags?: string[];
  commentsInsight?: string;
  isTruncated: boolean;
  totalWordCount: number;
  readingMode: 'quick' | 'deep';
}

export async function analyzeArticleWithAI(
  article: {
    title: string;
    fullContent?: string;
    authorName?: string;
    voteupCount?: number;
    commentCount?: number;
    collectionTitle?: string;
    aiSummary?: string;
  },
  targetCollections: { id: string; title: string; description?: string }[] = [],
  options: AnalyzeOptions = {}
): Promise<AIAnalysisResult> {
  const mode = options.mode || 'quick';

  if (mode === 'categorize') {
    const catRes = await categorizeArticleWithAI(
      article,
      targetCollections,
      options.existingTags || []
    );
    return {
      summary: article.aiSummary || '',
      keyTakeaways: [],
      recommendedCategory: catRes.recommendedCategory,
      categorizeReason: catRes.categorizeReason,
      triageRating: 'review',
      triageReason: catRes.categorizeReason || '',
      tags: catRes.tags,
      isTruncated: false,
      totalWordCount: (article.fullContent || article.title).length,
      readingMode: 'quick',
    };
  }

  if (mode === 'deep') {
    const deepRes = await deepReadArticleWithAI(article, options.hotComments || []);
    return {
      summary: deepRes.summary,
      keyTakeaways: deepRes.keyTakeaways,
      recommendedCategory: '',
      triageRating: 'keep',
      triageReason: '深度精读已完成',
      commentsInsight: deepRes.commentsInsight,
      isTruncated: false,
      totalWordCount: (article.fullContent || article.title).length,
      readingMode: 'deep',
    };
  }

  // 默认：快速粗读初筛（不打标签）
  const quickRes = await quickTriageArticleWithAI(article);
  return {
    summary: quickRes.summary,
    keyTakeaways: quickRes.keyTakeaways,
    recommendedCategory: '',
    triageRating: quickRes.triageRating,
    triageReason: quickRes.triageReason,
    isTruncated: quickRes.isTruncated,
    totalWordCount: quickRes.totalWordCount,
    readingMode: 'quick',
  };
}

/**
 * 为某个收藏夹的内容生成 50 字精炼简介
 */
export async function generateCollectionDescription(
  articles: { title: string; fullContent?: string }[]
): Promise<string> {
  return await callChatCompletions(buildCollectionDescriptionMessages(articles), 0.7);
}

export interface AiTagSuggestionItem {
  id: string;
  addTags: string[];
  removeTags: string[];
}

export interface AiTagSuggestionResult {
  newTags: Array<{ name: string; description?: string }>;
  items: AiTagSuggestionItem[];
}

/**
 * 「✦ AI 打标签」统一接口：只生成标签建议与拟新建标签，由弹窗展示供人工确认后应用。
 */
export async function suggestTagsWithAI(params: {
  unitLabel: '内容' | 'UP 主' | '摘读记录';
  instruction: string;
  candidates: readonly AiTaggingCandidate[];
  availableTags: readonly AiTaggingAvailableTag[];
  newTagLimit: number;
  allowRemove: boolean;
  settings?: AISettings;
}): Promise<AiTagSuggestionResult> {
  if (params.candidates.length === 0) {
    return { newTags: [], items: [] };
  }
  const messages = buildAiTaggingMessages(params);
  const raw = await callChatCompletions(messages, 0.2, {
    settings: params.settings,
    retryOnRateLimit: true,
  });
  const parsed = parseAiJson<any>(raw);
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('AI 打标签返回格式无法解析');
  }

  const rawNewTags = Array.isArray(parsed.newTags) ? parsed.newTags : [];
  const existingNames = new Set(params.availableTags.map((t) => t.name));
  const newTags: Array<{ name: string; description?: string }> = [];
  for (const nt of rawNewTags) {
    if (newTags.length >= Math.max(0, params.newTagLimit)) break;
    const name = String(nt?.name ?? '').trim().replace(/^#+/, '').slice(0, 15);
    if (!name || existingNames.has(name) || newTags.some((x) => x.name === name)) continue;
    const desc = typeof nt?.description === 'string' ? nt.description.trim().slice(0, 80) : undefined;
    newTags.push({ name, description: desc });
  }

  const rawItems = Array.isArray(parsed.items) ? parsed.items : [];
  const items: AiTagSuggestionItem[] = [];
  for (const it of rawItems) {
    const id = String(it?.id ?? '').trim();
    if (!id) continue;
    const addTags = normalizeTags(it?.addTags, 5);
    const removeTags = params.allowRemove ? normalizeTags(it?.removeTags, 5) : [];
    if (addTags.length > 0 || removeTags.length > 0) {
      items.push({ id, addTags, removeTags });
    }
  }

  return { newTags, items };
}
