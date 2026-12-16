import { db, updateContentSharedFields } from '../db';
import {
  loadSiteBadgeConfig,
  type SiteBadgeAuthorPayload,
  type SiteBadgeContentPayload,
  type SiteBadgeSnapshotResponse,
  type SiteBadgeTagMeta,
} from './siteBadges';
import { normalizeTagName, upsertTagDefinition } from './tagSystem';

const RATING_PRIORITY: Record<'keep' | 'review' | 'discard', number> = {
  keep: 3,
  review: 2,
  discard: 1,
};

function pickStrongerRating(
  a?: 'keep' | 'discard' | 'review',
  b?: 'keep' | 'discard' | 'review'
): 'keep' | 'discard' | 'review' | undefined {
  if (!a) return b;
  if (!b) return a;
  return RATING_PRIORITY[a] >= RATING_PRIORITY[b] ? a : b;
}

export async function buildSiteBadgesSnapshot(req: {
  contentIds?: string[];
  authorTokens?: string[];
}): Promise<SiteBadgeSnapshotResponse> {
  const cleanContentIds = Array.from(
    new Set((req.contentIds ?? []).map((s) => s.trim()).filter(Boolean))
  );
  const cleanTokens = Array.from(
    new Set((req.authorTokens ?? []).map((s) => s.trim()).filter(Boolean))
  );

  const [config, allTags, collections] = await Promise.all([
    loadSiteBadgeConfig(),
    db.tags.toArray(),
    db.collections.toArray(),
  ]);

  const collectionTitleMap = new Map(collections.map((c) => [c.id, c.title]));
  const contentTagMap = new Map<string, SiteBadgeTagMeta>();
  const authorTagMap = new Map<string, SiteBadgeTagMeta>();

  for (const tag of allTags) {
    if (tag.scope === 'follows') {
      if (!authorTagMap.has(tag.name)) {
        authorTagMap.set(tag.name, { name: tag.name, color: tag.color });
      }
    } else if (
      tag.scope === 'global' ||
      tag.scope === 'history' ||
      tag.scope.startsWith('collection:')
    ) {
      if (!contentTagMap.has(tag.name)) {
        contentTagMap.set(tag.name, { name: tag.name, color: tag.color });
      }
    }
  }

  const contentMap: Record<string, SiteBadgeContentPayload> = {};

  if (cleanContentIds.length > 0) {
    const [articleRows, historyRecords, queueRows] = await Promise.all([
      db.articles.where('contentId').anyOf(cleanContentIds).toArray(),
      db.readingRecords.bulkGet(cleanContentIds.map((id) => `zhihu:${id}`)),
      db.readingQueue.where('contentId').anyOf(cleanContentIds).toArray(),
    ]);

    const queueSet = new Set(queueRows.map((q) => q.contentId));
    const historyMap = new Map(
      historyRecords
        .filter((r): r is NonNullable<typeof r> => Boolean(r && r.contentId))
        .map((r) => [r.contentId as string, r])
    );

    const grouped = new Map<string, typeof articleRows>();
    for (const row of articleRows) {
      if (row.inTrash) continue;
      const list = grouped.get(row.contentId);
      if (list) list.push(row);
      else grouped.set(row.contentId, [row]);
    }

    for (const contentId of cleanContentIds) {
      const rows = grouped.get(contentId) ?? [];
      const historyRec = historyMap.get(contentId);
      const inQueue = queueSet.has(contentId);
      if (rows.length === 0 && !historyRec && !inQueue) continue;

      let rating = historyRec?.aiTriageRating;
      let summary = historyRec?.aiSummary;
      const tagSet = new Set<string>(historyRec?.tags ?? []);
      const titleSet = new Set<string>();
      let maxProgress = 0;
      let readCompleted = false;
      let userKept = false;
      let aiClassifiedAt: number | undefined;
      let aiDeepReadAt: number | undefined;

      for (const row of rows) {
        rating = pickStrongerRating(rating, row.aiTriageRating);
        if (!summary && row.aiSummary) summary = row.aiSummary;
        for (const t of row.tags ?? []) tagSet.add(t);
        const colTitle = collectionTitleMap.get(row.collectionId) || row.collectionTitle;
        if (colTitle) titleSet.add(colTitle);
        if (typeof row.readProgress === 'number' && row.readProgress > maxProgress) {
          maxProgress = row.readProgress;
        }
        if (row.readCompleted) readCompleted = true;
        if (row.userKept) userKept = true;
        if (row.aiClassifiedAt && (!aiClassifiedAt || row.aiClassifiedAt > aiClassifiedAt)) {
          aiClassifiedAt = row.aiClassifiedAt;
        }
        if (row.aiDeepReadAt && (!aiDeepReadAt || row.aiDeepReadAt > aiDeepReadAt)) {
          aiDeepReadAt = row.aiDeepReadAt;
        }
      }

      contentMap[contentId] = {
        contentId,
        rating,
        summary,
        tags: Array.from(tagSet),
        readProgress: maxProgress > 0 ? maxProgress : undefined,
        readCompleted: readCompleted || undefined,
        userKept: userKept || undefined,
        inQueue: inQueue || undefined,
        inHistory: Boolean(historyRec) || undefined,
        collectionTitles: Array.from(titleSet),
        aiClassifiedAt,
        aiDeepReadAt,
      };
    }
  }

  const authorMap: Record<string, SiteBadgeAuthorPayload> = {};
  if (cleanTokens.length > 0) {
    const followees = await db.followees.bulkGet(cleanTokens);
    for (const item of followees) {
      if (!item || item.unfollowed) continue;
      authorMap[item.urlToken] = {
        authorToken: item.urlToken,
        authorName: item.name,
        tags: item.tags ?? [],
        activityStatus: item.activityStatus,
        isSpecialFollow: item.groupIds?.includes('special') || undefined,
      };
    }
  }

  return {
    config,
    contentMap,
    authorMap,
    availableContentTags: Array.from(contentTagMap.values()),
    availableAuthorTags: Array.from(authorTagMap.values()),
  };
}

