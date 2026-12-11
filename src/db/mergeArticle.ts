import type { ZhihuArticleItem } from './index';

/**
 * 同一 `contentId` 可能对应多行——每行代表「一条收藏夹成员关系」（`id = ${collectionId}_${contentId}`）。
 * 当新成员加入时需要从已有成员中继承 AI 产物，此时应选产物最完整的一行，
 * 而不是依赖查询顺序。时间戳越新说明推进得越深。
 *
 * 同分时按 id 字典序取最小值，保证结果与输入顺序无关。
 */
export function pickInheritanceSource(
  rows: readonly ZhihuArticleItem[]
): ZhihuArticleItem | undefined {
  let best: ZhihuArticleItem | undefined;
  let bestScore = -1;

  for (const row of rows) {
    const score = Math.max(row.aiDeepReadAt ?? 0, row.aiClassifiedAt ?? 0, row.aiProcessedAt ?? 0);
    if (score > bestScore || (score === bestScore && best !== undefined && row.id < best.id)) {
      best = row;
      bestScore = score;
    }
  }

  return best;
}

/**
 * 合并一篇「远端刷新得到的文章」与「本地已有文章」。
 *
 * 规则：远端字段（标题、正文、点赞、评论、时间等）覆盖本地；
 * 本地 AI 产物与用户标记一律保留，绝不被远端空值冲掉。
 *
 * 纯函数，不触碰数据库——见 ADR-0001 与 ticket 05 的特征测试。
 */
export function mergeArticle(
  existing: ZhihuArticleItem,
  incoming: ZhihuArticleItem
): ZhihuArticleItem {
  return {
    ...incoming,
    // 标签：本地非空则优先（用户可能手工改过），否则采用远端
    tags: existing.tags && existing.tags.length > 0 ? existing.tags : incoming.tags,

    // AI 产物：本地有值即保留
    aiSummary: existing.aiSummary || incoming.aiSummary,
    aiKeyTakeaways: existing.aiKeyTakeaways || incoming.aiKeyTakeaways,
    aiCategory: existing.aiCategory || incoming.aiCategory,
    aiCategoryReason: existing.aiCategoryReason || incoming.aiCategoryReason,
    aiTriageRating: existing.aiTriageRating || incoming.aiTriageRating,
    aiTriageReason: existing.aiTriageReason || incoming.aiTriageReason,
    aiCommentsInsight: existing.aiCommentsInsight || incoming.aiCommentsInsight,
    hotComments: existing.hotComments || incoming.hotComments,

    // 阶段完成标记：仍是「是否处理过」的唯一依据（ADR-0004）
    aiProcessedAt: existing.aiProcessedAt || incoming.aiProcessedAt,
    aiClassifiedAt: existing.aiClassifiedAt || incoming.aiClassifiedAt,
    aiDeepReadAt: existing.aiDeepReadAt || incoming.aiDeepReadAt,

    // 以下字段用 ?? 而非 ||：false / 0 是有效值，不能因 falsy 被远端覆盖
    aiReadingMode: existing.aiReadingMode || incoming.aiReadingMode,
    isTruncated: existing.isTruncated ?? incoming.isTruncated,
    totalWordCount: existing.totalWordCount ?? incoming.totalWordCount,
    inTrash: existing.inTrash ?? incoming.inTrash,
    trashedAt: existing.trashedAt ?? incoming.trashedAt,
    trashReason: existing.trashReason ?? incoming.trashReason,
    userNote: existing.userNote ?? incoming.userNote,
    userNoteUpdatedAt: existing.userNoteUpdatedAt ?? incoming.userNoteUpdatedAt,
    userKept: existing.userKept ?? incoming.userKept,
    keptAt: existing.keptAt ?? incoming.keptAt,
    readProgress: existing.readProgress ?? incoming.readProgress,
    readCompleted: existing.readCompleted ?? incoming.readCompleted,
    authorToken: incoming.authorToken || existing.authorToken,
    selected: existing.selected ?? incoming.selected,
    markedForDelete: existing.markedForDelete ?? incoming.markedForDelete,
  };
}
