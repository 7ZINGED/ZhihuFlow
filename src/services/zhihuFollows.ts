import { db, type FolloweeActivityStatus, type ZhihuFollowee } from '../db';
import { fetchCurrentUserToken, getZhihuHeaders } from './zhihuApi';

export interface CreatorPostItem {
  id: string;
  type: 'answer' | 'article';
  title: string;
  url: string;
  excerpt: string;
  createdAt: number;
  voteupCount?: number;
  authorToken: string;
  authorName?: string;
}

export const ACTIVITY_STATUS_META: Record<
  FolloweeActivityStatus,
  { label: string; colorClass: string }
> = {
  active: {
    label: '近期活跃',
    colorClass: 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300',
  },
  slow: {
    label: '更新较慢',
    colorClass: 'bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300',
  },
  dormant: {
    label: '长期停更',
    colorClass: 'bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300',
  },
  no_posts: {
    label: '暂无作品',
    colorClass: 'bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-300',
  },
  deactivated: {
    label: '已注销/封禁',
    colorClass: 'bg-red-100 dark:bg-red-950/70 text-red-700 dark:text-red-300',
  },
  unchecked: {
    label: '未检测',
    colorClass: 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400',
  },
};

export function classifyCreatorActivity(params: {
  lastPostAt?: number;
  answerCount?: number;
  articlesCount?: number;
  name?: string;
  headline?: string;
  isDeactivated?: boolean;
  slowDays?: number;
  dormantDays?: number;
  now?: number;
}): FolloweeActivityStatus {
  const {
    lastPostAt,
    answerCount = 0,
    articlesCount = 0,
    name = '',
    headline = '',
    isDeactivated = false,
    slowDays = 30,
    dormantDays = 180,
    now = Date.now(),
  } = params;

  if (
    isDeactivated ||
    /^(账号已注销|已注销用户|知乎用户[0-9a-zA-Z]*)$/.test(name.trim()) ||
    headline.includes('账号已停用') ||
    headline.includes('账号已注销')
  ) {
    return 'deactivated';
  }

  if (!lastPostAt) {
    return answerCount === 0 && articlesCount === 0 ? 'no_posts' : 'unchecked';
  }

  const diffDays = (now - lastPostAt) / 86_400_000;
  if (diffDays <= slowDays) return 'active';
  if (diffDays <= dormantDays) return 'slow';
  return 'dormant';
}

export function mergeSyncedFollowees(
  remoteList: readonly ZhihuFollowee[],
  localList: readonly ZhihuFollowee[]
): ZhihuFollowee[] {
  const localMap = new Map(localList.map((f) => [f.id, f]));
  const remoteIds = new Set(remoteList.map((f) => f.id));
  const now = Date.now();

  const merged: ZhihuFollowee[] = remoteList.map((remote) => {
    const existing = localMap.get(remote.id);
    if (!existing) return remote;
    return {
      ...remote,
      groupIds: existing.groupIds?.length ? existing.groupIds : remote.groupIds,
      tags: existing.tags ?? [],
      lastPostAt: existing.lastPostAt,
      lastPostTitle: existing.lastPostTitle,
      lastPostUrl: existing.lastPostUrl,
      activityStatus:
        remote.activityStatus === 'deactivated'
          ? 'deactivated'
          : existing.activityStatus !== 'unchecked'
          ? existing.activityStatus
          : remote.activityStatus,
      postsCleared: existing.postsCleared,
      unfollowed: false,
      unfollowedAt: undefined,
      updatedAt: now,
    };
  });

  // 远端已取关的用户仍以 unfollowed 状态留在本地以保留历史标签与回关记录
  for (const prev of localList) {
    if (!remoteIds.has(prev.id)) {
      merged.push({
        ...prev,
        unfollowed: true,
        unfollowedAt: prev.unfollowedAt ?? now,
      });
    }
  }

  return merged;
}

export async function fetchUserFollowees(
  onProgress?: (count: number) => void
): Promise<ZhihuFollowee[]> {
  const headers = await getZhihuHeaders();
  const token = await fetchCurrentUserToken();

  const followees: ZhihuFollowee[] = [];
  let nextUrl: string | null =
    `https://www.zhihu.com/api/v4/members/${encodeURIComponent(token)}/followees?include=${encodeURIComponent(
      'data[*].answer_count,articles_count,follower_count,headline,is_following'
    )}&offset=0&limit=20`;

  let pageGuard = 0;
  while (nextUrl && pageGuard < 150) {
    pageGuard += 1;
    const res = await fetch(nextUrl, { headers });
    if (!res.ok) {
      throw new Error(`拉取知乎关注列表失败 [${res.status}]`);
    }
    const json: any = await res.json();
    const list = Array.isArray(json?.data) ? json.data : [];

    for (const item of list) {
      const urlToken = String(item.url_token || item.id || '').trim();
      if (!urlToken) continue;
      const name = String(item.name || urlToken);
      const headline = typeof item.headline === 'string' ? item.headline : '';
      const answerCount = Number(item.answer_count ?? 0);
      const articlesCount = Number(item.articles_count ?? 0);
      const followerCount = Number(item.follower_count ?? 0);
      const isSpecial = Boolean(item.is_special_follow);

      const activityStatus = classifyCreatorActivity({
        answerCount,
        articlesCount,
        name,
        headline,
      });

      followees.push({
        id: urlToken,
        urlToken,
        name,
        headline,
        avatarUrl: typeof item.avatar_url === 'string' ? item.avatar_url : '',
        followerCount,
        answerCount,
        articlesCount,
        url: `https://www.zhihu.com/people/${urlToken}`,
        groupIds: isSpecial ? ['special'] : ['default'],
        tags: [],
        activityStatus,
        unfollowed: false,
        updatedAt: Date.now(),
      });
    }

    onProgress?.(followees.length);
    nextUrl = json?.paging?.is_end ? null : json?.paging?.next || null;
  }

  return followees;
}

