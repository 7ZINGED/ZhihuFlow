import { type ZhihuArticleItem, type ZhihuFollowee } from '../db';

export function escapeCsvCell(value: unknown): string {
  const str = value == null ? '' : String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function formatRowsToCsv(headers: string[], rows: unknown[][]): string {
  const lines = [
    headers.map(escapeCsvCell).join(','),
    ...rows.map((row) => row.map(escapeCsvCell).join(',')),
  ];
  return `\ufeff${lines.join('\r\n')}`;
}

const RATING_LABEL: Record<string, string> = {
  keep: '值得留',
  review: '待定复查',
  discard: '可清理',
};

const ACTIVITY_LABEL: Record<string, string> = {
  active: '近期活跃',
  slow: '更新较慢',
  dormant: '长期停更',
  no_posts: '暂无作品',
  deactivated: '已注销/封禁',
  unchecked: '未检测',
};

export function formatArticlesToCsv(articles: readonly ZhihuArticleItem[]): string {
  const headers = [
    '标题',
    '作者',
    '收藏夹',
    'AI 评级',
    '标签',
    'AI 摘要',
    '个人备注',
    '阅读进度',
    '人工锁定',
    '赞同数',
    '评论数',
    '字数',
    '原文链接',
  ];

  const rows = articles.map((a) => [
    a.title,
    a.authorName || '',
    a.collectionTitle || '',
    a.aiTriageRating ? RATING_LABEL[a.aiTriageRating] || a.aiTriageRating : '未分拣',
    (a.tags || []).join(' | '),
    a.aiSummary || '',
    a.userNote || '',
    a.readCompleted ? '100% (已读)' : typeof a.readProgress === 'number' ? `${a.readProgress}%` : '',
    a.userKept ? '已锁定' : '',
    a.voteupCount ?? 0,
    a.commentCount ?? 0,
    a.totalWordCount ?? a.fullContent?.length ?? 0,
    a.url,
  ]);

  return formatRowsToCsv(headers, rows);
}

export function formatFolloweesToCsv(
  followees: readonly ZhihuFollowee[],
  groupNames?: Map<string, string>
): string {
  const headers = [
    '昵称',
    '活跃状态',
    '粉丝数',
    '回答数',
    '文章数',
    '分组',
    '作者标签',
    '最近更新',
    '最近代表作',
    '个人简介',
    '主页链接',
  ];

  const rows = followees.map((f) => [
    f.name,
    ACTIVITY_LABEL[f.activityStatus] || f.activityStatus,
    f.followerCount ?? '',
    f.answerCount ?? '',
    f.articlesCount ?? '',
    (f.groupIds || [])
      .map((gid) => (gid === 'special' ? '特别关注' : gid === 'default' ? '默认分组' : groupNames?.get(gid) || gid))
      .join(' | '),
    (f.tags || []).join(' | '),
    f.lastPostAt ? new Date(f.lastPostAt).toISOString().slice(0, 10) : '',
    f.lastPostTitle || '',
    f.headline || '',
    f.url,
  ]);

  return formatRowsToCsv(headers, rows);
}

export function downloadCsvFile(filename: string, csv: string): void {
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename.endsWith('.csv') ? filename : `${filename}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}
