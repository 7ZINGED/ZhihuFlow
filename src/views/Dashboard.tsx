import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Trash2, Undo2 } from 'lucide-react';
import {
  db,
  applyAIResult,
  safeUpsertArticles,
  updateContentSharedFields,
  type ReadingQueueItem,
  type TagDefinition,
  type ZhihuArticleItem,
  type ZhihuCollection,
} from '../db';
import { collapseByContentId } from '../db/aiPropagation';
import { SettingsModal } from '../components/SettingsModal';
import { FollowsView } from './FollowsView';
import { DescriptionModal } from '../components/DescriptionModal';
import { AutoOrganizeModal } from '../components/AutoOrganizeModal';
import { AIQueueBar } from '../components/AIQueueBar';
import { FilterBar, type ArticleSortBy, type RatingFilter, type StageFilter } from '../components/FilterBar';
import { TagFilterBar } from '../components/TagFilterBar';
import { BatchActionBar } from '../components/BatchActionBar';
import { Sidebar } from '../components/Sidebar';
import { ArticleList } from '../components/ArticleList';
import { CollectionCriteriaModal, CreateCollectionModal } from '../components/CollectionCriteriaModal';
import { SplitPreviewPane } from '../components/SplitPreviewPane';
import { ReadingQueueDrawer } from '../components/ReadingQueueDrawer';
import { ShortcutsHelpModal } from '../components/ShortcutsHelpModal';
import { TagManageModal } from '../components/TagManageModal';
import { TagPickerPopover } from '../components/TagPickerPopover';
import { AITagPreviewModal, type AppliedTagChange } from '../components/AITagPreviewModal';
import { useArticleActions, type HistoryRecord } from '../hooks/useArticleActions';
import { createSingleAnalysis } from '../hooks/useSingleAnalysis';
import { useCollectionSync } from '../hooks/useCollectionSync';
import {
  type AIQueueState,
  type AIQueueTask,
  loadQueueFromStorage,
  saveQueueToStorage,
  clearQueueStorage,
} from '../services/aiQueue';
import { isModeCompleted, reconcileQueueWithProgress } from '../services/queueReconcile';
import {
  loadProfileStore,
  resolveCollectionEffectiveSettings,
  withPinnedSettings,
} from '../services/apiProfiles';
import { acquireQueueLock, releaseQueueLock } from '../services/queueLock';
import { createQueueEngine, type QueueEngine } from '../services/queueEngine';
import { collectionTagScope, normalizeTagName } from '../services/tagSystem';
import { peekUndoEntry, pushUndoEntry } from '../services/undoJournal';
import { deleteCollection, moveArticleBetweenCollections } from '../services/zhihuApi';
import {
  batchCategorizeArticlesWithAI,
  synthesizeBatchTaxonomy,
  generateCollectionDescription,
  getAISettings,
} from '../services/ai';
import {
  exportAllDataToJson,
  formatBackupExportMessage,
  formatBackupImportMessage,
  importDataFromJsonFile,
} from '../services/backup';

type TrashReasonFilter = 'all' | 'manual' | 'vanished' | 'deleted_collection' | 'unselected_collection';

