import { db } from '../db';

export const MAX_NON_STARRED_CONVERSATIONS = 500;

export interface StorageStatRow {
  label: string;
  used: string;
  limit: string;
  note: string;
}

export interface AIBudgetRow {
  stage: string;
  limit: string;
  note: string;
}

export interface StorageSnapshot {
  rows: StorageStatRow[];
  aiBudgets: AIBudgetRow[];
  nonStarredConversations: number;
  starredConversations: number;
}

export interface StorageStatsInput {
  collectionsCount: number;
  articlesCount: number;
  trashedArticlesCount: number;
  recordsCount: number;
  starredRecordsCount: number;
  nonStarredConversations: number;
  starredConversations: number;
  followeesCount: number;
  tagsCount: number;
  readingQueueCount: number;
  chromeStorageBytes?: number;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function buildStorageSnapshot(input: StorageStatsInput): StorageSnapshot {
  const rows: StorageStatRow[] = [
    {
      label: '收藏夹与文章快照',
      used: `${input.collectionsCount} 夹 · ${input.articlesCount} 篇`,
      limit: '不自动删',
      note: `含已移出分拣范围 ${input.trashedArticlesCount} 篇；刷新时增量安全保留本地 AI 产物`,
    },
    {
      label: '摘读记录',
      used: `${input.recordsCount} 条（★ ${input.starredRecordsCount} 条）`,
      limit: '不自动删',
      note: '星标与自定义标签永久保留，支持导出 Markdown 与 ZIP',
    },
    {
      label: 'AI 对话历史',
      used: `${input.nonStarredConversations} 段${input.starredConversations > 0 ? `（★ 星标 ${input.starredConversations} 段不计）` : ''}`,
      limit: `${MAX_NON_STARRED_CONVERSATIONS} 段`,
      note: '超过上限时自动淘汰最旧的非星标对话；星标记录的对话永久保留',
    },
    {
      label: '关注创作者',
      used: `${input.followeesCount} 位`,
      limit: '不自动删',
      note: '含更新状态缓存与作者标签',
    },
    {
      label: '结构化标签 & 待读清单',
      used: `${input.tagsCount} 个标签 · ${input.readingQueueCount} 篇待读`,
      limit: '不自动删',
      note: '包含 11 色标签定义与 AI 标签说明规则',
    },
  ];

  if (typeof input.chromeStorageBytes === 'number') {
    rows.push({
      label: '配置与权限设置（chrome.storage）',
      used: formatBytes(input.chromeStorageBytes),
      limit: '10 MB+',
      note: '含 API 配置档案（仅存本机）、页面标记矩阵与快捷追问预设',
    });
  }

  const aiBudgets: AIBudgetRow[] = [
    { stage: '阶段 1 · 快速粗读', limit: '正文前 3,000 字', note: '截断长文快速初筛，降低首轮筛查开销' },
    { stage: '阶段 2 · 词条分类', limit: '单篇 1,500 字 / 批量 160 字摘要', note: 'Two-Pass 全局聚类后单次批量映射' },
    { stage: '阶段 3 · 全文精读', limit: '全文不截断 + 热评 Top 5', note: '完整深读正文与评论区高赞争议补充' },
    { stage: 'AI 侧边栏对话', limit: '单页正文上限 24,000 字', note: '知乎问答/专栏或已授权网页正文随对话上下文发送' },
  ];

  return {
    rows,
    aiBudgets,
    nonStarredConversations: input.nonStarredConversations,
    starredConversations: input.starredConversations,
  };
}

export async function collectLiveStorageSnapshot(): Promise<StorageSnapshot> {
  const [collections, articles, records, conversations, followees, tags, queue] = await Promise.all([
    db.collections.count(),
    db.articles.toArray(),
    db.readingRecords.toArray(),
    db.conversations.toArray(),
    db.followees.count(),
    db.tags.count(),
    db.readingQueue.count(),
  ]);

  const starredRecordIds = new Set(records.filter((r) => r.starred).map((r) => r.id));
  let starredConversations = 0;
  let nonStarredConversations = 0;
  for (const conv of conversations) {
    if (starredRecordIds.has(conv.recordId)) {
      starredConversations += 1;
    } else {
      nonStarredConversations += 1;
    }
  }

  let chromeStorageBytes: number | undefined;
  if (typeof chrome !== 'undefined' && chrome.storage?.local?.getBytesInUse) {
    try {
      chromeStorageBytes = await chrome.storage.local.getBytesInUse(null);
    } catch {
      chromeStorageBytes = undefined;
    }
  }

  return buildStorageSnapshot({
    collectionsCount: collections,
    articlesCount: articles.length,
    trashedArticlesCount: articles.filter((a) => a.inTrash).length,
    recordsCount: records.length,
    starredRecordsCount: starredRecordIds.size,
    nonStarredConversations,
    starredConversations,
    followeesCount: followees,
    tagsCount: tags,
    readingQueueCount: queue,
    chromeStorageBytes,
  });
}
