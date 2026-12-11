import Dexie, { type Table } from 'dexie';
import { buildFillPatch } from './aiPropagation';
import { mergeArticle, pickInheritanceSource } from './mergeArticle';

export interface ZhihuCollection {
  id: string; // 收藏夹 ID (纯数字字符串)
  title: string;
  itemCount?: number;
  description?: string;
  updatedTime?: number;
  /** 是否勾选参与分拣同步（未定义时视为 true，兼容存量数据） */
  includedInTriage?: boolean;
  /** 是否为私密收藏夹 */
  isPrivate?: boolean;
  /** 收藏夹专属「判断标准」Prompt，优先于全局默认分拣提示词 */
  criteria?: string;
  /** 收藏夹专属 AI 配置档案 ID；未设置时使用当前激活档案 */
  profileId?: string;
  /** 收藏夹专属「开启思考」开关 */
  enableThinking?: boolean;
  /** 收藏夹专属「联网核实」开关 */
  enableWebSearch?: boolean;
}

export interface ZhihuArticleItem {
  id: string; // 唯一 key: `${collectionId}_${contentId}`
  contentId: string;
  contentType: 'answer' | 'article' | 'pin' | string;
  collectionId: string;
  collectionTitle: string;
  title: string;
  authorName?: string;
  authorAvatar?: string;
  authorToken?: string;
  url: string;
  createdTime?: number;
  updatedTime?: number;
  voteupCount?: number;
  commentCount?: number;
  
  // 抓取到的完整正文
  fullContent?: string;
  isDeletedOrInvalid?: boolean; // 是否是已删除或失效内容

  // 标签体系 (MoonDigest 风格)
  tags?: string[];

  // AI 摘读与观点分析结果 (三阶段递进：粗读 -> 分类 -> 精读)
  aiSummary?: string;
  aiKeyTakeaways?: string[]; // 核心要点
  aiCategory?: string; // AI 推荐归类收藏夹
  aiCategoryReason?: string; // 归类理由
  aiTriageRating?: 'keep' | 'discard' | 'review'; // 分拣评级: 值得留(keep) / 可清理(discard) / 不确定(review)
  aiTriageReason?: string; // 建议理由
  aiCommentsInsight?: string; // 评论区高赞焦点与争议洞察
  hotComments?: string[]; // 抓取到的热评/神评 Top 5
  aiProcessedAt?: number; // 阶段1: 粗读初筛完成时间
  aiClassifiedAt?: number; // 阶段2: 词条分类与标签完成时间
  aiDeepReadAt?: number; // 阶段3: 全文精读完成时间

  // 粗读与深读模式状态 (MoonDigest 风格)
  aiReadingMode?: 'quick' | 'deep'; // 'quick' 粗读 (正文3000字截断) | 'deep' 深读 (全文无限制+热评Top5)
  isTruncated?: boolean; // 粗读时是否因超过3000字截断未读完全文
  totalWordCount?: number; // 全文字数统计

  // 已移出分拣范围 / 回收站状态
  inTrash?: boolean;
  trashedAt?: number;
  trashReason?: 'manual' | 'vanished' | 'unselected_collection' | 'deleted_collection';

  // 个人备注、人工保留锁定与阅读进度
  userNote?: string;
  userNoteUpdatedAt?: number;
  userKept?: boolean;
  keptAt?: number;
  readProgress?: number; // 0 ~ 100
  readCompleted?: boolean;

  // 用户操作状态
  selected?: boolean;
  markedForDelete?: boolean;
}

export interface AISettings {
  endpoint: string; // 例如: https://api.deepseek.com/v1 或 http://127.0.0.1:11434/v1
  model: string;    // 例如: deepseek-chat 或 qwen2.5:7b
  apiKey: string;
  promptTemplate?: string;
  customTriagePrompt?: string;     // 分拣筛选自定义提示词 (值得留/可清理/不确定评级标准)
  customCategorizePrompt?: string; // 词条分类与标签提取自定义提示词
  maxTagCount?: number;            // AI 生成标签数量上限 (1 ~ 5，默认 2)
  allowModifyTags?: boolean;        // 重新分类时允许覆盖修改已有标签 (默认 true)
  allowModifyDescription?: boolean; // AI 分类时允许生成/修改文章摘要描述 (默认 true)
  batchLimitQuick?: number;         // 快速粗读单批上限 (默认 30)
  batchLimitCategorize?: number;    // 词条分类单批上限 (默认 20)
  batchLimitDeep?: number;          // 全文精读单批上限 (默认 10)
  maxGlobalTags?: number;           // 批次全局总标签数上限 (默认 8)
  adaptiveGlobalTags?: boolean;     // 自适应总标签数模式 (默认 true)
  // 侧边栏与网页摘读提示词配置
  zhihuSystemPrompt?: string;
  zhihuSummaryPrompt?: string;
  zhihuQuickPrompts?: string[];
  webSystemPrompt?: string;
  webSummaryPrompt?: string;
  webQuickPrompts?: string[];
  // 平台能力与限流治理
  enableThinking?: boolean;
  enableWebSearch?: boolean;
  requestIntervalSec?: number;
  maxTokensQuick?: number;
  maxTokensCategorize?: number;
  maxTokensDeep?: number;
}

