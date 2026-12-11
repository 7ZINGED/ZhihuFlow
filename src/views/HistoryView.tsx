import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  BookOpen,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  ExternalLink,
  HelpCircle,
  LayoutGrid,
  MessageSquare,
  Plus,
  Search,
  Sparkles,
  Star,
  Tag,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, type ReadingConversation, type ReadingRecord } from '../db';
import { AITagPreviewModal, type AppliedTagChange } from '../components/AITagPreviewModal';
import { RichMarkdown } from '../components/RichMarkdown';
import { TagManageModal } from '../components/TagManageModal';
import { TagPickerPopover } from '../components/TagPickerPopover';
import { MAX_NON_STARRED_CONVERSATIONS } from '../services/storageStats';
import {
  clearNonStarredConversations,
  deleteConversation,
  exportRecordsAsZip,
  formatRecordToMarkdown,
  toggleRecordStar,
  updateRecordNote,
} from '../services/readingRecords';
import { listTagsByScope, upsertTagDefinition } from '../services/tagSystem';
import { popUndoEntry, pushUndoEntry } from '../services/undoJournal';
import { SIDEPANEL_PENDING_KEY } from './Sidepanel';

export const HistoryView: React.FC = () => {
  const records = useLiveQuery(() => db.readingRecords.orderBy('updatedAt').reverse().toArray(), []) ?? [];
  const conversations = useLiveQuery(() => db.conversations.orderBy('updatedAt').reverse().toArray(), []) ?? [];
  const historyTags = useLiveQuery(() => listTagsByScope('history'), []) ?? [];
  const articles = useLiveQuery(() => db.articles.toArray(), []) ?? [];

  const [searchQuery, setSearchQuery] = useState('');
  const [stateFilter, setStateFilter] = useState<'all' | 'starred' | 'zhihu' | 'web' | 'ai_recent'>('all');
  const [tagModeFilter, setTagModeFilter] = useState<'all' | 'untagged' | 'tagged'>('all');
  const [selectedTag, setSelectedTag] = useState('');
  const [aiRecentIds, setAiRecentIds] = useState<Set<string>>(new Set());

  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [lastPickedId, setLastPickedId] = useState<string>('');
  const [focusedId, setFocusedId] = useState<string>('');
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set());
  const [editingNotes, setEditingNotes] = useState<Record<string, string>>({});
  const [copiedId, setCopiedId] = useState<string>('');
  const [toast, setToast] = useState<string>('');

  const [pickerTargetIds, setPickerTargetIds] = useState<string[] | null>(null);
  const [showTagManage, setShowTagManage] = useState(false);
  const [showAiTag, setShowAiTag] = useState(false);
  const [showHelp, setShowHelp] = useState(false);

  const searchInputRef = useRef<HTMLInputElement>(null);

  const notify = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((prev) => (prev === msg ? '' : prev)), 3200);
  };

  const convsByRecordId = useMemo(() => {
    const map = new Map<string, ReadingConversation[]>();
    for (const c of conversations) {
      const list = map.get(c.recordId) ?? [];
      list.push(c);
      map.set(c.recordId, list);
    }
    return map;
  }, [conversations]);

  const articleTagsByContentId = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const art of articles) {
      if (!art.contentId || !art.tags?.length) continue;
      const merged = new Set([...(map.get(art.contentId) ?? []), ...art.tags]);
      map.set(art.contentId, Array.from(merged));
    }
    return map;
  }, [articles]);

  const stats = useMemo(() => {
    const zhihuCount = records.filter((r) => r.kind === 'zhihu').length;
    const webCount = records.filter((r) => r.kind === 'web').length;
    const starredIds = new Set(records.filter((r) => r.starred).map((r) => r.id));
    let nonStarredConvs = 0;
    let starredConvs = 0;
    for (const c of conversations) {
      if (starredIds.has(c.recordId)) starredConvs += 1;
      else nonStarredConvs += 1;
    }
    return { zhihuCount, webCount, nonStarredConvs, starredConvs };
  }, [records, conversations]);

  const tagUsageCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const r of records) {
      for (const t of r.tags) {
        counts[t] = (counts[t] ?? 0) + 1;
      }
    }
    return counts;
  }, [records]);

  const tagColorMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const t of historyTags) map.set(t.name, t.color);
    return map;
  }, [historyTags]);

  const filteredRecords = useMemo(() => {
    const tokens = searchQuery.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return records.filter((r) => {
      if (stateFilter === 'starred' && !r.starred) return false;
      if (stateFilter === 'zhihu' && r.kind !== 'zhihu') return false;
      if (stateFilter === 'web' && r.kind !== 'web') return false;
      if (stateFilter === 'ai_recent' && !aiRecentIds.has(r.id)) return false;

      if (tagModeFilter === 'untagged' && r.tags.length > 0) return false;
      if (tagModeFilter === 'tagged' && r.tags.length === 0) return false;
      if (selectedTag && !r.tags.includes(selectedTag)) return false;

      if (tokens.length > 0) {
        const convs = convsByRecordId.get(r.id) ?? [];
        const convText = convs
          .flatMap((c) => c.messages.map((m) => m.content))
          .join(' ')
          .toLowerCase();
        const haystack = [
          r.title,
          r.author || '',
          r.userNote || '',
          r.aiSummary || '',
          r.tags.join(' '),
          convText,
        ]
          .join(' ')
          .toLowerCase();
        if (!tokens.every((tok) => haystack.includes(tok))) return false;
      }
      return true;
    });
  }, [records, stateFilter, aiRecentIds, tagModeFilter, selectedTag, searchQuery, convsByRecordId]);

  const visibleSelectedIds = useMemo(
    () => filteredRecords.filter((r) => selectedIds.has(r.id)).map((r) => r.id),
    [filteredRecords, selectedIds]
  );

  const handleToggleSelectCard = (id: string, shiftKey: boolean) => {
    if (shiftKey && lastPickedId) {
      const idxA = filteredRecords.findIndex((r) => r.id === lastPickedId);
      const idxB = filteredRecords.findIndex((r) => r.id === id);
      if (idxA >= 0 && idxB >= 0) {
        const [start, end] = idxA < idxB ? [idxA, idxB] : [idxB, idxA];
        const next = new Set(selectedIds);
        for (let i = start; i <= end; i++) {
          const item = filteredRecords[i];
          if (item) next.add(item.id);
        }
        setSelectedIds(next);
        setLastPickedId(id);
        return;
      }
    }
    const next = new Set(selectedIds);
    next.has(id) ? next.delete(id) : next.add(id);
    setSelectedIds(next);
    setLastPickedId(id);
  };

  const handleToggleStar = async (rec: ReadingRecord) => {
    if (rec.starred) {
      const myConvCount = (convsByRecordId.get(rec.id) ?? []).length;
      if (stats.nonStarredConvs + myConvCount > MAX_NON_STARRED_CONVERSATIONS) {
        const ok = confirm(
          `取消星标后，非星标对话将超过 ${MAX_NON_STARRED_CONVERSATIONS} 段上限，会清理最旧的对话。确认取消星标吗？`
        );
        if (!ok) return;
      }
    }
    const res = await toggleRecordStar(rec.id);
    notify(res.starred ? '★ 已加星标，对话将永久保留' : '已取消星标');
  };

  const handleClearAllConversations = async () => {
    const ok = confirm(
      `确定清空所有非星标记录的 AI 对话吗？（已加 ★ 星标的 ${stats.starredConvs} 段对话将保留）`
    );
    if (!ok) return;
    const res = await clearNonStarredConversations();
    notify(`已清空 ${res.deleted} 段非星标对话（保留 ${res.keptStarred} 段星标对话）`);
  };

  const handleDeleteRecordConversations = async (recIds: string[]) => {
    if (recIds.length === 0) return;
    if (!confirm(`确定删除选中 ${recIds.length} 条记录下的全部 AI 对话吗？`)) return;
    for (const id of recIds) {
      const list = convsByRecordId.get(id) ?? [];
      for (const c of list) await deleteConversation(c.id);
    }
    notify(`已删除 ${recIds.length} 条记录的 AI 对话`);
  };

  const handleToggleTagOnRecords = async (recIds: string[], tagName: string) => {
    const targets = records.filter((r) => recIds.includes(r.id));
    if (targets.length === 0) return;
    const allHave = targets.every((r) => r.tags.includes(tagName));
    const snapshot = targets.map((r) => ({ id: r.id, previousTags: [...r.tags] }));

    for (const r of targets) {
      const next = allHave
        ? r.tags.filter((t) => t !== tagName)
        : Array.from(new Set([...r.tags, tagName]));
      await db.readingRecords.update(r.id, { tags: next, updatedAt: Date.now() });
    }

    pushUndoEntry({
      scope: 'history',
      kind: 'tags',
      summary: `${allHave ? '去掉' : '打上'}标签「${tagName}」`,
      payload: { snapshot },
    });
  };

  const handleApplyAiTags = async (changes: AppliedTagChange[]) => {
    if (changes.length === 0) return;
    const snapshot = changes.map((c) => ({ id: c.id, previousTags: c.previousTags }));
    for (const ch of changes) {
      await db.readingRecords.update(ch.id, { tags: ch.nextTags, updatedAt: Date.now() });
    }
    pushUndoEntry({
      scope: 'history',
      kind: 'tags',
      summary: `AI 打标签（${changes.length} 条记录）`,
      payload: { snapshot },
    });
    setAiRecentIds(new Set(changes.map((c) => c.id)));
    setStateFilter('ai_recent');
    notify(`✦ 已为 ${changes.length} 条摘读记录应用标签（按 U 可撤销）`);
  };

  const handleUndo = async () => {
    const entry = popUndoEntry('history');
    if (!entry) {
      notify('没有可撤销的标签操作');
      return;
    }
    const payload = entry.payload as { snapshot?: Array<{ id: string; previousTags: string[] }> };
    if (Array.isArray(payload?.snapshot)) {
      if (payload.snapshot.length > 1 && !confirm(`确定撤销「${entry.summary}」吗？`)) {
        pushUndoEntry({ scope: 'history', kind: entry.kind, summary: entry.summary, payload: entry.payload });
        return;
      }
      for (const item of payload.snapshot) {
        await db.readingRecords.update(item.id, { tags: item.previousTags, updatedAt: Date.now() });
      }
      notify(`已撤销：${entry.summary}`);
    }
  };

  const handleContinueAsk = async (rec: ReadingRecord) => {
    const latestConv = (convsByRecordId.get(rec.id) ?? [])[0];
    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      await chrome.storage.local.set({
        [SIDEPANEL_PENDING_KEY]: {
          url: rec.url,
          title: rec.title,
          kind: rec.kind,
          contentId: rec.contentId,
          contentType: rec.contentType,
          author: rec.author,
          bodyText: rec.pageMarkdown || rec.excerpt || rec.title,
          conversationId: latestConv?.id,
          createdAt: Date.now(),
        },
      });
      if (chrome.tabs?.create) {
        await chrome.tabs.create({ url: rec.url });
      }
    }
  };

  const handleCopyMarkdown = async (rec: ReadingRecord) => {
    const md = formatRecordToMarkdown(rec, convsByRecordId.get(rec.id) ?? []);
    await navigator.clipboard.writeText(md);
    setCopiedId(rec.id);
    setTimeout(() => setCopiedId(''), 1500);
  };

  const handleDownloadSingle = (rec: ReadingRecord) => {
    const md = formatRecordToMarkdown(rec, convsByRecordId.get(rec.id) ?? []);
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${rec.title.replace(/[\\/:*?"<>|]/g, '_').slice(0, 40)}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  // 全局快捷键：J/K/X/T/I/U///?
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing) return;
      const target = e.target as HTMLElement | null;
      const typing =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.isContentEditable;
      if (typing) {
        if (e.key === 'Escape' && target === searchInputRef.current) {
          if (searchQuery) setSearchQuery('');
          else searchInputRef.current?.blur();
        }
        return;
      }
      if (pickerTargetIds || showTagManage || showAiTag || showHelp) return;

      if (e.key === '/') {
        e.preventDefault();
        searchInputRef.current?.focus();
      } else if (e.key === '?') {
        e.preventDefault();
        setShowHelp(true);
      } else if (e.key === 'Escape') {
        setSelectedIds(new Set());
      } else if (e.key === 'u' || e.key === 'U') {
        e.preventDefault();
        void handleUndo();
      } else if (e.key === 'i' || e.key === 'I') {
        e.preventDefault();
        setShowAiTag(true);
      } else if (e.key === 'j' || e.key === 'J' || e.key === 'ArrowDown') {
        e.preventDefault();
        const idx = filteredRecords.findIndex((r) => r.id === focusedId);
        const next = filteredRecords[Math.min(filteredRecords.length - 1, idx + 1)];
        if (next) setFocusedId(next.id);
      } else if (e.key === 'k' || e.key === 'K' || e.key === 'ArrowUp') {
        e.preventDefault();
        const idx = filteredRecords.findIndex((r) => r.id === focusedId);
        const prev = filteredRecords[Math.max(0, idx <= 0 ? 0 : idx - 1)];
        if (prev) setFocusedId(prev.id);
      } else if ((e.key === 'x' || e.key === 'X') && focusedId) {
        e.preventDefault();
        handleToggleSelectCard(focusedId, e.shiftKey);
      } else if ((e.key === 't' || e.key === 'T') && focusedId) {
        e.preventDefault();
        setPickerTargetIds([focusedId]);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [filteredRecords, focusedId, searchQuery, pickerTargetIds, showTagManage, showAiTag, showHelp]);

  const pickerCurrentTags = useMemo(() => {
    if (!pickerTargetIds || pickerTargetIds.length === 0) return { common: [] as string[], partial: new Set<string>() };
    const list = records.filter((r) => pickerTargetIds.includes(r.id));
    if (list.length === 0) return { common: [], partial: new Set<string>() };
    const allTagNames = new Set(list.flatMap((r) => r.tags));
    const common: string[] = [];
    const partial = new Set<string>();
    for (const name of allTagNames) {
      const count = list.filter((r) => r.tags.includes(name)).length;
      if (count === list.length) common.push(name);
      else partial.add(name);
    }
    return { common, partial };
  }, [pickerTargetIds, records]);

  const aiTagCandidates = useMemo(() => {
    const scopeRecords =
      visibleSelectedIds.length > 0
        ? filteredRecords.filter((r) => visibleSelectedIds.includes(r.id))
        : filteredRecords;
    return scopeRecords.map((r) => {
      const convs = convsByRecordId.get(r.id) ?? [];
      const qaBrief = convs
        .flatMap((c) => c.messages.map((m) => `${m.role === 'user' ? '问' : '答'}:${m.content}`))
        .join(' ')
        .slice(0, 800);
      return {
        id: r.id,
        title: r.title,
        brief: qaBrief || r.aiSummary || r.userNote || r.excerpt || r.title,
        existingTags: r.tags,
      };
    });
  }, [visibleSelectedIds, filteredRecords, convsByRecordId]);

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-800 dark:text-slate-100 pb-24">
      <div className="max-w-5xl mx-auto px-4 pt-4 space-y-3">
        {/* 头部白卡 */}
        <header className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-8 h-8 rounded-xl bg-gradient-to-tr from-amber-500 to-orange-500 flex items-center justify-center text-white">
                <BookOpen className="w-4 h-4" />
              </div>
              <div>
                <h1 className="text-base font-bold leading-tight">摘读记录</h1>
                <p className="text-xs text-slate-500">
                  {stats.zhihuCount} 篇知乎 · {stats.webCount} 个网页 · 对话 {stats.nonStarredConvs}/
                  {MAX_NON_STARRED_CONVERSATIONS}
                  {stats.starredConvs > 0 ? `（★ 星标 ${stats.starredConvs} 段不计）` : ''}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs">
              <div className="relative">
                <Search className="w-3.5 h-3.5 absolute left-2.5 top-2 text-slate-400" />
                <input
                  ref={searchInputRef}
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="搜索标题、备注、标签、问答..."
                  className="pl-8 pr-3 py-1.5 w-60 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                />
              </div>
              <button
                type="button"
                disabled={stats.nonStarredConvs === 0}
                onClick={() => void handleClearAllConversations()}
                className="px-2.5 py-1.5 rounded-xl text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 disabled:opacity-40 font-medium"
              >
                清空全部 AI 对话
              </button>
              <button
                type="button"
                onClick={() => {
                  if (typeof chrome !== 'undefined' && chrome.tabs?.create) {
                    void chrome.tabs.create({ url: chrome.runtime.getURL('dashboard.html') });
                  }
                }}
                className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <LayoutGrid className="w-3.5 h-3.5" />
                <span>分拣台</span>
              </button>
              <button
                type="button"
                onClick={() => setShowHelp(true)}
                className="p-1.5 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
                title="快捷键 (?)"
              >
                <HelpCircle className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* 状态筛选行 */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] text-slate-400 font-semibold mr-1">状态</span>
              {(
                [
                  ['all', `全部 (${records.length})`],
                  ['starred', `★ 星标 (${records.filter((r) => r.starred).length})`],
                  ['zhihu', `知乎 (${stats.zhihuCount})`],
                  ['web', `网页 (${stats.webCount})`],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setStateFilter(key)}
                  className={`px-2.5 py-1 rounded-full text-xs transition ${
                    stateFilter === key
                      ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900 font-semibold'
                      : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  {label}
                </button>
              ))}
              {aiRecentIds.size > 0 && (
                <button
                  type="button"
                  onClick={() => setStateFilter(stateFilter === 'ai_recent' ? 'all' : 'ai_recent')}
                  className={`flex items-center gap-1 px-2.5 py-1 rounded-full text-xs ${
                    stateFilter === 'ai_recent'
                      ? 'bg-indigo-600 text-white font-semibold'
                      : 'bg-indigo-50 text-indigo-700'
                  }`}
                >
                  <span>✦ AI 刚打的 ({aiRecentIds.size})</span>
                  <X
                    className="w-3 h-3"
                    onClick={(e) => {
                      e.stopPropagation();
                      setAiRecentIds(new Set());
                      if (stateFilter === 'ai_recent') setStateFilter('all');
                    }}
                  />
                </button>
              )}
            </div>

            <button
              type="button"
              disabled={filteredRecords.length === 0}
              onClick={() => {
                if (visibleSelectedIds.length === filteredRecords.length && filteredRecords.length > 0) {
                  setSelectedIds(new Set());
                } else {
                  setSelectedIds(new Set(filteredRecords.map((r) => r.id)));
                }
              }}
              className="text-xs text-blue-600 dark:text-blue-400 hover:underline disabled:opacity-40"
            >
              全选 {filteredRecords.length} 个
            </button>
          </div>

          {/* 标签行 */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] text-slate-400 font-semibold mr-1">标签</span>
              <button
                type="button"
                onClick={() => {
                  setTagModeFilter('all');
                  setSelectedTag('');
                }}
                className={`px-2 py-0.5 rounded-full text-[11px] ${
                  tagModeFilter === 'all' && !selectedTag
                    ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900 font-semibold'
                    : 'hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500'
                }`}
              >
                全部
              </button>
              <button
                type="button"
                onClick={() => setTagModeFilter(tagModeFilter === 'untagged' ? 'all' : 'untagged')}
                className={`px-2 py-0.5 rounded-full text-[11px] ${
                  tagModeFilter === 'untagged'
                    ? 'bg-indigo-600 text-white'
                    : 'hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500'
                }`}
              >
                未打标签
              </button>
              <button
                type="button"
                onClick={() => setTagModeFilter(tagModeFilter === 'tagged' ? 'all' : 'tagged')}
                className={`px-2 py-0.5 rounded-full text-[11px] ${
                  tagModeFilter === 'tagged'
                    ? 'bg-indigo-600 text-white'
                    : 'hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500'
                }`}
              >
                已打标签
              </button>

              {historyTags.map((tag) => {
                const count = tagUsageCounts[tag.name] ?? 0;
                if (count === 0 && selectedTag !== tag.name) return null;
                return (
                  <button
                    key={tag.id}
                    type="button"
                    onClick={() => setSelectedTag(selectedTag === tag.name ? '' : tag.name)}
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] border transition ${
                      selectedTag === tag.name
                        ? 'font-semibold bg-indigo-50 dark:bg-indigo-950 border-indigo-500'
                        : 'border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    <span className="w-2 h-2 rounded-full" style={{ backgroundColor: tag.color }} />
                    <span>{tag.name}</span>
                    <span className="opacity-60">({count})</span>
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setShowTagManage(true)}
                className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-[11px]"
              >
                标签管理
              </button>
              <button
                type="button"
                disabled={aiTagCandidates.length === 0}
                onClick={() => setShowAiTag(true)}
                className="px-2.5 py-1 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 disabled:opacity-40 text-[11px] font-medium flex items-center gap-1"
              >
                <Sparkles className="w-3 h-3" />
                <span>
                  {visibleSelectedIds.length > 0
                    ? `✦ AI 打标签选中的 ${visibleSelectedIds.length} 个`
                    : '✦ AI 打标签'}
                </span>
              </button>
            </div>
          </div>
        </header>

        {/* 记录列表 */}
        <main className="space-y-3">
          {filteredRecords.length === 0 ? (
            <div className="py-16 text-center text-slate-400 text-xs space-y-2">
              <Archive className="w-10 h-10 mx-auto opacity-30" />
              <p>还没有匹配的摘读记录，可在任意知乎页或网页打开 AI 侧边栏进行总结与对话</p>
            </div>
          ) : (
            filteredRecords.map((rec) => {
              const recConvs = convsByRecordId.get(rec.id) ?? [];
              const totalTurns = recConvs.reduce((s, c) => s + c.messages.length, 0);
              const isSelected = selectedIds.has(rec.id);
              const isFocused = focusedId === rec.id;
              const isExpanded = expandedIds.has(rec.id);
              const syncedCollectionTags = rec.contentId
                ? articleTagsByContentId.get(rec.contentId) ?? []
                : [];
              const noteVal = editingNotes[rec.id] ?? rec.userNote ?? '';

              return (
                <article
                  key={rec.id}
                  onMouseEnter={() => setFocusedId(rec.id)}
                  onClick={(e) => {
                    const target = e.target as HTMLElement;
                    if (target.closest('button, a, input, textarea')) return;
                    if (window.getSelection()?.toString()) return;
                    handleToggleSelectCard(rec.id, e.shiftKey);
                  }}
                  className={`rounded-2xl p-4 border transition cursor-pointer ${
                    isSelected
                      ? 'border-blue-500 bg-blue-50/30 dark:bg-blue-950/20'
                      : isFocused
                      ? 'border-slate-400 dark:border-slate-600 bg-white dark:bg-slate-900'
                      : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900'
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-2.5 min-w-0 flex-1">
                      <button
                        type="button"
                        onClick={() => void handleToggleStar(rec)}
                        title={rec.starred ? '取消星标' : '加星标（永久保留）'}
                        className={`mt-0.5 p-1 rounded-lg transition ${
                          rec.starred ? 'text-amber-400' : 'text-slate-300 hover:text-amber-400'
                        }`}
                      >
                        <Star className={`w-4 h-4 ${rec.starred ? 'fill-current' : ''}`} />
                      </button>

                      <div className="min-w-0 flex-1 space-y-1">
                        <a
                          href={rec.url}
                          target="_blank"
                          rel="noreferrer"
                          className="font-semibold text-sm text-slate-900 dark:text-slate-100 hover:text-blue-600 hover:underline flex items-center gap-1"
                        >
                          <span className="truncate">{rec.title}</span>
                          <ExternalLink className="w-3 h-3 shrink-0 opacity-40" />
                        </a>
                        <div className="text-[11px] text-slate-400 flex flex-wrap items-center gap-2">
                          <span>{rec.kind === 'zhihu' ? '知乎' : '网页'}</span>
                          {rec.author && <span>· {rec.author}</span>}
                          <span>· {new Date(rec.updatedAt).toLocaleString()}</span>
                          <span>· {recConvs.length} 段对话</span>
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-1.5 shrink-0 text-[11px]">
                      <button
                        type="button"
                        onClick={() => void handleContinueAsk(rec)}
                        className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-blue-50 dark:hover:bg-blue-950/40 font-medium"
                      >
                        ✦ 继续问
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleCopyMarkdown(rec)}
                        className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center justify-center gap-1"
                      >
                        {copiedId === rec.id ? <Check className="w-3 h-3 text-emerald-500" /> : <Copy className="w-3 h-3" />}
                        <span>{copiedId === rec.id ? '已复制' : '复制 MD'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDownloadSingle(rec)}
                        className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center justify-center gap-1 col-span-2"
                      >
                        <Download className="w-3 h-3" />
                        <span>下载 .md</span>
                      </button>
                    </div>
                  </div>

                  {rec.aiSummary && (
                    <p className="mt-2 ml-7 text-xs text-slate-600 dark:text-slate-300 line-clamp-2">
                      {rec.aiSummary}
                    </p>
                  )}

                  {/* 标签行：自有标签（可删） + 分拣台同步只读标签 + + 标签 */}
                  <div className="mt-2 ml-7 flex flex-wrap items-center gap-1.5">
                    {rec.tags.map((t) => (
                      <span
                        key={t}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                      >
                        <span
                          className="w-2 h-2 rounded-full"
                          style={{ backgroundColor: tagColorMap.get(t) ?? '#2563EB' }}
                        />
                        <span>{t}</span>
                        <button
                          type="button"
                          onClick={() => void handleToggleTagOnRecords([rec.id], t)}
                          className="text-slate-400 hover:text-rose-500"
                        >
                          <X className="w-2.5 h-2.5" />
                        </button>
                      </span>
                    ))}
                    {syncedCollectionTags.map((t) => (
                      <span
                        key={`col-${t}`}
                        title="来自收藏夹分拣台的标签（只读）"
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] border border-dashed border-slate-300 dark:border-slate-700 text-slate-400"
                      >
                        <Tag className="w-2.5 h-2.5" />
                        <span>{t}</span>
                      </span>
                    ))}
                    <button
                      type="button"
                      onClick={() => setPickerTargetIds([rec.id])}
                      className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[11px] text-slate-400 hover:text-blue-600 hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      <Plus className="w-3 h-3" />
                      <span>标签</span>
                    </button>
                  </div>

                  {/* 个人备注 */}
                  <div className="mt-2 ml-7">
                    <input
                      type="text"
                      value={noteVal}
                      onChange={(e) =>
                        setEditingNotes((prev) => ({ ...prev, [rec.id]: e.target.value }))
                      }
                      onBlur={() => {
                        void updateRecordNote(rec.id, noteVal);
                      }}
                      placeholder="✎ 添加个人备注..."
                      className="w-full px-2.5 py-1 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-transparent focus:border-blue-400 text-xs text-slate-700 dark:text-slate-200 focus:outline-none"
                    />
                  </div>

                  {/* 问答折叠行 */}
                  {recConvs.length > 0 && (
                    <div className="mt-2 ml-7 pt-2 border-t border-slate-100 dark:border-slate-800">
                      <div className="flex items-center justify-between text-xs">
                        <button
                          type="button"
                          onClick={() => {
                            const next = new Set(expandedIds);
                            isExpanded ? next.delete(rec.id) : next.add(rec.id);
                            setExpandedIds(next);
                          }}
                          className="flex items-center gap-1 text-blue-600 dark:text-blue-400 font-medium"
                        >
                          <MessageSquare className="w-3.5 h-3.5" />
                          <span>查看 {Math.ceil(totalTurns / 2)} 轮问答</span>
                          {isExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDeleteRecordConversations([rec.id])}
                          className="text-rose-500 hover:underline text-[11px]"
                        >
                          删除 AI 对话
                        </button>
                      </div>

                      {isExpanded && (
                        <div className="mt-2 space-y-2">
                          {recConvs.map((conv) => (
                            <div
                              key={conv.id}
                              className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/50 space-y-2"
                            >
                              {conv.messages.map((m, idx) => (
                                <div key={idx} className="text-xs">
                                  <span className="font-bold text-slate-600 dark:text-slate-300 mr-1">
                                    {m.role === 'user' ? 'Q:' : 'A:'}
                                  </span>
                                  {m.role === 'user' ? (
                                    <span>{m.content}</span>
                                  ) : (
                                    <RichMarkdown content={m.content} className="mt-1" />
                                  )}
                                </div>
                              ))}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </article>
              );
            })
          )}
        </main>
      </div>

      {/* 底部选中栏 */}
      {selectedIds.size > 0 && (
        <div className="fixed bottom-5 left-1/2 -translate-x-1/2 z-40 px-4 py-2.5 rounded-2xl bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border border-slate-200 dark:border-slate-700 shadow-2xl flex items-center gap-3 text-xs">
          <span className="font-semibold">
            已选中 {visibleSelectedIds.length} 个
            {selectedIds.size > visibleSelectedIds.length && (
              <span className="text-slate-400 font-normal ml-1">
                （另有 {selectedIds.size - visibleSelectedIds.length} 个被筛选隐藏）
              </span>
            )}
          </span>
          <button
            type="button"
            onClick={() => setSelectedIds(new Set())}
            className="text-slate-500 hover:text-slate-800"
          >
            清空选中
          </button>
          <div className="h-3.5 w-px bg-slate-200 dark:bg-slate-700" />
          <button
            type="button"
            disabled={visibleSelectedIds.length === 0}
            onClick={() => {
              const chosen = filteredRecords.filter((r) => visibleSelectedIds.includes(r.id));
              if (chosen.length === 1 && chosen[0]) handleDownloadSingle(chosen[0]);
              else exportRecordsAsZip(chosen, convsByRecordId);
            }}
            className="px-3 py-1 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-40 text-white font-semibold"
          >
            {visibleSelectedIds.length <= 1 ? '下载 .md' : '打包下载 .zip'}
          </button>
          <button
            type="button"
            disabled={visibleSelectedIds.length === 0}
            onClick={() => setPickerTargetIds(visibleSelectedIds)}
            className="px-3 py-1 rounded-xl border border-slate-200 dark:border-slate-700 disabled:opacity-40"
          >
            标签…
          </button>
          <button
            type="button"
            disabled={visibleSelectedIds.length === 0}
            onClick={() => void handleDeleteRecordConversations(visibleSelectedIds)}
            className="px-3 py-1 rounded-xl text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 disabled:opacity-40"
          >
            删除 AI 对话
          </button>
        </div>
      )}

      {toast && (
        <div className="fixed bottom-20 right-6 z-50 px-4 py-2 rounded-xl bg-slate-900 text-white text-xs shadow-xl flex items-center gap-2">
          <span>{toast}</span>
          <button type="button" onClick={() => void handleUndo()} className="text-blue-400 flex items-center gap-1">
            <Undo2 className="w-3 h-3" />
            <span>撤销</span>
          </button>
        </div>
      )}

      <TagPickerPopover
        isOpen={Boolean(pickerTargetIds)}
        title={pickerTargetIds && pickerTargetIds.length > 1 ? `为选中的 ${pickerTargetIds.length} 条打标签` : '打标签'}
        scope="history"
        availableTags={historyTags}
        selectedTags={pickerCurrentTags.common}
        partialTags={pickerCurrentTags.partial}
        onToggleTag={(name) => {
          if (pickerTargetIds) return handleToggleTagOnRecords(pickerTargetIds, name);
        }}
        onCreatedTag={async (tag) => {
          await upsertTagDefinition({ scope: 'history', name: tag.name, color: tag.color });
        }}
        onClose={() => setPickerTargetIds(null)}
      />

      <TagManageModal
        isOpen={showTagManage}
        scope="history"
        title="摘读记录标签管理"
        unitLabel="条记录"
        tags={historyTags}
        usageCounts={tagUsageCounts}
        onChanged={() => {}}
        onClose={() => setShowTagManage(false)}
      />

      <AITagPreviewModal
        isOpen={showAiTag}
        scope="history"
        unitLabel="摘读记录"
        candidates={aiTagCandidates}
        availableTags={historyTags}
        onApply={handleApplyAiTags}
        onClose={() => setShowAiTag(false)}
      />

      {showHelp && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40"
          onClick={() => setShowHelp(false)}
        >
          <div
            className="w-full max-w-sm rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-2 text-xs"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="font-bold text-sm">摘读记录快捷键</h3>
            <div className="grid grid-cols-2 gap-1.5 text-slate-600 dark:text-slate-300">
              <span><kbd className="px-1 bg-slate-100 dark:bg-slate-800 rounded">J / K</kbd> 上下卡片</span>
              <span><kbd className="px-1 bg-slate-100 dark:bg-slate-800 rounded">X</kbd> 选中/取消</span>
              <span><kbd className="px-1 bg-slate-100 dark:bg-slate-800 rounded">T</kbd> 快速打标签</span>
              <span><kbd className="px-1 bg-slate-100 dark:bg-slate-800 rounded">I</kbd> AI 打标签</span>
              <span><kbd className="px-1 bg-slate-100 dark:bg-slate-800 rounded">U</kbd> 撤销标签更改</span>
              <span><kbd className="px-1 bg-slate-100 dark:bg-slate-800 rounded">/</kbd> 聚焦搜索</span>
            </div>
            <button
              type="button"
              onClick={() => setShowHelp(false)}
              className="w-full mt-2 py-1.5 rounded-xl bg-blue-600 text-white font-semibold"
            >
              知道了
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