export const Dashboard: React.FC = () => {
  const [viewMode, setViewMode] = useState<'collections' | 'follows'>('collections');
  const [selectedCollectionId, setSelectedCollectionId] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedTag, setSelectedTag] = useState<string>('');
  const [filterRating, setFilterRating] = useState<RatingFilter>('all');
  const [stageFilter, setStageFilter] = useState<StageFilter>('all');
  const [sortBy, setSortBy] = useState<ArticleSortBy>('default');
  const [randomOrderMap, setRandomOrderMap] = useState<Record<string, number>>({});
  const [trashReasonFilter, setTrashReasonFilter] = useState<TrashReasonFilter>('all');

  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [focusedArticleId, setFocusedArticleId] = useState<string | null>(null);
  const [previewArticleId, setPreviewArticleId] = useState<string | null>(null);
  const lastClickedIdRef = useRef<string | null>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const [loading, setLoading] = useState(false);
  const [syncProgress, setSyncProgress] = useState<string>('');
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [isAutoOrganizeOpen, setIsAutoOrganizeOpen] = useState(false);
  const [isCreateColOpen, setIsCreateColOpen] = useState(false);
  const [criteriaModalCol, setCriteriaModalCol] = useState<ZhihuCollection | null>(null);
  const [isTagManageOpen, setIsTagManageOpen] = useState(false);
  const [isAiTagPreviewOpen, setIsAiTagPreviewOpen] = useState(false);
  const [tagPickerArticleId, setTagPickerArticleId] = useState<string | null>(null);
  const [isShortcutsOpen, setIsShortcutsOpen] = useState(false);

  const [descModalData, setDescModalData] = useState<{
    isOpen: boolean;
    colId: string;
    colTitle: string;
    desc: string;
  }>({ isOpen: false, colId: '', colTitle: '', desc: '' });

  const [historyList, setHistoryList] = useState<HistoryRecord[]>([]);
  const [toastMsg, setToastMsg] = useState<{ text: string; articleId?: string } | null>(null);

  const [queueState, setQueueState] = useState<AIQueueState>(() => loadQueueFromStorage());
  const queueStatusRef = useRef<AIQueueState['status']>(queueState.status);
  const isProcessingRef = useRef<boolean>(false);
  const engineRef = useRef<QueueEngine | null>(null);

  useEffect(() => {
    queueStatusRef.current = queueState.status;
  }, [queueState.status]);

  // 读取 URL Query 参数（来自浮窗/原站跳入）
  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const mode = params.get('mode');
      const colId = params.get('collectionId');
      const tab = params.get('tab');
      if (mode === 'follows') setViewMode('follows');
      if (colId) setSelectedCollectionId(colId);
      if (tab === 'settings') setIsSettingsOpen(true);
    } catch {
      // 忽略异常 URL
    }
  }, []);

  useEffect(() => {
    const pendingCount = queueState.tasks.filter((t) => t.status === 'pending' || t.status === 'processing').length;
    if (pendingCount > 0 && queueState.status === 'paused') {
      setToastMsg({ text: `已从本地安全恢复 AI 分拣队列（剩余 ${pendingCount} 篇待处理，可随时点击继续）` });
    }
  }, []);

  // ADR-0004：启动按文章字段对账队列状态
  useEffect(() => {
    const ids = queueState.tasks.map((t) => t.articleId);
    if (ids.length === 0) return;
    let cancelled = false;

    void (async () => {
      try {
        const rows = await db.articles.where('id').anyOf(ids).toArray();
        if (cancelled) return;
        const { state, recovered } = reconcileQueueWithProgress(queueState, rows);
        if (recovered > 0) {
          console.info(`[queue] 依据文章字段补标 ${recovered} 条已完成任务`);
        }
        if (state !== queueState) {
          setQueueState(state);
          saveQueueToStorage(state);
        }
      } catch (e) {
        console.warn('[queue] 队列对账失败，沿用本地快照:', e);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  const sidebarFileInputRef = useRef<HTMLInputElement>(null);

  const showToast = (text: string) => {
    setToastMsg({ text });
    setTimeout(() => {
      setToastMsg((prev) => (prev?.text === text ? null : prev));
    }, 4500);
  };

  const handleExportBackup = async () => {
    try {
      const res = await exportAllDataToJson();
      showToast(formatBackupExportMessage(res));
    } catch (e: any) {
      alert(`导出备份失败: ${e.message}`);
    }
  };

  const handleSidebarFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setLoading(true);
    try {
      const res = await importDataFromJsonFile(file);
      showToast(formatBackupImportMessage(res));
      await handleSyncCollections();
    } catch (err: any) {
      alert(`导入备份失败: ${err.message}`);
    } finally {
      setLoading(false);
      if (sidebarFileInputRef.current) sidebarFileInputRef.current.value = '';
    }
  };

  const [isDark, setIsDark] = useState<boolean>(() => {
    const saved = localStorage.getItem('zh_dark_mode');
    if (saved !== null) return saved === 'true';
    return window.matchMedia('(prefers-color-scheme: dark)').matches;
  });

  useEffect(() => {
    if (isDark) {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
    localStorage.setItem('zh_dark_mode', String(isDark));
  }, [isDark]);

  // Dexie 实时订阅
  const collections = useLiveQuery(() => db.collections.toArray(), []) || [];
  const articles = useLiveQuery(() => db.articles.toArray(), []) || [];
  const allTagDefs = useLiveQuery(() => db.tags.toArray(), []) || [];
  const readingQueue = useLiveQuery(() => db.readingQueue.orderBy('addedAt').reverse().toArray(), []) || [];

  const queueArticleIds = useMemo(() => new Set(readingQueue.map((q) => q.articleId)), [readingQueue]);

  useEffect(() => {
    handleSyncCollections();
  }, []);

  const includedColIdSet = useMemo(() => {
    const set = new Set<string>();
    for (const col of collections) {
      if (col.includedInTriage !== false) set.add(col.id);
    }
    return set;
  }, [collections]);

  const activeArticles = useMemo(
    () =>
      articles.filter(
        (a) =>
          !a.inTrash &&
          (selectedCollectionId !== 'all' || includedColIdSet.size === 0 || includedColIdSet.has(a.collectionId))
      ),
    [articles, selectedCollectionId, includedColIdSet]
  );

  const trashedArticles = useMemo(() => articles.filter((a) => a.inTrash), [articles]);
  const isTrashView = selectedCollectionId === '__trash__';

  const currentPool = isTrashView ? trashedArticles : activeArticles;

  const filteredArticles = useMemo(() => {
    const base = currentPool.filter((item) => {
      if (!isTrashView && selectedCollectionId !== 'all' && item.collectionId !== selectedCollectionId) {
        return false;
      }
      if (isTrashView && trashReasonFilter !== 'all') {
        const reason = item.trashReason || 'manual';
        if (reason !== trashReasonFilter) return false;
      }
      if (stageFilter === 'unprocessed' && (item.aiProcessedAt || item.aiClassifiedAt || item.aiDeepReadAt || item.aiTriageRating)) {
        return false;
      }
      if (stageFilter === 'quick' && !item.aiProcessedAt && !item.aiTriageRating) {
        return false;
      }
      if (stageFilter === 'categorized' && !item.aiClassifiedAt && !(item.tags && item.tags.length > 0)) {
        return false;
      }
      if (stageFilter === 'deep' && !item.aiDeepReadAt && item.aiReadingMode !== 'deep') {
        return false;
      }

      if (filterRating === 'untriaged' && (item.aiTriageRating || item.isDeletedOrInvalid)) {
        return false;
      }
      if (filterRating === 'uncategorized' && ((item.tags && item.tags.length > 0) || item.isDeletedOrInvalid)) {
        return false;
      }
      if (filterRating === 'kept' && !item.userKept) {
        return false;
      }
      if (filterRating === 'invalid' && !item.isDeletedOrInvalid) {
        return false;
      }
      if (['keep', 'discard', 'review'].includes(filterRating) && item.aiTriageRating !== filterRating) {
        return false;
      }
      if (selectedTag && (!item.tags || !item.tags.includes(selectedTag))) {
        return false;
      }
      if (searchQuery) {
        const q = searchQuery.toLowerCase();
        const inTitle = item.title?.toLowerCase().includes(q);
        const inAuthor = item.authorName?.toLowerCase().includes(q);
        const inSummary = item.aiSummary?.toLowerCase().includes(q);
        const inNote = item.userNote?.toLowerCase().includes(q);
        const inTags = item.tags?.some((t) => t.toLowerCase().includes(q));
        return Boolean(inTitle || inAuthor || inSummary || inNote || inTags);
      }
      return true;
    });

    if (sortBy === 'default') return base;
    const copy = [...base];
    if (sortBy === 'voteup') copy.sort((a, b) => (b.voteupCount ?? 0) - (a.voteupCount ?? 0));
    else if (sortBy === 'comments') copy.sort((a, b) => (b.commentCount ?? 0) - (a.commentCount ?? 0));
    else if (sortBy === 'words') {
      copy.sort(
        (a, b) =>
          (b.totalWordCount ?? b.fullContent?.length ?? 0) -
          (a.totalWordCount ?? a.fullContent?.length ?? 0)
      );
    } else if (sortBy === 'updated') {
      copy.sort((a, b) => (b.updatedTime ?? b.createdTime ?? 0) - (a.updatedTime ?? a.createdTime ?? 0));
    } else if (sortBy === 'random') {
      copy.sort((a, b) => (randomOrderMap[a.id] ?? 0) - (randomOrderMap[b.id] ?? 0));
    }
    return copy;
  }, [
    currentPool,
    isTrashView,
    selectedCollectionId,
    trashReasonFilter,
    stageFilter,
    filterRating,
    selectedTag,
    searchQuery,
    sortBy,
    randomOrderMap,
  ]);

  const handleSortChange = (nextSort: ArticleSortBy) => {
    setSortBy(nextSort);
    if (nextSort === 'random') {
      const weights: Record<string, number> = {};
      for (const art of articles) weights[art.id] = Math.random();
      setRandomOrderMap(weights);
    }
  };

  // 结构化标签词库聚合与频率统计
  const currentTagScope = collectionTagScope(selectedCollectionId === '__trash__' ? 'all' : selectedCollectionId);
  const scopedTagDefs = useMemo(() => {
    const map = new Map<string, TagDefinition>();
    for (const def of allTagDefs) {
      if (def.scope === 'global' || def.scope === currentTagScope) {
        if (!map.has(def.name) || def.scope === currentTagScope) {
          map.set(def.name, def);
        }
      }
    }
    return Array.from(map.values());
  }, [allTagDefs, currentTagScope]);

  const tagColorMap = useMemo(
    () => new Map(scopedTagDefs.map((t) => [t.name, t.color])),
    [scopedTagDefs]
  );

  const tagFrequency: Record<string, number> = {};
  activeArticles.forEach((a) => {
    (a.tags || []).forEach((t) => {
      tagFrequency[t] = (tagFrequency[t] || 0) + 1;
    });
  });

  const availableTags = Object.keys(tagFrequency).sort(
    (a, b) => (tagFrequency[b] ?? 0) - (tagFrequency[a] ?? 0)
  );

  const handleToggleSelectAll = () => {
    if (selectedIds.size === filteredArticles.length && filteredArticles.length > 0) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(filteredArticles.map((a) => a.id)));
    }
  };

  const handleSelectWithShift = (articleId: string, selected: boolean, shiftKey?: boolean) => {
    setFocusedArticleId(articleId);
    if (shiftKey && lastClickedIdRef.current) {
      const idxA = filteredArticles.findIndex((a) => a.id === lastClickedIdRef.current);
      const idxB = filteredArticles.findIndex((a) => a.id === articleId);
      if (idxA !== -1 && idxB !== -1) {
        const [start, end] = idxA <= idxB ? [idxA, idxB] : [idxB, idxA];
        const next = new Set(selectedIds);
        for (let i = start; i <= end; i++) {
          const item = filteredArticles[i];
          if (item) next.add(item.id);
        }
        setSelectedIds(next);
        lastClickedIdRef.current = articleId;
        return;
      }
    }
    const next = new Set(selectedIds);
    if (selected) next.add(articleId);
    else next.delete(articleId);
    setSelectedIds(next);
    lastClickedIdRef.current = articleId;
  };

  const handleRemoveGlobalTag = async (tagToRemove: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (!confirm(`确定在所有文章中删除标签「#${tagToRemove}」吗？`)) return;
    let count = 0;
    for (const a of activeArticles) {
      if (a.tags?.includes(tagToRemove)) {
        await db.articles.update(a.id, {
          tags: a.tags.filter((t) => t !== tagToRemove),
        });
        count++;
      }
    }
    if (selectedTag === tagToRemove) setSelectedTag('');
    showToast(`已从 ${count} 篇文章中移除标签「#${tagToRemove}」`);
  };

  const handleClearAllTags = async () => {
    if (!confirm(`⚠️ 确定要清空全部 ${activeArticles.length} 篇文章的历史旧标签吗？\n\n清空后可配合「管理标签 / 2. 批量词条分类」重新规范打标！`)) return;
    let count = 0;
    const prevSnapshot: Array<{ id: string; tags: string[] }> = [];
    for (const a of activeArticles) {
      if (a.tags && a.tags.length > 0) {
        prevSnapshot.push({ id: a.id, tags: [...a.tags] });
        await db.articles.update(a.id, { tags: [] });
        count++;
      }
    }
    if (prevSnapshot.length > 0) {
      pushUndoEntry({
        scope: 'favorites',
        kind: 'tags',
        summary: `清空 ${count} 篇文章旧标签`,
        payload: { previousTags: prevSnapshot },
      });
    }
    setSelectedTag('');
    showToast(`🧹 已清空 ${count} 篇文章的历史旧标签（可按 U 撤销）`);
  };

  const handleAnalyzeSingle = createSingleAnalysis({ collections, activeArticles });

  const runQueueLoop = async (tasksList: AIQueueTask[], mode: 'quick' | 'categorize' | 'deep') => {
    if (isProcessingRef.current) return;
    isProcessingRef.current = true;
    queueStatusRef.current = 'running';

    const engine = createQueueEngine(
      {
        loadSettings: async () =>
          tasksList.find((t) => (t.status === 'pending' || t.status === 'processing') && t.settingsSnapshot)?.settingsSnapshot ??
          tasksList.find((t) => t.settingsSnapshot)?.settingsSnapshot ??
          getAISettings(),
        collections,
        analyzeSingle: (article, m) => handleAnalyzeSingle(article, m),
        loadArticle: (id) => db.articles.get(id),
        loadArticles: (ids) => db.articles.where('id').anyOf(ids).toArray(),
        updateArticle: async (id, patch) => {
          await applyAIResult(id, patch);
        },
        synthesizeTaxonomy: (arts, opts) => synthesizeBatchTaxonomy(arts, opts),
        batchCategorize: async (arts, cols, opts) => {
          const result = await batchCategorizeArticlesWithAI(arts, cols, opts);
          return new Map(
            Array.from(result, ([id, item]) => [
              id,
              {
                tags: item.tags,
                recommendedCategory: item.recommendedCategory,
                categorizeReason: item.categorizeReason,
                summary: item.summary,
              },
            ] as const)
          );
        },
        notify: (message) => showToast(message),
        runWithSettings: (taskSettings, fn) => withPinnedSettings(taskSettings, fn),
        commit: (next) => {
          setQueueState(next);
          saveQueueToStorage(next);
        },
        now: () => Date.now(),
        sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
        log: (message, error) => console.error(message, error),
      },
      queueState
    );

    engineRef.current = engine;

    try {
      await engine.run(tasksList, mode);
    } finally {
      engineRef.current = null;
      releaseQueueLock();
      isProcessingRef.current = false;
    }
  };

  const handleBatchAI = async (mode: 'quick' | 'categorize' | 'deep' = 'quick') => {
    const targets = filteredArticles.filter((a) => selectedIds.has(a.id));
    if (targets.length === 0) {
      alert('请先勾选需要 AI 处理的文章！');
      return;
    }

    const settings = await getAISettings();
    let targetsToProcess = targets;

    if (mode === 'quick') {
      const alreadyTriaged = targets.filter((a) => a.aiTriageRating);
      if (alreadyTriaged.length > 0 && alreadyTriaged.length < targets.length) {
        const shouldSkip = confirm(
          `选中的 ${targets.length} 篇中有 ${alreadyTriaged.length} 篇已完成过快速粗读。\n\n` +
            `点击【确定】跳过已读内容，仅处理剩余 ${targets.length - alreadyTriaged.length} 篇；\n` +
            `点击【取消】对全部 ${targets.length} 篇重新粗读。`
        );
        if (shouldSkip) targetsToProcess = targets.filter((a) => !a.aiTriageRating);
      } else if (alreadyTriaged.length === targets.length && targets.length > 3) {
        if (!confirm(`选中的 ${targets.length} 篇文章均已完成过快速粗读，确认要全部重新粗读吗？`)) return;
      }
    } else if (mode === 'categorize') {
      const alreadyTagged = targets.filter((a) => a.tags && a.tags.length > 0);
      const allowModifyTags = settings.allowModifyTags ?? true;

      if (!allowModifyTags && alreadyTagged.length > 0) {
        targetsToProcess = targets.filter((a) => !a.tags || a.tags.length === 0);
        if (targetsToProcess.length === 0) {
          alert('所选文章均已有标签且设置中关闭了「覆盖已有标签」。');
          return;
        }
        showToast(`🏷️ 已按设置自动跳过 ${alreadyTagged.length} 篇已有标签文章`);
      } else if (alreadyTagged.length > 0 && alreadyTagged.length < targets.length) {
        const shouldSkip = confirm(
          `选中的 ${targets.length} 篇中有 ${alreadyTagged.length} 篇已有分类标签，点击【确定】仅处理未打标部分，【取消】全部重跑。`
        );
        if (shouldSkip) targetsToProcess = targets.filter((a) => !a.tags || a.tags.length === 0);
      } else if (alreadyTagged.length === targets.length && targets.length > 3) {
        if (!confirm(`选中的 ${targets.length} 篇文章均已有分类标签，确认要全部重新分类打标吗？`)) return;
      }
    } else if (mode === 'deep') {
      const alreadyDeep = targets.filter((a) => a.aiDeepReadAt);
      if (alreadyDeep.length > 0 && alreadyDeep.length < targets.length) {
        const shouldSkip = confirm(
          `选中的 ${targets.length} 篇中有 ${alreadyDeep.length} 篇已完成过全文精读，点击【确定】仅处理剩余篇目，【取消】全部重跑。`
        );
        if (shouldSkip) targetsToProcess = targets.filter((a) => !a.aiDeepReadAt);
      } else if (alreadyDeep.length === targets.length && targets.length > 3) {
        if (!confirm(`选中的 ${targets.length} 篇文章均已完成过全文精读，确认要全部重新精读吗？`)) return;
      }
    }

    if (targetsToProcess.length === 0) return;

    const anyAlreadyDone = targets.some((a) => isModeCompleted(a, mode));
    const forceRerun = anyAlreadyDone && targetsToProcess.length === targets.length;
    if (!forceRerun) {
      const beforeCollapse = targetsToProcess.length;
      const { kept, collapsed } = collapseByContentId(targetsToProcess, (a) => !isModeCompleted(a, mode));
      if (collapsed.length > 0) {
        targetsToProcess = kept;
        showToast(
          `🔗 已按内容去重：${beforeCollapse} 篇中 ${collapsed.length} 篇为同一内容的跨收藏夹成员，结果将自动同步`
        );
      }
    }

    const store = await loadProfileStore();
    const colMap = new Map(collections.map((c) => [c.id, c]));

    const newTasks: AIQueueTask[] = targetsToProcess.map((item) => {
      const col = colMap.get(item.collectionId);
      const effectiveSettings = resolveCollectionEffectiveSettings(store, col);
      return {
        articleId: item.id,
        title: item.title,
        mode,
        status: 'pending',
        updatedAt: Date.now(),
        settingsSnapshot: effectiveSettings,
      };
    });

    const newIds = new Set(newTasks.map((t) => t.articleId));
    const previousUnfinished = queueState.tasks.filter(
      (t) => (t.status === 'pending' || t.status === 'processing') && !newIds.has(t.articleId)
    );
    const mergedTasks = [...previousUnfinished, ...newTasks];

    let chunkSize = 20;
    if (mode === 'quick') chunkSize = settings.batchLimitQuick || 30;
    else if (mode === 'categorize') chunkSize = settings.batchLimitCategorize || 20;
    else if (mode === 'deep') chunkSize = settings.batchLimitDeep || 10;
    chunkSize = Math.max(1, chunkSize);

    const totalChunks = Math.max(1, Math.ceil(mergedTasks.length / chunkSize));
    const nextState: AIQueueState = {
      status: 'running',
      mode,
      tasks: mergedTasks,
      currentTitle: mergedTasks[0]?.title,
      currentArticleId: mergedTasks[0]?.articleId,
      chunkInfo: { currentChunk: 1, totalChunks, chunkSize },
    };

    if (!(await acquireQueueLock())) {
      showToast('⚠️ 另一个标签页正在运行 AI 队列，请先回到该页面暂停或关闭后再试');
      return;
    }

    setQueueState(nextState);
    saveQueueToStorage(nextState);
    setSelectedIds(new Set());
    const modeLabel = mode === 'categorize' ? '词条分类' : mode === 'deep' ? '深度精读' : '快速粗读';
    showToast(`🚀 已将 ${newTasks.length} 篇内容加入 AI [${modeLabel}] 队列并启动！`);
    runQueueLoop(mergedTasks, mode);
  };

  const handlePauseQueue = () => {
    engineRef.current?.pause();
    queueStatusRef.current = 'paused';
    setQueueState((prev) => {
      const next: AIQueueState = { ...prev, status: 'paused', currentTitle: undefined, currentArticleId: undefined };
      saveQueueToStorage(next);
      return next;
    });
    showToast('⏸️ AI 分拣队列已暂停，进度已安全保存！');
  };

  const handleResumeQueue = async () => {
    if (!(await acquireQueueLock())) {
      showToast('⚠️ 另一个标签页正在运行 AI 队列');
      return;
    }
    queueStatusRef.current = 'running';
    const nextState: AIQueueState = { ...queueState, status: 'running' };
    setQueueState(nextState);
    saveQueueToStorage(nextState);
    showToast('▶️ AI 分拣队列继续执行...');
    runQueueLoop(queueState.tasks, queueState.mode);
  };

  const handleClearQueue = () => {
    engineRef.current?.pause();
    queueStatusRef.current = 'idle';
    isProcessingRef.current = false;
    releaseQueueLock();
    clearQueueStorage();
    setQueueState({ status: 'idle', mode: 'quick', tasks: [] });
    showToast('已清空 AI 分拣队列');
  };

  const handleRetryFailed = async () => {
    const failedTasks = queueState.tasks.filter((t) => t.status === 'failed');
    if (failedTasks.length === 0) return;
    if (!(await acquireQueueLock())) {
      showToast('⚠️ 另一个标签页正在运行 AI 队列');
      return;
    }
    const updatedTasks = queueState.tasks.map((t) =>
      t.status === 'failed' ? { ...t, status: 'pending' as const, error: undefined } : t
    );
    queueStatusRef.current = 'running';
    const nextState: AIQueueState = {
      ...queueState,
      status: 'running',
      tasks: updatedTasks,
      currentTitle: failedTasks[0]?.title,
      currentArticleId: failedTasks[0]?.articleId,
    };
    setQueueState(nextState);
    saveQueueToStorage(nextState);
    showToast(`🔄 正在重试 ${failedTasks.length} 篇失败项...`);
    runQueueLoop(updatedTasks, queueState.mode);
  };

  const { handleSyncCollections, handleFetchArticles, handleGenerateDesc } = useCollectionSync({
    collections,
    selectedCollectionId,
    setSelectedCollectionId,
    setLoading,
    setSyncProgress,
    showToast,
    setDescModalData,
  });

  const {
    handleBatchMove,
    handleMoveToTrashSingle,
    handleBatchMoveToTrash,
    handleRestoreSingle,
    handleBatchRestore,
    handlePermanentDeleteSingle,
    handleBatchPermanentDelete,
    handleUndoRecent,
  } = useArticleActions({
    collections,
    filteredArticles,
    selectedIds,
    historyList,
    setHistoryList,
    setSelectedIds,
    setLoading,
    setSyncProgress,
    showToast,
  });

  // 深度分拣新动作：锁定 / 待读清单 / 备注 / 已读 / 收藏夹属性 / 侧边栏追问 / AI 打标方案应用
  const handleToggleKept = async (article: ZhihuArticleItem) => {
    const prevKept = Boolean(article.userKept);
    const prevKeptAt = article.keptAt;
    const nextKept = !prevKept;
    await updateContentSharedFields(article.contentId, {
      userKept: nextKept,
      keptAt: nextKept ? Date.now() : undefined,
    });
    pushUndoEntry({
      scope: 'favorites',
      kind: 'keep',
      summary: `${nextKept ? '锁定保留' : '取消锁定'}「${article.title.slice(0, 12)}」`,
      payload: { contentId: article.contentId, prevKept, prevKeptAt },
    });
    showToast(nextKept ? `📌 已人工锁定「${article.title.slice(0, 14)}」（受防误删保护）` : '已取消人工锁定');
  };

  const handleBatchKeep = async () => {
    const targets = filteredArticles.filter((a) => selectedIds.has(a.id));
    for (const art of targets) {
      await updateContentSharedFields(art.contentId, { userKept: true, keptAt: Date.now() });
    }
    showToast(`📌 已将 ${targets.length} 篇设为人工保留锁定`);
  };

  const handleToggleQueue = async (article: ZhihuArticleItem) => {
    const exists = queueArticleIds.has(article.id);
    if (exists) {
      await db.readingQueue.delete(article.id);
      showToast(`已从待读清单移除「${article.title.slice(0, 14)}」`);
    } else {
      const entry: ReadingQueueItem = {
        id: article.id,
        articleId: article.id,
        contentId: article.contentId,
        title: article.title,
        url: article.url,
        collectionTitle: article.collectionTitle,
        addedAt: Date.now(),
      };
      await db.readingQueue.put(entry);
      showToast(`📚 已加入待读清单「${article.title.slice(0, 14)}」`);
    }
  };

  const handleBatchAddToQueue = async () => {
    const targets = filteredArticles.filter((a) => selectedIds.has(a.id));
    if (targets.length === 0) return;
    const now = Date.now();
    await db.readingQueue.bulkPut(
      targets.map((art, idx) => ({
        id: art.id,
        articleId: art.id,
        contentId: art.contentId,
        title: art.title,
        url: art.url,
        collectionTitle: art.collectionTitle,
        addedAt: now + idx,
      }))
    );
    showToast(`📚 已将 ${targets.length} 篇内容加入底部待读清单`);
  };

  const handleSaveNote = async (article: ZhihuArticleItem, note: string) => {
    await updateContentSharedFields(article.contentId, {
      userNote: note.trim() || undefined,
      userNoteUpdatedAt: Date.now(),
    });
    showToast('📝 个人备注已保存并同步同篇收藏');
  };

  const handleMarkRead = async (article: ZhihuArticleItem) => {
    await updateContentSharedFields(article.contentId, {
      readProgress: 100,
      readCompleted: true,
    });
    showToast('✅ 已标记为已读');
  };

  const handleToggleCollectionIncluded = async (col: ZhihuCollection) => {
    const nextIncluded = col.includedInTriage === false;
    await db.collections.update(col.id, { includedInTriage: nextIncluded });
    showToast(nextIncluded ? `👁️ 已将「${col.title}」重新纳入分拣范围` : `已将「${col.title}」从全部视角中隐藏`);
  };

  const handleDeleteRemoteCollection = async (col: ZhihuCollection) => {
    if (!confirm(`⚠️ 确定删除知乎收藏夹「${col.title}」吗？\n\n本地分析记录与文章快照会被保留并自动归入回收站。`)) {
      return;
    }
    setLoading(true);
    try {
      await deleteCollection(col.id);
      await db.collections.delete(col.id);
      const orphanArticles = await db.articles.where('collectionId').equals(col.id).toArray();
      const trashedAt = Date.now();
      for (const art of orphanArticles) {
        await db.articles.update(art.id, {
          collectionTitle: `${col.title}（已删除）`,
          inTrash: true,
          trashedAt,
          trashReason: 'deleted_collection',
        });
      }
      if (selectedCollectionId === col.id) setSelectedCollectionId('all');
      showToast(`已删除远端收藏夹「${col.title}」`);
    } catch (e: any) {
      alert(`删除收藏夹失败: ${e?.message || '未知错误'}`);
    } finally {
      setLoading(false);
    }
  };

  const handleAskSidepanel = async (article: ZhihuArticleItem) => {
    try {
      await chrome.storage?.local?.set({
        zh_sidepanel_pending_request: {
          kind: 'zhihu',
          url: article.url,
          title: article.title,
          author: article.authorName,
          contentId: article.contentId,
          contentType: article.contentType,
          bodyText: article.fullContent || article.aiSummary || article.title,
          hotComments: article.hotComments ?? [],
          autoSummarize: false,
          createdAt: Date.now(),
        },
      });
      chrome.runtime?.sendMessage?.({ action: 'OPEN_SIDEPANEL' });
      showToast('💬 已推送到 AI 侧边栏上下文');
    } catch (e) {
      console.warn('发送侧边栏上下文失败:', e);
    }
  };

  const handleApplyAiTagPreview = async (changes: AppliedTagChange[]) => {
    const prevSnapshot: Array<{ id: string; tags: string[] }> = [];
    for (const ch of changes) {
      const target = articles.find((a) => a.id === ch.id);
      if (!target) continue;
      prevSnapshot.push({ id: target.id, tags: [...ch.previousTags] });
      await updateContentSharedFields(target.contentId, {
        tags: ch.nextTags,
      });
      await applyAIResult(target.id, { aiClassifiedAt: Date.now() });
    }
    if (prevSnapshot.length > 0) {
      pushUndoEntry({
        scope: 'favorites',
        kind: 'tags',
        summary: `AI 批量调整 ${prevSnapshot.length} 篇标签`,
        payload: { previousTags: prevSnapshot },
      });
    }
    showToast(`✨ 已应用 ${changes.length} 篇结构化标签调整（按 U 可撤销）`);
  };

  const aiTagCandidates = useMemo(() => {
    const base =
      selectedIds.size > 0
        ? filteredArticles.filter((a) => selectedIds.has(a.id))
        : filteredArticles;
    return base.slice(0, 30).map((a) => ({
      id: a.id,
      title: a.title,
      brief: [a.authorName ? `作者:${a.authorName}` : '', a.aiSummary || a.fullContent?.slice(0, 180) || '']
        .filter(Boolean)
        .join(' | '),
      existingTags: a.tags ?? [],
    }));
  }, [filteredArticles, selectedIds]);

  const previewArticle = useMemo(
    () => (previewArticleId ? articles.find((a) => a.id === previewArticleId) ?? null : null),
    [articles, previewArticleId]
  );

  const tagPickerArticle = useMemo(
    () => (tagPickerArticleId ? articles.find((a) => a.id === tagPickerArticleId) ?? null : null),
    [articles, tagPickerArticleId]
  );

  // 全局键盘快捷键（J/K/X/O/Enter/Q/S/T/E/D/U///?）
  useEffect(() => {
    if (viewMode !== 'collections') return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isEditing =
        target &&
        (['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName) || target.isContentEditable);

      if (e.key === 'Escape') {
        if (isShortcutsOpen) {
          setIsShortcutsOpen(false);
          return;
        }
        if (tagPickerArticleId) {
          setTagPickerArticleId(null);
          return;
        }
        if (previewArticleId) {
          setPreviewArticleId(null);
          return;
        }
      }

      if (isEditing || isSettingsOpen || isAutoOrganizeOpen || criteriaModalCol || isCreateColOpen || isTagManageOpen || isAiTagPreviewOpen) {
        return;
      }

      if (e.key === '/') {
        e.preventDefault();
        searchInputRef.current?.focus();
        return;
      }
      if (e.key === '?' || (e.shiftKey && e.key === '/')) {
        e.preventDefault();
        setIsShortcutsOpen((v) => !v);
        return;
      }

      const keyLower = e.key.toLowerCase();
      if (keyLower === 'u') {
        e.preventDefault();
        void handleUndoRecent();
        return;
      }

      if (filteredArticles.length === 0) return;

      const currentIdx = focusedArticleId
        ? filteredArticles.findIndex((a) => a.id === focusedArticleId)
        : -1;

      if (keyLower === 'j') {
        e.preventDefault();
        const nextIdx = Math.min(filteredArticles.length - 1, currentIdx + 1);
        const next = filteredArticles[nextIdx];
        if (next) {
          setFocusedArticleId(next.id);
          document.querySelector(`[data-article-id="${next.id}"]`)?.scrollIntoView({ block: 'nearest' });
        }
        return;
      }
      if (keyLower === 'k') {
        e.preventDefault();
        const prevIdx = currentIdx <= 0 ? 0 : currentIdx - 1;
        const prev = filteredArticles[prevIdx];
        if (prev) {
          setFocusedArticleId(prev.id);
          document.querySelector(`[data-article-id="${prev.id}"]`)?.scrollIntoView({ block: 'nearest' });
        }
        return;
      }

      const focused =
        (focusedArticleId ? filteredArticles.find((a) => a.id === focusedArticleId) : undefined) ??
        filteredArticles[0];
      if (!focused) return;

      if (keyLower === 'x') {
        e.preventDefault();
        const next = new Set(selectedIds);
        if (next.has(focused.id)) next.delete(focused.id);
        else next.add(focused.id);
        setSelectedIds(next);
      } else if (keyLower === 'o' || e.key === 'Enter') {
        e.preventDefault();
        setPreviewArticleId((prev) => (prev === focused.id ? null : focused.id));
      } else if (keyLower === 'q') {
        e.preventDefault();
        void handleAskSidepanel(focused);
      } else if (keyLower === 's' && !isTrashView) {
        e.preventDefault();
        void handleToggleKept(focused);
      } else if (keyLower === 't' && !isTrashView) {
        e.preventDefault();
        setTagPickerArticleId(focused.id);
      } else if (keyLower === 'e' && !isTrashView) {
        e.preventDefault();
        void handleToggleQueue(focused);
      } else if (keyLower === 'd' && !isTrashView) {
        e.preventDefault();
        void handleMoveToTrashSingle(focused);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    viewMode,
    filteredArticles,
    focusedArticleId,
    selectedIds,
    previewArticleId,
    tagPickerArticleId,
    isTrashView,
    isShortcutsOpen,
    isSettingsOpen,
    isAutoOrganizeOpen,
    criteriaModalCol,
    isCreateColOpen,
    isTagManageOpen,
    isAiTagPreviewOpen,
  ]);

  const handleClearLocalCache = async () => {
    if (confirm('确定清空本地缓存的知乎文章和 AI 分析结果吗？（不影响知乎线上的收藏夹）')) {
      await db.articles.clear();
      setSelectedIds(new Set());
    }
  };

  const canUndo = historyList.some((h) => !h.undone) || Boolean(peekUndoEntry('favorites'));

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-slate-50 dark:bg-slate-950 text-slate-800 dark:text-slate-100 transition-colors duration-200">
      <Sidebar
        viewMode={viewMode}
        onChangeViewMode={setViewMode}
        activeArticles={activeArticles}
        trashedArticles={trashedArticles}
        collections={collections}
        selectedCollectionId={selectedCollectionId}
        queueState={queueState}
        isDark={isDark}
        canUndo={canUndo}
        loading={loading}
        sidebarFileInputRef={sidebarFileInputRef}
        onSelectCollection={setSelectedCollectionId}
        onSetDark={setIsDark}
        onOpenSettings={() => setIsSettingsOpen(true)}
        onOpenHistory={() => chrome.runtime?.sendMessage?.({ action: 'OPEN_HISTORY' })}
        onOpenShortcuts={() => setIsShortcutsOpen(true)}
        onOpenAutoOrganize={() => setIsAutoOrganizeOpen(true)}
        onPauseQueue={handlePauseQueue}
        onResumeQueue={handleResumeQueue}
        onClearQueue={handleClearQueue}
        onRetryFailed={handleRetryFailed}
        onSyncCollections={handleSyncCollections}
        onCreateCollection={() => setIsCreateColOpen(true)}
        onDeleteCollection={(col) => void handleDeleteRemoteCollection(col)}
        onToggleCollectionIncluded={(col) => void handleToggleCollectionIncluded(col)}
        onEditCollectionCriteria={(col) => setCriteriaModalCol(col)}
        onFetchArticles={handleFetchArticles}
        onGenerateDesc={handleGenerateDesc}
        onUndoRecent={() => void handleUndoRecent()}
        onExportBackup={handleExportBackup}
        onSidebarFileChange={handleSidebarFileChange}
        onClearLocalCache={handleClearLocalCache}
      />

      {viewMode === 'follows' ? (
        <FollowsView onShowToast={showToast} />
      ) : (
        <div className="flex-1 flex h-full overflow-hidden">
          <div className="flex-1 flex flex-col h-full overflow-hidden min-w-0">
            <FilterBar
              searchInputRef={searchInputRef}
              searchQuery={searchQuery}
              onSearchChange={setSearchQuery}
              filterRating={filterRating}
              onRatingChange={setFilterRating}
              stageFilter={stageFilter}
              onStageChange={setStageFilter}
              sortBy={sortBy}
              onSortChange={handleSortChange}
              currentPool={currentPool}
            />

            {!isTrashView && (
              <TagFilterBar
                availableTags={availableTags}
                tagColorMap={tagColorMap}
                selectedTag={selectedTag}
                onSelectTag={setSelectedTag}
                tagFrequency={tagFrequency}
                onRemoveTag={handleRemoveGlobalTag}
                onClearAll={handleClearAllTags}
                onOpenTagManage={() => setIsTagManageOpen(true)}
                onOpenAiTagging={() => setIsAiTagPreviewOpen(true)}
              />
            )}

            {isTrashView && (
              <div className="px-6 py-2 bg-rose-50 dark:bg-rose-950/30 border-b border-rose-100 dark:border-rose-900/50 flex flex-wrap items-center justify-between gap-2 text-xs text-rose-700 dark:text-rose-300">
                <div className="flex items-center gap-2">
                  <Trash2 className="w-4 h-4 text-rose-500 shrink-0" />
                  <span>
                    <strong>已出分拣范围（回收站）</strong>：尚未从知乎线上取消收藏，可随时恢复或按原因筛选。
                  </span>
                </div>
                <div className="flex items-center gap-1 bg-white/70 dark:bg-slate-900/60 p-0.5 rounded-lg text-[11px]">
                  {(
                    [
                      ['all', '全部'],
                      ['manual', '手动移出'],
                      ['vanished', '知乎端已取消'],
                      ['deleted_collection', '收藏夹已删'],
                    ] as const
                  ).map(([key, label]) => (
                    <button
                      key={key}
                      onClick={() => setTrashReasonFilter(key)}
                      className={`px-2 py-0.5 rounded-md font-medium transition ${
                        trashReasonFilter === key
                          ? 'bg-rose-600 text-white'
                          : 'text-rose-700 dark:text-rose-300 hover:bg-rose-100 dark:hover:bg-rose-950/60'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <BatchActionBar
              selectedIds={selectedIds}
              filteredArticles={filteredArticles}
              syncProgress={syncProgress}
              isTrashView={isTrashView}
              loading={loading}
              collections={collections}
              onToggleSelectAll={handleToggleSelectAll}
              onBatchAI={handleBatchAI}
              onBatchMove={handleBatchMove}
              onBatchMoveToTrash={handleBatchMoveToTrash}
              onBatchRestore={handleBatchRestore}
              onBatchPermanentDelete={handleBatchPermanentDelete}
              onBatchKeep={() => void handleBatchKeep()}
              onBatchAddToQueue={() => void handleBatchAddToQueue()}
              onBatchAiTagPreview={() => setIsAiTagPreviewOpen(true)}
            />

            <ArticleList
              filteredArticles={filteredArticles}
              collections={collections}
              selectedIds={selectedIds}
              focusedId={focusedArticleId ?? undefined}
              queueArticleIds={queueArticleIds}
              tagColorMap={tagColorMap}
              isTrashView={isTrashView}
              currentArticleId={queueState.currentArticleId}
              selectedTag={selectedTag}
              onSelectIds={setSelectedIds}
              onSelectArticle={handleSelectWithShift}
              onSelectTag={setSelectedTag}
              onQuickRead={(article) => handleAnalyzeSingle(article, 'quick')}
              onCategorize={(article) => handleAnalyzeSingle(article, 'categorize')}
              onDeepRead={(article) => handleAnalyzeSingle(article, 'deep')}
              onMoveToTrash={handleMoveToTrashSingle}
              onRestore={handleRestoreSingle}
              onPermanentDelete={handlePermanentDeleteSingle}
              onPreview={(art) => setPreviewArticleId((prev) => (prev === art.id ? null : art.id))}
              onToggleKept={handleToggleKept}
              onToggleQueue={handleToggleQueue}
              onOpenTagPicker={(art) => setTagPickerArticleId(art.id)}
              onAskSidepanel={(art) => void handleAskSidepanel(art)}
            />
          </div>

          <SplitPreviewPane
            article={previewArticle}
            inReadingQueue={previewArticle ? queueArticleIds.has(previewArticle.id) : false}
            tagColorMap={tagColorMap}
            onClose={() => setPreviewArticleId(null)}
            onToggleKept={handleToggleKept}
            onToggleQueue={handleToggleQueue}
            onSaveNote={handleSaveNote}
            onMarkRead={handleMarkRead}
            onOpenTagPicker={(art) => setTagPickerArticleId(art.id)}
            onAskSidepanel={(art) => void handleAskSidepanel(art)}
            onAnalyze={(art, mode) => handleAnalyzeSingle(art, mode)}
          />
        </div>
      )}

      <ReadingQueueDrawer
        items={readingQueue}
        onPreview={(item) => {
          setViewMode('collections');
          setPreviewArticleId(item.articleId);
        }}
        onRemove={async (id) => {
          await db.readingQueue.delete(id);
        }}
        onClearAll={async () => {
          await db.readingQueue.clear();
        }}
      />

      {toastMsg && (
        <div className="fixed bottom-6 right-6 z-50 flex items-center gap-3 px-4 py-2.5 rounded-2xl bg-slate-900/90 dark:bg-white/90 text-white dark:text-slate-900 text-xs font-medium shadow-2xl backdrop-blur-md animate-fade-in">
          <span>{toastMsg.text}</span>
          {canUndo && (
            <button
              onClick={() => void handleUndoRecent()}
              className="flex items-center gap-1 px-2.5 py-1 rounded-xl bg-blue-600 text-white text-xs hover:bg-blue-500 font-semibold"
            >
              <Undo2 className="w-3 h-3" />
              <span>撤销</span>
            </button>
          )}
        </div>
      )}

      <AIQueueBar
        queueState={queueState}
        onPause={handlePauseQueue}
        onResume={handleResumeQueue}
        onClear={handleClearQueue}
        onRetryFailed={handleRetryFailed}
        onOpenSettings={() => setIsSettingsOpen(true)}
      />

      <SettingsModal
        isOpen={isSettingsOpen}
        onClose={() => setIsSettingsOpen(false)}
        onDataImported={() => {
          void handleSyncCollections();
        }}
      />

      <AutoOrganizeModal
        isOpen={isAutoOrganizeOpen}
        onClose={() => setIsAutoOrganizeOpen(false)}
        collections={collections}
        onComplete={async () => {
          await handleSyncCollections();
        }}
      />

      <DescriptionModal
        isOpen={descModalData.isOpen}
        collectionId={descModalData.colId}
        collectionTitle={descModalData.colTitle}
        initialDescription={descModalData.desc}
        onClose={() => setDescModalData({ ...descModalData, isOpen: false })}
        onSaved={async (newDesc) => {
          await db.collections.update(descModalData.colId, { description: newDesc });
        }}
      />

      <CollectionCriteriaModal
        collection={criteriaModalCol}
        onClose={() => setCriteriaModalCol(null)}
        onSaved={(updated) => showToast(`✅ 已更新「${updated.title}」的设置与判断标准`)}
      />

      <CreateCollectionModal
        isOpen={isCreateColOpen}
        onClose={() => setIsCreateColOpen(false)}
        onCreated={(col) => {
          setSelectedCollectionId(col.id);
          showToast(`✅ 已在知乎新建收藏夹「${col.title}」`);
        }}
      />

      <TagManageModal
        isOpen={isTagManageOpen}
        scope={currentTagScope}
        title={selectedCollectionId === 'all' ? '全局内容标签管理' : '当前收藏夹标签管理'}
        unitLabel="篇"
        tags={scopedTagDefs}
        usageCounts={tagFrequency}
        onChanged={() => {}}
        onClose={() => setIsTagManageOpen(false)}
      />

      <AITagPreviewModal
        isOpen={isAiTagPreviewOpen}
        scope={currentTagScope}
        unitLabel="内容"
        candidates={aiTagCandidates}
        availableTags={scopedTagDefs}
        onApply={handleApplyAiTagPreview}
        onClose={() => setIsAiTagPreviewOpen(false)}
      />

      <ShortcutsHelpModal isOpen={isShortcutsOpen} onClose={() => setIsShortcutsOpen(false)} />

      {tagPickerArticle && (
        <div
          onClick={() => setTagPickerArticleId(null)}
          className="fixed inset-0 z-50 bg-slate-950/30 flex items-center justify-center p-4"
        >
          <div onClick={(e) => e.stopPropagation()}>
            <TagPickerPopover
              isOpen={true}
              title={`为「${tagPickerArticle.title.slice(0, 18)}」设置标签`}
              scope={currentTagScope}
              availableTags={scopedTagDefs}
              selectedTags={tagPickerArticle.tags ?? []}
              onToggleTag={async (tagName) => {
                const clean = normalizeTagName(tagName);
                const cur = tagPickerArticle.tags ?? [];
                const nextTags = cur.includes(clean)
                  ? cur.filter((t) => t !== clean)
                  : [...cur, clean];
                await updateContentSharedFields(tagPickerArticle.contentId, { tags: nextTags });
              }}
              onClose={() => setTagPickerArticleId(null)}
            />
          </div>
        </div>
      )}
    </div>
  );
};