export interface TagDefinition {
  id: string;
  /** 作用域：collection:<id> | 'history' | 'follows' | 'global' */
  scope: string;
  name: string;
  color: string;
  /** 写给 AI 看的标签适用规则（≤80 字） */
  description?: string;
  updatedAt: number;
}

export interface ChatTurn {
  role: 'user' | 'assistant';
  content: string;
  createdAt: number;
  error?: string;
}

export interface ReadingRecord {
  id: string; // `zhihu:${contentId}` 或 `web:${normalizedUrl}`
  kind: 'zhihu' | 'web';
  url: string;
  title: string;
  author?: string;
  site?: string;
  contentId?: string;
  contentType?: string;
  excerpt?: string;
  pageMarkdown?: string;
  starred?: boolean;
  tags: string[];
  userNote?: string;
  aiSummary?: string;
  aiTriageRating?: 'keep' | 'discard' | 'review';
  createdAt: number;
  updatedAt: number;
}

export interface ReadingConversation {
  id: string;
  recordId: string;
  title: string;
  url: string;
  messages: ChatTurn[];
  profileId?: string;
  createdAt: number;
  updatedAt: number;
}

export type FolloweeActivityStatus =
  | 'active'
  | 'slow'
  | 'dormant'
  | 'no_posts'
  | 'deactivated'
  | 'unchecked';

export interface ZhihuFollowee {
  id: string; // urlToken
  urlToken: string;
  name: string;
  headline?: string;
  avatarUrl?: string;
  followerCount?: number;
  answerCount?: number;
  articlesCount?: number;
  url: string;
  groupIds: string[];
  tags: string[];
  lastPostAt?: number;
  lastPostTitle?: string;
  lastPostUrl?: string;
  activityStatus: FolloweeActivityStatus;
  postsCleared?: boolean;
  unfollowed?: boolean;
  unfollowedAt?: number;
  updatedAt: number;
}

export interface FollowGroup {
  id: string;
  name: string;
  isBuiltin?: boolean;
}

export interface ReadingQueueItem {
  id: string; // articleId
  articleId: string;
  contentId: string;
  title: string;
  url: string;
  collectionTitle: string;
  addedAt: number;
}

export class ZhihuDigestDatabase extends Dexie {
  collections!: Table<ZhihuCollection, string>;
  articles!: Table<ZhihuArticleItem, string>;
  tags!: Table<TagDefinition, string>;
  readingRecords!: Table<ReadingRecord, string>;
  conversations!: Table<ReadingConversation, string>;
  followees!: Table<ZhihuFollowee, string>;
  followGroups!: Table<FollowGroup, string>;
  readingQueue!: Table<ReadingQueueItem, string>;

  constructor() {
    super('ZhihuDigestDB');
    this.version(1).stores({
      collections: 'id, title, updatedTime',
      articles: 'id, contentId, collectionId, contentType, title, aiTriageRating, isDeletedOrInvalid, updatedTime',
    });
    this.version(2).stores({
      collections: 'id, title, updatedTime',
      articles: 'id, contentId, collectionId, contentType, title, aiTriageRating, inTrash, isDeletedOrInvalid, updatedTime',
    });
    this.version(3).stores({
      collections: 'id, title, updatedTime, includedInTriage',
      articles: 'id, contentId, collectionId, contentType, title, aiTriageRating, inTrash, userKept, isDeletedOrInvalid, updatedTime',
      tags: 'id, scope, name, updatedAt',
      readingRecords: 'id, kind, url, contentId, starred, updatedAt',
      conversations: 'id, recordId, url, updatedAt',
      followees: 'id, urlToken, activityStatus, unfollowed, updatedAt',
      followGroups: 'id, name',
      readingQueue: 'id, contentId, addedAt',
    });
  }
}

export const db = new ZhihuDigestDatabase();