export async function addSiteContentTag(params: {
  contentId: string;
  tagName: string;
}): Promise<{ tags: string[] }> {
  const cleanName = normalizeTagName(params.tagName);
  if (!cleanName) return { tags: [] };

  await upsertTagDefinition({ scope: 'global', name: cleanName });

  const [rows, rec] = await Promise.all([
    db.articles.where('contentId').equals(params.contentId).toArray(),
    db.readingRecords.get(`zhihu:${params.contentId}`),
  ]);

  const merged = Array.from(
    new Set([
      ...(rec?.tags ?? []),
      ...rows.flatMap((r) => r.tags ?? []),
      cleanName,
    ])
  );

  if (rows.length > 0) {
    await updateContentSharedFields(params.contentId, { tags: merged });
  }
  if (rec) {
    await db.readingRecords.update(rec.id, { tags: merged, updatedAt: Date.now() });
  }
  return { tags: merged };
}

export async function addSiteAuthorTag(params: {
  authorToken: string;
  authorName?: string;
  tagName: string;
}): Promise<{ tags: string[] }> {
  const cleanToken = params.authorToken.trim();
  const cleanName = normalizeTagName(params.tagName);
  if (!cleanToken || !cleanName) return { tags: [] };

  await upsertTagDefinition({ scope: 'follows', name: cleanName });
  const existing = await db.followees.get(cleanToken);
  const now = Date.now();
  if (existing) {
    const merged = Array.from(new Set([...(existing.tags ?? []), cleanName]));
    await db.followees.update(cleanToken, { tags: merged, updatedAt: now });
    return { tags: merged };
  }

  const tags = [cleanName];
  await db.followees.put({
    id: cleanToken,
    urlToken: cleanToken,
    name: params.authorName?.trim() || cleanToken,
    url: `https://www.zhihu.com/people/${cleanToken}`,
    groupIds: ['default'],
    tags,
    activityStatus: 'unchecked',
    updatedAt: now,
  });
  return { tags };
}

export async function reportSiteReadProgress(params: {
  contentId: string;
  progress: number;
  completed?: boolean;
}): Promise<{ readProgress: number; readCompleted: boolean }> {
  const clamped = Math.max(0, Math.min(100, Math.round(params.progress)));
  const rows = await db.articles.where('contentId').equals(params.contentId).toArray();
  const prevMax = rows.reduce((m, r) => Math.max(m, r.readProgress ?? 0), 0);
  const prevDone = rows.some((r) => Boolean(r.readCompleted));

  const nextProgress = Math.max(prevMax, clamped);
  const nextCompleted = Boolean(prevDone || params.completed || nextProgress >= 85);

  if (rows.length > 0) {
    await updateContentSharedFields(params.contentId, {
      readProgress: nextProgress,
      readCompleted: nextCompleted,
    });
  }
  return { readProgress: nextProgress, readCompleted: nextCompleted };
}
