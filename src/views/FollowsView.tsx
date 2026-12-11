import React, { useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  Users,
  RefreshCw,
  Star,
  Plus,
  Search,
  Sparkles,
  Settings2,
  Download,
  Undo2,
  ExternalLink,
  Tag,
  UserMinus,
  UserPlus,
  Activity,
  X,
  FolderPlus,
  Trash2,
  MessageSquare,
  Pause,
} from 'lucide-react';
import { db, type FolloweeActivityStatus, type TagDefinition, type ZhihuFollowee } from '../db';
import {
  ACTIVITY_STATUS_META,
  fetchCreatorRecentPosts,
  fetchUserFollowees,
  followCreator,
  mergeSyncedFollowees,
  unfollowCreator,
  type CreatorPostItem,
} from '../services/zhihuFollows';
import { formatFolloweesToCsv, downloadCsvFile } from '../services/csvExport';
import { normalizeTagName } from '../services/tagSystem';
import { peekUndoEntry, popUndoEntry, pushUndoEntry } from '../services/undoJournal';
import { TagManageModal } from '../components/TagManageModal';
import { TagPickerPopover } from '../components/TagPickerPopover';
import { AITagPreviewModal, type AppliedTagChange } from '../components/AITagPreviewModal';

interface FollowsViewProps {
  onShowToast: (text: string) => void;
}

type GroupFilter = 'all' | 'special' | 'default' | '__unfollowed__' | string;

function formatRelativeDay(ts?: number): string {
  if (!ts) return '未知';
  const days = Math.max(0, Math.floor((Date.now() - ts) / 86_400_000));
  if (days === 0) return '今天';
  if (days === 1) return '昨天';
  if (days < 30) return `${days} 天前`;
  if (days < 365) return `${Math.floor(days / 30)} 个月前`;
  return `${Math.floor(days / 365)} 年前`;
}