export async function fetchCreatorRecentPosts(
  urlToken: string,
  options: { slowDays?: number; dormantDays?: number; limit?: number } = {}
): Promise<{
  posts: CreatorPostItem[];
  lastPostAt?: number;
  lastPostTitle?: string;
  lastPostUrl?: string;
  activityStatus: FolloweeActivityStatus;
}> {
  const headers = await getZhihuHeaders();
  const limit = options.limit ?? 8;
  const posts: CreatorPostItem[] = [];
  let isDeactivated = false;

  const [ansRes, artRes] = await Promise.all([
    fetch(
      `https://www.zhihu.com/api/v4/members/${encodeURIComponent(urlToken)}/answers?offset=0&limit=${limit}&sort_by=created`,
      { headers }
    ).catch(() => null),
    fetch(
      `https://www.zhihu.com/api/v4/members/${encodeURIComponent(urlToken)}/articles?offset=0&limit=${limit}&sort_by=created`,
      { headers }
    ).catch(() => null),
  ]);

  if (ansRes?.status === 404 || ansRes?.status === 410) {
    isDeactivated = true;
  }

  if (ansRes?.ok) {
    const json: any = await ansRes.json();
    for (const item of Array.isArray(json?.data) ? json.data : []) {
      const createdAt = (item.updated_time || item.created_time || 0) * 1000;
      const qId = item.question?.id;
      const url = qId
        ? `https://www.zhihu.com/question/${qId}/answer/${item.id}`
        : `https://www.zhihu.com/answer/${item.id}`;
      posts.push({
        id: `answer_${item.id}`,
        type: 'answer',
        title: item.question?.title || '知乎回答',
        url,
        excerpt: String(item.excerpt || '').replace(/<[^>]+>/g, '').trim(),
        createdAt,
        voteupCount: Number(item.voteup_count ?? 0),
        authorToken: urlToken,
        authorName: item.author?.name,
      });
    }
  }

  if (artRes?.ok) {
    const json: any = await artRes.json();
    for (const item of Array.isArray(json?.data) ? json.data : []) {
      const createdAt = (item.updated || item.created || 0) * 1000;
      posts.push({
        id: `article_${item.id}`,
        type: 'article',
        title: item.title || '知乎专栏文章',
        url: item.url || `https://zhuanlan.zhihu.com/p/${item.id}`,
        excerpt: String(item.excerpt || '').replace(/<[^>]+>/g, '').trim(),
        createdAt,
        voteupCount: Number(item.voteup_count ?? 0),
        authorToken: urlToken,
        authorName: item.author?.name,
      });
    }
  }

  posts.sort((a, b) => b.createdAt - a.createdAt);
  const latest = posts[0];
  const activityStatus = classifyCreatorActivity({
    lastPostAt: latest?.createdAt,
    isDeactivated,
    slowDays: options.slowDays,
    dormantDays: options.dormantDays,
  });

  return {
    posts: posts.slice(0, limit),
    lastPostAt: latest?.createdAt,
    lastPostTitle: latest?.title,
    lastPostUrl: latest?.url,
    activityStatus,
  };
}

export async function unfollowCreator(urlToken: string): Promise<void> {
  const headers = await getZhihuHeaders();
  const res = await fetch(
    `https://www.zhihu.com/api/v4/members/${encodeURIComponent(urlToken)}/followers`,
    { method: 'DELETE', headers }
  );
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`取消关注失败 [${res.status}]: ${text}`);
  }
  await db.followees.update(urlToken, {
    unfollowed: true,
    unfollowedAt: Date.now(),
    updatedAt: Date.now(),
  });
}

export async function followCreator(urlToken: string): Promise<void> {
  const headers = await getZhihuHeaders();
  const res = await fetch(
    `https://www.zhihu.com/api/v4/members/${encodeURIComponent(urlToken)}/followers`,
    { method: 'POST', headers }
  );
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`关注创作者失败 [${res.status}]: ${text}`);
  }
  await db.followees.update(urlToken, {
    unfollowed: false,
    unfollowedAt: undefined,
    updatedAt: Date.now(),
  });
}
