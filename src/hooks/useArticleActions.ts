import React from 'react';
import { db, updateContentSharedFields } from '../db';
import type { ZhihuArticleItem, ZhihuCollection } from '../db';
import { moveArticleBetweenCollections, removeArticleFromCollection } from '../services/zhihuApi';
import { popUndoEntry, pushUndoEntry } from '../services/undoJournal';

export interface HistoryRecord {
  article: ZhihuArticleItem;
  fromCollectionId: string;
  toCollectionId?: string;
  action: 'move' | 'delete' | 'trash';
  undone?: boolean;
}

interface UseArticleActionsArgs {
  collections: readonly ZhihuCollection[];
  filteredArticles: readonly ZhihuArticleItem[];
  selectedIds: Set<string>;
  historyList: HistoryRecord[];
  setHistoryList: React.Dispatch<React.SetStateAction<HistoryRecord[]>>;
  setSelectedIds: (ids: Set<string>) => void;
  setLoading: (v: boolean) => void;
  setSyncProgress: (v: string) => void;
  showToast: (text: string) => void;
}

export function useArticleActions(args: UseArticleActionsArgs) {
  const { collections, filteredArticles, selectedIds, historyList, setHistoryList, setSelectedIds, setLoading, setSyncProgress, showToast } = args;

// 批量移动 (记录历史用于撤销)
const handleBatchMove = async (targetColId: string) => {
  const targetCol = collections.find((c) => c.id === targetColId);
  if (!targetCol) return;

  const targets = filteredArticles.filter((a) => selectedIds.has(a.id) && !a.isDeletedOrInvalid);
  if (targets.length === 0) return;

  if (!confirm(`确定将选中的 ${targets.length} 篇内容移动到「${targetCol.title}」吗？`)) return;

  setLoading(true);
  let count = 0;
  const newRecords: HistoryRecord[] = [];

  for (const item of targets) {
    setSyncProgress(`正在移动 (${++count}/${targets.length})...`);
    try {
      await moveArticleBetweenCollections(item.contentId, item.contentType, item.collectionId, targetColId);
      await db.articles.delete(item.id);
      newRecords.push({
        article: item,
        fromCollectionId: item.collectionId,
        toCollectionId: targetColId,
        action: 'move',
      });
    } catch (err) {
      console.error(err);
    }
  }
  if (newRecords.length > 0) {
    pushUndoEntry({
      scope: 'favorites',
      kind: 'move',
      summary: `移动 ${newRecords.length} 篇内容至「${targetCol.title}」`,
      payload: { records: newRecords },
    });
  }
  setHistoryList((prev) => [...newRecords, ...prev].slice(0, 50));
  setSelectedIds(new Set());
  setLoading(false);
  setSyncProgress('');
};

// 单篇移出分拣范围 (放入回收站，不直接删除知乎线上)
const handleMoveToTrashSingle = async (article: ZhihuArticleItem) => {
  if (article.userKept) {
    showToast('📌 该内容已设为「人工保留锁定」，请先解锁 (S) 再移出分拣范围');
    return;
  }
  await db.articles.update(article.id, {
    inTrash: true,
    trashedAt: Date.now(),
    trashReason: 'manual',
  });
  const record: HistoryRecord = {
    article,
    fromCollectionId: article.collectionId,
    action: 'trash',
  };
  pushUndoEntry({
    scope: 'favorites',
    kind: 'trash',
    summary: `移出「${article.title.slice(0, 14)}...」`,
    payload: { records: [record] },
  });
  setHistoryList((prev) => [record, ...prev].slice(0, 50));
  showToast(`已将「${article.title.slice(0, 14)}...」移出分拣范围 (按 U 撤销)`);
};

// 批量移出分拣范围 (放入回收站；自动保护人工锁定条目)
const handleBatchMoveToTrash = async () => {
  const candidates = filteredArticles.filter((a) => selectedIds.has(a.id));
  const keptProtected = candidates.filter((a) => a.userKept);
  const targets = candidates.filter((a) => !a.userKept);
  if (targets.length === 0) {
    if (keptProtected.length > 0) {
      showToast(`📌 所选 ${keptProtected.length} 篇均已开启「人工保留锁定」，已跳过移出`);
    }
    return;
  }

  const newRecords: HistoryRecord[] = [];
  const trashedAt = Date.now();
  for (const item of targets) {
    await db.articles.update(item.id, { inTrash: true, trashedAt, trashReason: 'manual' });
    newRecords.push({
      article: item,
      fromCollectionId: item.collectionId,
      action: 'trash',
    });
  }

  pushUndoEntry({
    scope: 'favorites',
    kind: 'trash',
    summary: `批量移出 ${targets.length} 篇内容`,
    payload: { records: newRecords },
  });
  setHistoryList((prev) => [...newRecords, ...prev].slice(0, 50));
  setSelectedIds(new Set());
  const skipHint = keptProtected.length > 0 ? `（已跳过 ${keptProtected.length} 篇人工锁定条目）` : '';
  showToast(`已将选中的 ${targets.length} 篇内容放入回收站${skipHint}，按 U 撤销`);
};

// 单篇从回收站恢复
const handleRestoreSingle = async (article: ZhihuArticleItem) => {
  await db.articles.update(article.id, { inTrash: false, trashReason: undefined });
  showToast(`已将「${article.title.slice(0, 14)}...」恢复至分拣台`);
};

// 批量从回收站恢复
const handleBatchRestore = async () => {
  const targets = filteredArticles.filter((a) => selectedIds.has(a.id));
  if (targets.length === 0) return;

  for (const item of targets) {
    await db.articles.update(item.id, { inTrash: false, trashReason: undefined });
  }
  setSelectedIds(new Set());
  showToast(`已将 ${targets.length} 篇内容恢复至分拣台`);
};

// 单篇彻底从知乎线上取消收藏
const handlePermanentDeleteSingle = async (article: ZhihuArticleItem) => {
  if (article.userKept) {
    showToast('📌 该内容已设为「人工保留锁定」，请先解锁后再执行彻底删除');
    return;
  }
  if (!confirm(`⚠️ 确定要彻底从知乎线上取消收藏「${article.title}」吗？此操作不可逆！`)) return;

  setLoading(true);
  try {
    if (!article.isDeletedOrInvalid) {
      await removeArticleFromCollection(article.contentId, article.contentType, article.collectionId);
    }
    await db.articles.delete(article.id);
    showToast(`已从知乎线上彻底取消收藏`);
  } catch (e: any) {
    alert(`彻底删除失败: ${e.message}`);
  } finally {
    setLoading(false);
  }
};

// 批量彻底从知乎线上删除 (清空选中回收站)
const handleBatchPermanentDelete = async () => {
  const rawTargets = filteredArticles.filter((a) => selectedIds.has(a.id));
  const keptCount = rawTargets.filter((a) => a.userKept).length;
  const targets = rawTargets.filter((a) => !a.userKept);
  if (targets.length === 0) {
    if (keptCount > 0) showToast(`📌 所选 ${keptCount} 篇均已人工锁定，未删除`);
    return;
  }

  if (!confirm(`⚠️ 危险警告：确定将选中的 ${targets.length} 条内容彻底从知乎线上取消收藏吗？此操作将在线上删除！`)) return;

  setLoading(true);
  let count = 0;
  for (const item of targets) {
    setSyncProgress(`正在从知乎线上彻底删除 (${++count}/${targets.length})...`);
    try {
      if (!item.isDeletedOrInvalid) {
        await removeArticleFromCollection(item.contentId, item.contentType, item.collectionId);
      }
      await db.articles.delete(item.id);
    } catch (err) {
      console.error(err);
    }
  }
  setSelectedIds(new Set());
  setLoading(false);
  setSyncProgress('');
  showToast(`已成功从知乎线上彻底删除 ${count} 条内容！`);
};

// 一键撤销最近的操作 (优先从持久化 undoJournal 取最新记录，支持跨刷新恢复)
const handleUndoRecent = async () => {
  const journalEntry = popUndoEntry('favorites');
  if (journalEntry) {
    setLoading(true);
    try {
      const payload = journalEntry.payload as Record<string, unknown>;
      if (journalEntry.kind === 'trash' && Array.isArray(payload.records)) {
        for (const rec of payload.records as HistoryRecord[]) {
          await db.articles.update(rec.article.id, { inTrash: false, trashReason: undefined });
        }
        showToast(`✅ 已撤销：${journalEntry.summary}`);
        return;
      }
      if (journalEntry.kind === 'move' && Array.isArray(payload.records)) {
        for (const rec of payload.records as HistoryRecord[]) {
          if (!rec.toCollectionId) continue;
          setSyncProgress(`正在撤销移动:「${rec.article.title.slice(0, 15)}...」`);
          await moveArticleBetweenCollections(
            rec.article.contentId,
            rec.article.contentType,
            rec.toCollectionId,
            rec.fromCollectionId
          );
          await db.articles.put(rec.article);
        }
        showToast(`✅ 已撤销：${journalEntry.summary}`);
        return;
      }
      if (journalEntry.kind === 'keep' && typeof payload.contentId === 'string') {
        await updateContentSharedFields(payload.contentId, {
          userKept: Boolean(payload.prevKept),
          keptAt: typeof payload.prevKeptAt === 'number' ? payload.prevKeptAt : undefined,
        });
        showToast(`✅ 已撤销：${journalEntry.summary}`);
        return;
      }
      if (journalEntry.kind === 'tags' && Array.isArray(payload.previousTags)) {
        for (const item of payload.previousTags as Array<{ id: string; tags: string[] }>) {
          await db.articles.update(item.id, { tags: item.tags });
        }
        showToast(`✅ 已撤销：${journalEntry.summary}`);
        return;
      }
    } catch (e: any) {
      alert(`撤销失败: ${e.message}`);
    } finally {
      setLoading(false);
      setSyncProgress('');
    }
  }

  const lastActive = historyList.find((h) => !h.undone);
  if (!lastActive) return;

  setLoading(true);
  try {
    if (lastActive.action === 'trash') {
      await db.articles.update(lastActive.article.id, { inTrash: false, trashReason: undefined });
      lastActive.undone = true;
      setHistoryList([...historyList]);
      showToast(`已撤销！「${lastActive.article.title.slice(0, 14)}...」已恢复至分拣台`);
    } else if (lastActive.action === 'move' && lastActive.toCollectionId) {
      setSyncProgress(`正在撤销移动:「${lastActive.article.title.slice(0, 15)}...」`);
      await moveArticleBetweenCollections(
        lastActive.article.contentId,
        lastActive.article.contentType,
        lastActive.toCollectionId,
        lastActive.fromCollectionId
      );
      await db.articles.put(lastActive.article);
      lastActive.undone = true;
      setHistoryList([...historyList]);
      showToast(`已撤销移动！「${lastActive.article.title.slice(0, 14)}...」已移回原收藏夹`);
    }
  } catch (e: any) {
    alert(`撤销失败: ${e.message}`);
  } finally {
    setLoading(false);
    setSyncProgress('');
  }
};

  return {
    handleBatchMove,
    handleMoveToTrashSingle,
    handleBatchMoveToTrash,
    handleRestoreSingle,
    handleBatchRestore,
    handlePermanentDeleteSingle,
    handleBatchPermanentDelete,
    handleUndoRecent,
  };
}