/**
 * 增量安全合并写入文章条目 (Safe Upsert)
 * 从知乎拉取最新信息（点赞数、评论数、正文等），绝不覆盖本地已有分析产物
 * 完整保留：tags, aiSummary, aiKeyTakeaways, aiTriageRating, aiTriageReason,
 * aiCategory, aiCategoryReason, aiCommentsInsight, hotComments,
 * aiProcessedAt, aiClassifiedAt, aiDeepReadAt, aiReadingMode,
 * inTrash, trashedAt, markedForDelete 等本地字段
 *
 * 一行 = 一条「收藏夹成员关系」，主键 `${collectionId}_${contentId}`。
 * 同一内容收进多个收藏夹会保留多行；新成员按 `pickInheritanceSource` 从产物最完整的
 * 同内容行继承（见 GLOSSARY「收藏夹成员」、ticket 12）。
 */
export async function safeUpsertArticles(newItems: ZhihuArticleItem[]): Promise<void> {
  if (!newItems || newItems.length === 0) return;

  const ids = newItems.map((item) => item.id);
  const existingList = await db.articles.where('id').anyOf(ids).toArray();
  const existingMap = new Map(existingList.map((a) => [a.id, a]));

  const contentIds = newItems.map((item) => item.contentId).filter(Boolean);
  const existingByContentList = await db.articles.where('contentId').anyOf(contentIds).toArray();

  // 同一内容可能存在于多个收藏夹（多行成员关系）。继承来源取产物最完整的一行，
  // 避免「新成员继承了一个还没分析过的空行」。
  const rowsByContent = new Map<string, ZhihuArticleItem[]>();
  for (const row of existingByContentList) {
    const rows = rowsByContent.get(row.contentId) ?? [];
    rows.push(row);
    rowsByContent.set(row.contentId, rows);
  }
  const existingByContentMap = new Map<string, ZhihuArticleItem>();
  for (const [contentId, rows] of rowsByContent) {
    const source = pickInheritanceSource(rows);
    if (source) existingByContentMap.set(contentId, source);
  }

  const mergedItems: ZhihuArticleItem[] = newItems.map((newItem) => {
    const existing = existingMap.get(newItem.id) || existingByContentMap.get(newItem.contentId);
    if (!existing) return newItem;
    return mergeArticle(existing, newItem);
  });

  await db.articles.bulkPut(mergedItems);
}

export interface ApplyAIResultOptions {
  /** 是否把结果补到同 contentId 的其他成员行，默认 true（见 ADR-0005） */
  propagate?: boolean;
}

export interface ApplyAIResultOutcome {
  /** 直接写入的目标行数：0 表示文章已不存在，1 表示成功 */
  updated: number;
  /** 收到了空缺补全的同内容成员行数 */
  filled: number;
}

/**
 * 写入 AI 产物（ADR-0005）。
 *
 * - 目标行整体写入；
 * - 同 `contentId` 的其他成员行只补自己仍然为空的字段，绝不覆盖已有产物或用户手工结果；
 * - 成员特有的字段（collectionId / inTrash / selected / markedForDelete）不参与传播。
 *
 * 三个单篇 AI 分支（粗读 / 分类 / 精读）与队列的分类批处理都应当走这里，
 * 否则同一内容的其他成员会停留在「未处理」，下次再被选中时重复付费。
 */
export async function applyAIResult(
  articleId: string,
  patch: Partial<ZhihuArticleItem>,
  options: ApplyAIResultOptions = {}
): Promise<ApplyAIResultOutcome> {
  const source = await db.articles.get(articleId);
  if (!source) return { updated: 0, filled: 0 };

  await db.articles.update(articleId, patch);

  const contentId = source.contentId?.trim();
  if (options.propagate === false || !contentId) {
    return { updated: 1, filled: 0 };
  }

  const siblings = await db.articles.where('contentId').equals(contentId).toArray();
  let filled = 0;

  for (const sibling of siblings) {
    if (sibling.id === articleId) continue;

    const fill = buildFillPatch(sibling, patch);
    if (Object.keys(fill).length === 0) continue;

    await db.articles.update(sibling.id, fill);
    filled += 1;
  }

  return { updated: 1, filled };
}

/**
 * 同步用户标注（备注、人工保留、阅读进度、标签）到同 `contentId` 的全部收藏夹成员行。
 */
export async function updateContentSharedFields(
  contentId: string,
  patch: Partial<Pick<ZhihuArticleItem, 'userNote' | 'userNoteUpdatedAt' | 'userKept' | 'keptAt' | 'readProgress' | 'readCompleted' | 'tags'>>
): Promise<number> {
  const cleanId = contentId.trim();
  if (!cleanId) return 0;
  const rows = await db.articles.where('contentId').equals(cleanId).toArray();
  if (rows.length === 0) return 0;
  await db.articles.bulkUpdate(rows.map((r) => ({ key: r.id, changes: patch })));
  return rows.length;
}