export const FollowsView: React.FC<FollowsViewProps> = ({ onShowToast }) => {
  const followees = useLiveQuery(() => db.followees.toArray(), []) || [];
  const customGroups = useLiveQuery(() => db.followGroups.toArray(), []) || [];
  const allFollowTags = useLiveQuery(() => db.tags.where('scope').equals('follows').toArray(), []) || [];

  const [subTab, setSubTab] = useState<'creators' | 'feed'>('creators');
  const [groupFilter, setGroupFilter] = useState<GroupFilter>('all');
  const [activityFilter, setActivityFilter] = useState<'all' | FolloweeActivityStatus>('all');
  const [selectedTag, setSelectedTag] = useState<string>('');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState<'default' | 'followers' | 'recent'>('default');

  const [slowDays, setSlowDays] = useState(30);
  const [dormantDays, setDormantDays] = useState(180);

  const [syncing, setSyncing] = useState(false);
  const [checkingProgress, setCheckingProgress] = useState<{ done: number; total: number } | null>(null);
  const stopCheckRef = useRef(false);

  const [selectedTokens, setSelectedTokens] = useState<Set<string>>(new Set());
  const [activeToken, setActiveToken] = useState<string | null>(null);
  const [postsByToken, setPostsByToken] = useState<Record<string, CreatorPostItem[]>>({});
  const [loadingPostsToken, setLoadingPostsToken] = useState<string | null>(null);

  const [newGroupName, setNewGroupName] = useState('');
  const [isCreatingGroup, setIsCreatingGroup] = useState(false);
  const [isTagManageOpen, setIsTagManageOpen] = useState(false);
  const [isAiTagOpen, setIsAiTagOpen] = useState(false);
  const [tagPickerToken, setTagPickerToken] = useState<string | null>(null);

  const groupNameMap = useMemo(() => {
    const map = new Map<string, string>();
    map.set('special', '特别关注');
    map.set('default', '默认分组');
    for (const g of customGroups) map.set(g.id, g.name);
    return map;
  }, [customGroups]);

  const tagColorMap = useMemo(
    () => new Map(allFollowTags.map((t) => [t.name, t.color])),
    [allFollowTags]
  );

  const activeFollowees = useMemo(() => followees.filter((f) => !f.unfollowed), [followees]);
  const unfollowedList = useMemo(() => followees.filter((f) => f.unfollowed), [followees]);

  const tagFrequency = useMemo(() => {
    const freq: Record<string, number> = {};
    for (const f of activeFollowees) {
      for (const t of f.tags ?? []) freq[t] = (freq[t] || 0) + 1;
    }
    return freq;
  }, [activeFollowees]);

  const availableTagNames = useMemo(
    () => Object.keys(tagFrequency).sort((a, b) => (tagFrequency[b] ?? 0) - (tagFrequency[a] ?? 0)),
    [tagFrequency]
  );

  const filteredFollowees = useMemo(() => {
    const pool = groupFilter === '__unfollowed__' ? unfollowedList : activeFollowees;
    const list = pool.filter((f) => {
      if (groupFilter !== 'all' && groupFilter !== '__unfollowed__') {
        if (!f.groupIds.includes(groupFilter)) return false;
      }
      if (activityFilter !== 'all' && f.activityStatus !== activityFilter) return false;
      if (selectedTag && !f.tags.includes(selectedTag)) return false;
      if (searchQuery) {
        const q = searchQuery.toLowerCase();
        const match =
          f.name.toLowerCase().includes(q) ||
          (f.headline || '').toLowerCase().includes(q) ||
          (f.lastPostTitle || '').toLowerCase().includes(q) ||
          f.tags.some((t) => t.toLowerCase().includes(q));
        if (!match) return false;
      }
      return true;
    });

    if (sortBy === 'followers') {
      return [...list].sort((a, b) => (b.followerCount ?? 0) - (a.followerCount ?? 0));
    }
    if (sortBy === 'recent') {
      return [...list].sort((a, b) => (b.lastPostAt ?? 0) - (a.lastPostAt ?? 0));
    }
    return list;
  }, [
    followees,
    activeFollowees,
    unfollowedList,
    groupFilter,
    activityFilter,
    selectedTag,
    searchQuery,
    sortBy,
  ]);

  const recentFeedItems = useMemo(() => {
    const allowedTokens = new Set(filteredFollowees.map((f) => f.urlToken));
    const allPosts: CreatorPostItem[] = [];
    for (const [token, posts] of Object.entries(postsByToken)) {
      if (!allowedTokens.has(token)) continue;
      for (const p of posts) allPosts.push(p);
    }
    return allPosts.sort((a, b) => b.createdAt - a.createdAt);
  }, [postsByToken, filteredFollowees]);

  const handleSyncFollowees = async () => {
    setSyncing(true);
    try {
      const remote = await fetchUserFollowees((count) => {
        onShowToast(`正在同步关注列表 (${count} 位)...`);
      });
      const existing = await db.followees.toArray();
      const merged = mergeSyncedFollowees(remote, existing);
      await db.followees.bulkPut(merged);
      onShowToast(`✅ 已同步 ${remote.length} 位当前关注创作者（本地标签与分组完整保留）`);
    } catch (e: any) {
      alert(`同步关注列表失败: ${e?.message || '请确认已登录知乎'}`);
    } finally {
      setSyncing(false);
    }
  };

  const handleCheckActivity = async () => {
    const targets =
      selectedTokens.size > 0
        ? filteredFollowees.filter((f) => selectedTokens.has(f.urlToken))
        : filteredFollowees.filter((f) => !f.unfollowed);

    if (targets.length === 0) {
      onShowToast('当前没有需要检测活跃状态的创作者');
      return;
    }

    stopCheckRef.current = false;
    setCheckingProgress({ done: 0, total: targets.length });
    const nextPosts: Record<string, CreatorPostItem[]> = {};

    for (let i = 0; i < targets.length; i++) {
      if (stopCheckRef.current) break;
      const creator = targets[i];
      if (!creator) continue;
      try {
        const res = await fetchCreatorRecentPosts(creator.urlToken, { slowDays, dormantDays, limit: 6 });
        const finalStatus =
          res.posts.length === 0 && (creator.answerCount ?? 0) === 0 && (creator.articlesCount ?? 0) === 0
            ? 'no_posts'
            : res.activityStatus;
        await db.followees.update(creator.id, {
          lastPostAt: res.lastPostAt,
          lastPostTitle: res.lastPostTitle,
          lastPostUrl: res.lastPostUrl,
          activityStatus: finalStatus,
          updatedAt: Date.now(),
        });
        if (res.posts.length > 0) {
          nextPosts[creator.urlToken] = res.posts;
        }
      } catch (err) {
        console.warn(`检测 ${creator.name} 动态失败:`, err);
      }
      setCheckingProgress({ done: i + 1, total: targets.length });
      if (i < targets.length - 1 && !stopCheckRef.current) {
        await new Promise((r) => setTimeout(r, 350));
      }
    }

    setPostsByToken((prev) => ({ ...prev, ...nextPosts }));
    setCheckingProgress(null);
    onShowToast(
      stopCheckRef.current ? '⏸️ 已暂停停更检测，已检测结果已保存' : `✅ 已完成 ${targets.length} 位创作者活跃度检测`
    );
  };

  const handleOpenCreatorPreview = async (creator: ZhihuFollowee) => {
    setActiveToken(creator.urlToken);
    if (postsByToken[creator.urlToken]) return;
    setLoadingPostsToken(creator.urlToken);
    try {
      const res = await fetchCreatorRecentPosts(creator.urlToken, { slowDays, dormantDays, limit: 10 });
      setPostsByToken((prev) => ({ ...prev, [creator.urlToken]: res.posts }));
      await db.followees.update(creator.id, {
        lastPostAt: res.lastPostAt ?? creator.lastPostAt,
        lastPostTitle: res.lastPostTitle ?? creator.lastPostTitle,
        lastPostUrl: res.lastPostUrl ?? creator.lastPostUrl,
        activityStatus: res.activityStatus,
        updatedAt: Date.now(),
      });
    } catch {
      // 忽略拉取异常
    } finally {
      setLoadingPostsToken(null);
    }
  };

  const handleToggleSpecialFollow = async (creator: ZhihuFollowee) => {
    const isSpecial = creator.groupIds.includes('special');
    const prevGroups = [...creator.groupIds];
    const nextGroups = isSpecial
      ? creator.groupIds.filter((g) => g !== 'special')
      : Array.from(new Set([...creator.groupIds, 'special']));
    await db.followees.update(creator.id, { groupIds: nextGroups, updatedAt: Date.now() });
    pushUndoEntry({
      scope: 'follows',
      kind: 'follow_groups',
      summary: `${isSpecial ? '取消' : '设为'}特别关注「${creator.name}」`,
      payload: { items: [{ id: creator.id, groupIds: prevGroups }] },
    });
  };

  const handleUnfollow = async (creator: ZhihuFollowee) => {
    try {
      await unfollowCreator(creator.urlToken);
      pushUndoEntry({
        scope: 'follows',
        kind: 'follow_unfollow',
        summary: `取消关注「${creator.name}」`,
        payload: { tokens: [creator.urlToken] },
      });
      onShowToast(`已取消关注「${creator.name}」（按 U 或点击撤销可重新关注）`);
    } catch (e: any) {
      alert(e?.message || '取消关注失败');
    }
  };

  const handleRefollow = async (creator: ZhihuFollowee) => {
    try {
      await followCreator(creator.urlToken);
      pushUndoEntry({
        scope: 'follows',
        kind: 'follow_refollow',
        summary: `重新关注「${creator.name}」`,
        payload: { tokens: [creator.urlToken] },
      });
      onShowToast(`✅ 已重新关注「${creator.name}」`);
    } catch (e: any) {
      alert(e?.message || '关注失败');
    }
  };

  const handleBatchUnfollow = async () => {
    const targets = filteredFollowees.filter((f) => selectedTokens.has(f.urlToken) && !f.unfollowed);
    if (targets.length === 0) return;
    if (!confirm(`确定在知乎取消关注选中的 ${targets.length} 位创作者吗？`)) return;
    const succeeded: string[] = [];
    for (const f of targets) {
      try {
        await unfollowCreator(f.urlToken);
        succeeded.push(f.urlToken);
      } catch (e) {
        console.error(e);
      }
    }
    if (succeeded.length > 0) {
      pushUndoEntry({
        scope: 'follows',
        kind: 'follow_unfollow',
        summary: `批量取关 ${succeeded.length} 位创作者`,
        payload: { tokens: succeeded },
      });
    }
    setSelectedTokens(new Set());
    onShowToast(`已取消关注 ${succeeded.length} 位创作者（支持撤销回关）`);
  };

  const handleBatchAssignGroup = async (groupId: string) => {
    const targets = filteredFollowees.filter((f) => selectedTokens.has(f.urlToken));
    if (targets.length === 0 || !groupId) return;
    const prevSnapshot: Array<{ id: string; groupIds: string[] }> = [];
    for (const f of targets) {
      prevSnapshot.push({ id: f.id, groupIds: [...f.groupIds] });
      const next = Array.from(new Set([...f.groupIds, groupId]));
      await db.followees.update(f.id, { groupIds: next, updatedAt: Date.now() });
    }
    pushUndoEntry({
      scope: 'follows',
      kind: 'follow_groups',
      summary: `批量将 ${targets.length} 人加入分组「${groupNameMap.get(groupId) || groupId}」`,
      payload: { items: prevSnapshot },
    });
    setSelectedTokens(new Set());
    onShowToast(`✅ 已将 ${targets.length} 位创作者加入分组`);
  };

  const handleUndoFollows = async () => {
    const entry = popUndoEntry('follows');
    if (!entry) return;
    const payload = entry.payload as Record<string, unknown>;
    if (entry.kind === 'follow_unfollow' && Array.isArray(payload.tokens)) {
      for (const tok of payload.tokens as string[]) {
        await followCreator(tok).catch(() => {});
      }
      onShowToast(`✅ 已撤销并重新关注`);
    } else if (entry.kind === 'follow_refollow' && Array.isArray(payload.tokens)) {
      for (const tok of payload.tokens as string[]) {
        await unfollowCreator(tok).catch(() => {});
      }
      onShowToast(`✅ 已撤销关注操作`);
    } else if (entry.kind === 'follow_groups' && Array.isArray(payload.items)) {
      for (const item of payload.items as Array<{ id: string; groupIds: string[] }>) {
        await db.followees.update(item.id, { groupIds: item.groupIds });
      }
      onShowToast(`✅ 已撤销分组修改`);
    } else if (entry.kind === 'follow_tags' && Array.isArray(payload.items)) {
      for (const item of payload.items as Array<{ id: string; tags: string[] }>) {
        await db.followees.update(item.id, { tags: item.tags });
      }
      onShowToast(`✅ 已撤销作者标签修改`);
    }
  };

  const handleCreateGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newGroupName.trim();
    if (!clean) return;
    await db.followGroups.put({ id: `grp_${Date.now()}`, name: clean });
    setNewGroupName('');
    setIsCreatingGroup(false);
  };

  const handleApplyAiTags = async (changes: AppliedTagChange[]) => {
    const prevSnapshot: Array<{ id: string; tags: string[] }> = [];
    for (const ch of changes) {
      prevSnapshot.push({ id: ch.id, tags: [...ch.previousTags] });
      await db.followees.update(ch.id, { tags: ch.nextTags, updatedAt: Date.now() });
    }
    if (prevSnapshot.length > 0) {
      pushUndoEntry({
        scope: 'follows',
        kind: 'follow_tags',
        summary: `AI 调整 ${prevSnapshot.length} 位创作者标签`,
        payload: { items: prevSnapshot },
      });
    }
    onShowToast(`✨ 已应用 ${changes.length} 位创作者标签`);
  };

  const handleAskPostSidepanel = async (post: CreatorPostItem) => {
    await chrome.storage?.local?.set({
      zh_sidepanel_pending_request: {
        kind: 'zhihu',
        url: post.url,
        title: post.title,
        author: post.authorName,
        contentId: post.id.replace(/^(answer|article)_/, ''),
        contentType: post.type,
        bodyText: post.excerpt || post.title,
        hotComments: [],
        autoSummarize: false,
        createdAt: Date.now(),
      },
    });
    chrome.runtime?.sendMessage?.({ action: 'OPEN_SIDEPANEL' });
  };

  const activeCreator = useMemo(
    () => (activeToken ? followees.find((f) => f.urlToken === activeToken) ?? null : null),
    [activeToken, followees]
  );

  const tagPickerCreator = useMemo(
    () => (tagPickerToken ? followees.find((f) => f.urlToken === tagPickerToken) ?? null : null),
    [tagPickerToken, followees]
  );

  const aiCandidates = useMemo(() => {
    const source =
      selectedTokens.size > 0
        ? filteredFollowees.filter((f) => selectedTokens.has(f.urlToken))
        : filteredFollowees;
    return source.slice(0, 30).map((f) => ({
      id: f.id,
      title: f.name,
      brief: [
        f.headline || '',
        f.lastPostTitle ? `最近作品：${f.lastPostTitle}` : '',
        `粉丝${f.followerCount ?? 0} 回答${f.answerCount ?? 0} 文章${f.articlesCount ?? 0}`,
      ]
        .filter(Boolean)
        .join(' | '),
      existingTags: f.tags ?? [],
    }));
  }, [filteredFollowees, selectedTokens]);

  const canUndoFollows = Boolean(peekUndoEntry('follows'));

  return (
    <div className="flex-1 flex h-full overflow-hidden">
      {/* 关注左侧分组栏 */}
      <div className="w-56 shrink-0 border-r border-slate-200/80 dark:border-slate-800 bg-white/60 dark:bg-slate-900/50 p-3 flex flex-col justify-between text-xs">
        <div className="space-y-3 overflow-y-auto">
          <div className="flex items-center justify-between px-1.5 font-semibold text-slate-400 uppercase tracking-wider">
            <span>创作者分组</span>
            <button
              onClick={() => setIsCreatingGroup((v) => !v)}
              className="p-0.5 rounded hover:text-blue-600"
              title="新建本地分组"
            >
              <FolderPlus className="w-3.5 h-3.5" />
            </button>
          </div>

          {isCreatingGroup && (
            <form onSubmit={handleCreateGroup} className="flex items-center gap-1 px-1">
              <input
                autoFocus
                value={newGroupName}
                onChange={(e) => setNewGroupName(e.target.value)}
                placeholder="新分组名..."
                className="flex-1 min-w-0 px-2 py-1 rounded-lg border border-blue-400 bg-white dark:bg-slate-800 text-xs"
              />
              <button
                type="submit"
                className="px-2 py-1 rounded-lg bg-blue-600 text-white font-semibold"
              >
                建
              </button>
            </form>
          )}

          <div className="space-y-0.5">
            {(
              [
                ['all', `全部关注 (${activeFollowees.length})`],
                ['special', `★ 特别关注 (${activeFollowees.filter((f) => f.groupIds.includes('special')).length})`],
                ['default', `默认分组 (${activeFollowees.filter((f) => f.groupIds.includes('default')).length})`],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                onClick={() => setGroupFilter(key)}
                className={`w-full text-left px-3 py-2 rounded-xl font-medium transition ${
                  groupFilter === key
                    ? 'bg-blue-600 text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                {label}
              </button>
            ))}

            {customGroups.map((grp) => (
              <div
                key={grp.id}
                onClick={() => setGroupFilter(grp.id)}
                className={`group flex items-center justify-between px-3 py-2 rounded-xl font-medium cursor-pointer transition ${
                  groupFilter === grp.id
                    ? 'bg-blue-600 text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <span className="truncate">
                  {grp.name} ({activeFollowees.filter((f) => f.groupIds.includes(grp.id)).length})
                </span>
                <button
                  onClick={async (e) => {
                    e.stopPropagation();
                    if (!confirm(`删除本地分组「${grp.name}」？（不会取消关注创作者）`)) return;
                    await db.followGroups.delete(grp.id);
                    if (groupFilter === grp.id) setGroupFilter('all');
                  }}
                  className="opacity-0 group-hover:opacity-100 p-0.5 hover:text-rose-400"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              </div>
            ))}
          </div>

          <div className="pt-2 border-t border-slate-200/70 dark:border-slate-800">
            <button
              onClick={() => setGroupFilter('__unfollowed__')}
              className={`w-full text-left px-3 py-2 rounded-xl font-medium transition ${
                groupFilter === '__unfollowed__'
                  ? 'bg-rose-600 text-white'
                  : 'text-slate-500 dark:text-slate-400 hover:bg-rose-50 dark:hover:bg-rose-950/30'
              }`}
            >
              已取关记录 ({unfollowedList.length})
            </button>
          </div>
        </div>

        {/* 活跃阈值配置 */}
        <div className="pt-3 border-t border-slate-200/70 dark:border-slate-800 space-y-1.5 text-[11px] text-slate-500">
          <div className="font-semibold text-slate-600 dark:text-slate-300">停更分级阈值 (天)</div>
          <div className="grid grid-cols-2 gap-1.5">
            <label className="space-y-0.5">
              <span>活跃 ≤</span>
              <input
                type="number"
                min={7}
                max={180}
                value={slowDays}
                onChange={(e) => setSlowDays(Math.max(7, Number(e.target.value) || 30))}
                className="w-full px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
              />
            </label>
            <label className="space-y-0.5">
              <span>停更 &gt;</span>
              <input
                type="number"
                min={30}
                max={730}
                value={dormantDays}
                onChange={(e) => setDormantDays(Math.max(30, Number(e.target.value) || 180))}
                className="w-full px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
              />
            </label>
          </div>
        </div>
      </div>

      {/* 主区 */}
      <div className="flex-1 flex flex-col h-full overflow-hidden min-w-0">
        <div className="glass-panel shrink-0 border-b border-slate-200/80 dark:border-slate-800 px-6 py-3 space-y-2.5 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-900">
                <button
                  onClick={() => setSubTab('creators')}
                  className={`px-3 py-1 rounded-lg font-semibold transition ${
                    subTab === 'creators'
                      ? 'bg-white dark:bg-slate-800 text-blue-600 shadow-xs'
                      : 'text-slate-500'
                  }`}
                >
                  全部答主 ({filteredFollowees.length})
                </button>
                <button
                  onClick={() => setSubTab('feed')}
                  className={`px-3 py-1 rounded-lg font-semibold transition ${
                    subTab === 'feed'
                      ? 'bg-white dark:bg-slate-800 text-blue-600 shadow-xs'
                      : 'text-slate-500'
                  }`}
                >
                  近期动态 ({recentFeedItems.length})
                </button>
              </div>

              <div className="relative w-64">
                <Search className="w-3.5 h-3.5 absolute left-2.5 top-2 text-slate-400" />
                <input
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="搜昵称、简介、标签或作品..."
                  className="w-full pl-8 pr-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                onClick={() => void handleSyncFollowees()}
                disabled={syncing}
                className="flex items-center gap-1 px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-semibold shadow-xs disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
                <span>{syncing ? '同步中...' : '同步关注列表'}</span>
              </button>

              {checkingProgress ? (
                <button
                  onClick={() => {
                    stopCheckRef.current = true;
                  }}
                  className="flex items-center gap-1 px-3 py-1.5 rounded-xl bg-amber-500 text-white font-semibold"
                >
                  <Pause className="w-3.5 h-3.5" />
                  <span>
                    暂停检测 ({checkingProgress.done}/{checkingProgress.total})
                  </span>
                </button>
              ) : (
                <button
                  onClick={() => void handleCheckActivity()}
                  className="flex items-center gap-1 px-3 py-1.5 rounded-xl bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-900 hover:bg-amber-100 font-medium"
                >
                  <Activity className="w-3.5 h-3.5" />
                  <span>检测停更与最近发文</span>
                </button>
              )}

              <button
                onClick={() => setIsAiTagOpen(true)}
                className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-900 hover:bg-indigo-100 font-medium"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>AI 打标签</span>
              </button>

              <button
                onClick={() => setIsTagManageOpen(true)}
                className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300"
              >
                <Settings2 className="w-3.5 h-3.5" />
                <span>管理标签</span>
              </button>

              <button
                onClick={() =>
                  downloadCsvFile(
                    `zhihuflow-follows-${new Date().toISOString().slice(0, 10)}.csv`,
                    formatFolloweesToCsv(filteredFollowees, groupNameMap)
                  )
                }
                disabled={filteredFollowees.length === 0}
                className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 disabled:opacity-40"
              >
                <Download className="w-3.5 h-3.5 text-blue-500" />
                <span>导出 CSV</span>
              </button>

              {canUndoFollows && (
                <button
                  onClick={() => void handleUndoFollows()}
                  className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 font-medium"
                >
                  <Undo2 className="w-3.5 h-3.5" />
                  <span>撤销</span>
                </button>
              )}
            </div>
          </div>

          {/* 活跃状态与排序 */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1 flex-wrap bg-slate-100/80 dark:bg-slate-900/80 p-1 rounded-xl">
              <button
                onClick={() => setActivityFilter('all')}
                className={`px-2 py-0.5 rounded-lg font-medium ${
                  activityFilter === 'all' ? 'bg-white dark:bg-slate-800 shadow-xs text-slate-900 dark:text-slate-100' : 'text-slate-500'
                }`}
              >
                全状态
              </button>
              {(Object.keys(ACTIVITY_STATUS_META) as FolloweeActivityStatus[]).map((status) => (
                <button
                  key={status}
                  onClick={() => setActivityFilter(status)}
                  className={`px-2 py-0.5 rounded-lg font-medium transition ${
                    activityFilter === status
                      ? 'bg-blue-600 text-white shadow-xs'
                      : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                  }`}
                >
                  {ACTIVITY_STATUS_META[status].label}
                </button>
              ))}
            </div>

            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as 'default' | 'followers' | 'recent')}
              className="px-2.5 py-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-[11px]"
            >
              <option value="default">默认关注顺序</option>
              <option value="followers">按粉丝数降序</option>
              <option value="recent">按最近发文时间</option>
            </select>
          </div>

          {/* 作者标签过滤条 */}
          {availableTagNames.length > 0 && (
            <div className="flex items-center gap-1.5 overflow-x-auto pt-0.5">
              <span className="text-[11px] text-slate-400 shrink-0">作者标签：</span>
              <button
                onClick={() => setSelectedTag('')}
                className={`px-2 py-0.5 rounded-md text-[11px] font-medium shrink-0 ${
                  !selectedTag ? 'bg-blue-600 text-white' : 'bg-slate-100 dark:bg-slate-800 text-slate-600'
                }`}
              >
                全部
              </button>
              {availableTagNames.map((tag) => {
                const color = tagColorMap.get(tag);
                return (
                  <button
                    key={tag}
                    onClick={() => setSelectedTag(selectedTag === tag ? '' : tag)}
                    style={selectedTag !== tag && color ? { borderColor: `${color}55`, color } : undefined}
                    className={`px-2 py-0.5 rounded-md text-[11px] font-medium border shrink-0 ${
                      selectedTag === tag
                        ? 'bg-indigo-600 text-white border-indigo-600'
                        : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    #{tag} ({tagFrequency[tag]})
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* 批量关注工具栏 */}
        {selectedTokens.size > 0 && (
          <div className="px-6 py-2 bg-blue-50/70 dark:bg-blue-950/30 border-b border-blue-200/60 dark:border-blue-900 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-semibold text-blue-700 dark:text-blue-300">
              已选 {selectedTokens.size} 位创作者
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <select
                defaultValue=""
                onChange={(e) => {
                  if (e.target.value) {
                    void handleBatchAssignGroup(e.target.value);
                    e.target.value = '';
                  }
                }}
                className="px-2.5 py-1 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
              >
                <option value="" disabled>
                  加入分组...
                </option>
                <option value="special">★ 特别关注</option>
                {customGroups.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </select>

              {groupFilter !== '__unfollowed__' && (
                <button
                  onClick={() => void handleBatchUnfollow()}
                  className="flex items-center gap-1 px-2.5 py-1 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-medium"
                >
                  <UserMinus className="w-3.5 h-3.5" />
                  <span>批量取消关注</span>
                </button>
              )}

              <button
                onClick={() => setSelectedTokens(new Set())}
                className="px-2 py-1 rounded-lg text-slate-500 hover:bg-slate-200/60"
              >
                清除选择
              </button>
            </div>
          </div>
        )}

        {/* 主体卡片流 / 近期动态 */}
        <div className="flex-1 overflow-y-auto p-6">
          {subTab === 'feed' ? (
            recentFeedItems.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-slate-400 space-y-2 text-sm">
                <Activity className="w-10 h-10 opacity-40" />
                <p>请点击上方「检测停更与最近发文」或点击左侧答主卡片拉取最新创作动态</p>
              </div>
            ) : (
              <div className="max-w-4xl mx-auto space-y-3 text-xs">
                {recentFeedItems.map((post) => (
                  <div
                    key={post.id}
                    className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/70 dark:border-slate-800 flex items-start justify-between gap-3 hover:border-blue-400 transition"
                  >
                    <div className="space-y-1.5 min-w-0 flex-1">
                      <div className="flex items-center gap-2 text-[11px] text-slate-500">
                        <span className="px-1.5 py-0.5 rounded bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-300 font-semibold">
                          {post.type === 'article' ? '专栏' : '回答'}
                        </span>
                        <span className="font-medium text-slate-700 dark:text-slate-200">
                          {post.authorName || post.authorToken}
                        </span>
                        <span>· {formatRelativeDay(post.createdAt)}</span>
                        <span>· 赞同 {post.voteupCount ?? 0}</span>
                      </div>
                      <a
                        href={post.url}
                        target="_blank"
                        rel="noreferrer"
                        className="text-sm font-semibold text-slate-900 dark:text-slate-100 hover:text-blue-600 block"
                      >
                        {post.title}
                      </a>
                      {post.excerpt && (
                        <p className="text-slate-600 dark:text-slate-400 line-clamp-2">{post.excerpt}</p>
                      )}
                    </div>
                    <button
                      onClick={() => void handleAskPostSidepanel(post)}
                      className="shrink-0 flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-blue-50 dark:bg-blue-950/50 text-blue-600 dark:text-blue-300 hover:bg-blue-100 font-medium"
                    >
                      <MessageSquare className="w-3.5 h-3.5" />
                      <span>侧栏问答</span>
                    </button>
                  </div>
                ))}
              </div>
            )
          ) : filteredFollowees.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-slate-400 space-y-2 text-sm">
              <Users className="w-10 h-10 opacity-40" />
              <p>暂无关注的创作者，请点击右上角「同步关注列表」从知乎拉取</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 text-xs">
              {filteredFollowees.map((creator) => {
                const statusMeta = ACTIVITY_STATUS_META[creator.activityStatus];
                const isSelected = selectedTokens.has(creator.urlToken);
                const isSpecial = creator.groupIds.includes('special');
                return (
                  <div
                    key={creator.id}
                    onClick={() => void handleOpenCreatorPreview(creator)}
                    className={`rounded-2xl p-4 bg-white dark:bg-slate-900 border transition cursor-pointer space-y-2.5 ${
                      activeToken === creator.urlToken
                        ? 'border-blue-500 ring-2 ring-blue-500/20'
                        : isSelected
                        ? 'border-indigo-400 bg-indigo-50/20 dark:bg-indigo-950/20'
                        : 'border-slate-200/80 dark:border-slate-800 hover:border-slate-300'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onClick={(e) => e.stopPropagation()}
                          onChange={(e) => {
                            const next = new Set(selectedTokens);
                            if (e.target.checked) next.add(creator.urlToken);
                            else next.delete(creator.urlToken);
                            setSelectedTokens(next);
                          }}
                          className="rounded text-blue-600 shrink-0"
                        />
                        {creator.avatarUrl ? (
                          <img
                            src={creator.avatarUrl}
                            alt={creator.name}
                            className="w-9 h-9 rounded-full object-cover shrink-0 bg-slate-100"
                          />
                        ) : (
                          <div className="w-9 h-9 rounded-full bg-blue-100 dark:bg-blue-950 text-blue-600 flex items-center justify-center font-bold shrink-0">
                            {creator.name.slice(0, 1)}
                          </div>
                        )}
                        <div className="min-w-0">
                          <a
                            href={creator.url}
                            target="_blank"
                            rel="noreferrer"
                            onClick={(e) => e.stopPropagation()}
                            className="font-bold text-sm text-slate-900 dark:text-slate-100 hover:text-blue-600 inline-flex items-center gap-1 max-w-full"
                          >
                            <span className="truncate">{creator.name}</span>
                            <ExternalLink className="w-3 h-3 opacity-40 shrink-0" />
                          </a>
                          {creator.headline && (
                            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                              {creator.headline}
                            </p>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            void handleToggleSpecialFollow(creator);
                          }}
                          className={`p-1 rounded-lg transition ${
                            isSpecial ? 'text-amber-500 bg-amber-50 dark:bg-amber-950/50' : 'text-slate-300 hover:text-amber-500'
                          }`}
                          title={isSpecial ? '取消特别关注' : '设为特别关注'}
                        >
                          <Star className={`w-3.5 h-3.5 ${isSpecial ? 'fill-current' : ''}`} />
                        </button>
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${statusMeta.colorClass}`}>
                          {statusMeta.label}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-3 text-[11px] text-slate-500">
                      <span>粉丝 {creator.followerCount ?? 0}</span>
                      <span>回答 {creator.answerCount ?? 0}</span>
                      <span>文章 {creator.articlesCount ?? 0}</span>
                      {creator.lastPostAt && (
                        <span className="ml-auto text-slate-400">
                          最近：{formatRelativeDay(creator.lastPostAt)}
                        </span>
                      )}
                    </div>

                    {creator.lastPostTitle && (
                      <div className="p-2 rounded-xl bg-slate-50 dark:bg-slate-800/70 text-[11px] text-slate-600 dark:text-slate-300 truncate">
                        近作：{creator.lastPostTitle}
                      </div>
                    )}

                    {/* 作者标签 */}
                    <div className="flex items-center gap-1.5 flex-wrap pt-0.5">
                      {creator.tags.map((tag) => {
                        const color = tagColorMap.get(tag);
                        return (
                          <span
                            key={tag}
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelectedTag(selectedTag === tag ? '' : tag);
                            }}
                            style={
                              color
                                ? { borderColor: `${color}55`, color, backgroundColor: `${color}12` }
                                : undefined
                            }
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border text-[11px] font-medium bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300"
                          >
                            <Tag className="w-2.5 h-2.5 opacity-60" />#{tag}
                          </span>
                        );
                      })}
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          setTagPickerToken(creator.urlToken);
                        }}
                        className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[11px] text-slate-400 hover:text-blue-600 hover:bg-slate-100 dark:hover:bg-slate-800"
                      >
                        <Plus className="w-3 h-3" /> 标签
                      </button>

                      <div className="ml-auto">
                        {creator.unfollowed ? (
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              void handleRefollow(creator);
                            }}
                            className="flex items-center gap-1 px-2 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 font-medium"
                          >
                            <UserPlus className="w-3 h-3" /> 重新关注
                          </button>
                        ) : (
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              void handleUnfollow(creator);
                            }}
                            className="flex items-center gap-1 px-2 py-1 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                          >
                            <UserMinus className="w-3 h-3" /> 取关
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* 右侧创作者最近创作流详情 */}
      {activeCreator && (
        <aside className="w-96 shrink-0 border-l border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col overflow-hidden text-xs">
          <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
            <div className="min-w-0">
              <h3 className="font-bold text-sm text-slate-900 dark:text-slate-100 truncate">
                {activeCreator.name}
              </h3>
              <p className="text-[11px] text-slate-400 truncate">{activeCreator.headline || '暂无简介'}</p>
            </div>
            <button
              onClick={() => setActiveToken(null)}
              className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-4 space-y-4">
            {/* 所在分组勾选 */}
            <div className="space-y-1.5">
              <div className="font-semibold text-slate-700 dark:text-slate-300">所属本地分组</div>
              <div className="flex flex-wrap gap-1.5">
                {[{ id: 'special', name: '★ 特别关注' }, { id: 'default', name: '默认分组' }, ...customGroups].map(
                  (grp) => {
                    const checked = activeCreator.groupIds.includes(grp.id);
                    return (
                      <button
                        key={grp.id}
                        onClick={async () => {
                          const next = checked
                            ? activeCreator.groupIds.filter((g) => g !== grp.id)
                            : [...activeCreator.groupIds, grp.id];
                          await db.followees.update(activeCreator.id, { groupIds: next, updatedAt: Date.now() });
                        }}
                        className={`px-2.5 py-1 rounded-xl border text-[11px] font-medium transition ${
                          checked
                            ? 'bg-blue-600 text-white border-blue-600'
                            : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        {grp.name}
                      </button>
                    );
                  }
                )}
              </div>
            </div>

            {/* 最近发文动态 */}
            <div className="space-y-2">
              <div className="font-semibold text-slate-700 dark:text-slate-300">最近创作动态</div>
              {loadingPostsToken === activeCreator.urlToken ? (
                <p className="text-slate-400">正在加载最近回答与文章...</p>
              ) : (postsByToken[activeCreator.urlToken]?.length ?? 0) === 0 ? (
                <p className="text-slate-400">暂无公开动态或已被隐藏</p>
              ) : (
                (postsByToken[activeCreator.urlToken] ?? []).map((post) => (
                  <div
                    key={post.id}
                    className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-800 space-y-1.5"
                  >
                    <div className="flex items-center justify-between text-[10px] text-slate-400">
                      <span>{post.type === 'article' ? '文章' : '回答'}</span>
                      <span>{formatRelativeDay(post.createdAt)} · 赞同 {post.voteupCount ?? 0}</span>
                    </div>
                    <a
                      href={post.url}
                      target="_blank"
                      rel="noreferrer"
                      className="font-semibold text-slate-800 dark:text-slate-100 hover:text-blue-600 block leading-snug"
                    >
                      {post.title}
                    </a>
                    {post.excerpt && (
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 line-clamp-2">{post.excerpt}</p>
                    )}
                    <button
                      onClick={() => void handleAskPostSidepanel(post)}
                      className="inline-flex items-center gap-1 text-[11px] text-blue-600 dark:text-blue-400 hover:underline"
                    >
                      <MessageSquare className="w-3 h-3" /> 用 AI 侧边栏读这篇
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        </aside>
      )}

      <TagManageModal
        isOpen={isTagManageOpen}
        scope="follows"
        title="创作者作者标签管理"
        unitLabel="位答主"
        tags={allFollowTags}
        usageCounts={tagFrequency}
        onChanged={() => {}}
        onClose={() => setIsTagManageOpen(false)}
      />

      <AITagPreviewModal
        isOpen={isAiTagOpen}
        scope="follows"
        unitLabel="UP 主"
        candidates={aiCandidates}
        availableTags={allFollowTags}
        onApply={handleApplyAiTags}
        onClose={() => setIsAiTagOpen(false)}
      />

      {tagPickerCreator && (
        <div
          onClick={() => setTagPickerToken(null)}
          className="fixed inset-0 z-50 bg-slate-950/30 flex items-center justify-center p-4"
        >
          <div onClick={(e) => e.stopPropagation()}>
            <TagPickerPopover
              isOpen={true}
              title={`为「${tagPickerCreator.name}」设置作者标签`}
              scope="follows"
              availableTags={allFollowTags}
              selectedTags={tagPickerCreator.tags ?? []}
              onToggleTag={async (tagName) => {
                const clean = normalizeTagName(tagName);
                const cur = tagPickerCreator.tags ?? [];
                const nextTags = cur.includes(clean)
                  ? cur.filter((t) => t !== clean)
                  : [...cur, clean];
                await db.followees.update(tagPickerCreator.id, { tags: nextTags, updatedAt: Date.now() });
              }}
              onClose={() => setTagPickerToken(null)}
            />
          </div>
        </div>
      )}
    </div>
  );
};
