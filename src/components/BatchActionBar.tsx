import React, { useState } from 'react';
import {
  CheckSquare,
  Square,
  Sparkles,
  Tag,
  BookOpen,
  Trash2,
  RotateCcw,
  Pin,
  ListPlus,
  Download,
  ChevronDown,
} from 'lucide-react';
import type { ZhihuArticleItem, ZhihuCollection } from '../db';
import { formatArticlesToCsv, downloadCsvFile } from '../services/csvExport';
import { downloadArticlesDigestMarkdown, downloadArticlesZip } from '../services/exporter';

type AIMode = 'quick' | 'categorize' | 'deep';

interface BatchActionBarProps {
  selectedIds: Set<string>;
  filteredArticles: readonly ZhihuArticleItem[];
  syncProgress: string;
  isTrashView: boolean;
  loading: boolean;
  collections: readonly ZhihuCollection[];
  onToggleSelectAll: () => void;
  onBatchAI: (mode: AIMode) => void;
  onBatchMove: (targetColId: string) => void;
  onBatchMoveToTrash: () => void;
  onBatchRestore: () => void;
  onBatchPermanentDelete: () => void;
  onBatchKeep?: () => void;
  onBatchAddToQueue?: () => void;
  onBatchAiTagPreview?: () => void;
}

export const BatchActionBar: React.FC<BatchActionBarProps> = (props) => {
  const {
    selectedIds,
    filteredArticles,
    syncProgress,
    isTrashView,
    loading,
    collections,
    onToggleSelectAll,
    onBatchAI,
    onBatchMove,
    onBatchMoveToTrash,
    onBatchRestore,
    onBatchPermanentDelete,
    onBatchKeep,
    onBatchAddToQueue,
    onBatchAiTagPreview,
  } = props;

  const [showExportMenu, setShowExportMenu] = useState(false);
  const exportScope =
    selectedIds.size > 0
      ? filteredArticles.filter((a) => selectedIds.has(a.id))
      : filteredArticles;

  return (
    <div className="px-6 py-2.5 bg-slate-100/40 dark:bg-slate-900/40 border-b border-slate-200/50 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs">
      <div className="flex items-center gap-3">
        <button
          onClick={onToggleSelectAll}
          className="flex items-center gap-1.5 font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100"
        >
          {selectedIds.size === filteredArticles.length && filteredArticles.length > 0 ? (
            <CheckSquare className="w-4 h-4 text-blue-600 dark:text-blue-400" />
          ) : (
            <Square className="w-4 h-4 text-slate-400 dark:text-slate-600" />
          )}
          <span>
            已选 {selectedIds.size} / {filteredArticles.length} 项
          </span>
        </button>
        {syncProgress && (
          <span className="text-blue-600 dark:text-blue-400 animate-pulse font-medium">
            {syncProgress}
          </span>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        {selectedIds.size > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 animate-fade-in">
            {!isTrashView ? (
              <>
                <button
                  onClick={() => onBatchAI('quick')}
                  disabled={loading}
                  className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-blue-900/60 font-medium transition"
                  title="【阶段1·初筛】正文限前3000字，评级分拣(留/删/疑)"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  1. 粗读
                </button>

                <button
                  onClick={() => onBatchAI('categorize')}
                  disabled={loading}
                  className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-900/60 font-medium transition"
                  title="【阶段2·分类】归档推荐与规范打标"
                >
                  <Tag className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                  2. 分类
                </button>

                <button
                  onClick={() => onBatchAI('deep')}
                  disabled={loading}
                  className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 font-medium transition"
                  title="【阶段3·精读】全文解析 + 热评Top 5"
                >
                  <BookOpen className="w-3.5 h-3.5 text-indigo-500" />
                  3. 精读
                </button>

                {onBatchAiTagPreview && (
                  <button
                    onClick={onBatchAiTagPreview}
                    disabled={loading}
                    className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-purple-50 dark:bg-purple-950/60 text-purple-700 dark:text-purple-300 hover:bg-purple-100 font-medium transition"
                    title="调用 AI 生成结构化标签改动预览方案，确认后再写入"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    AI打标预览
                  </button>
                )}

                {onBatchKeep && (
                  <button
                    onClick={onBatchKeep}
                    className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-amber-100/70 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 hover:bg-amber-200/70 font-medium transition"
                    title="人工锁定选中条目，防止批量清理误移出"
                  >
                    <Pin className="w-3.5 h-3.5" />
                    锁定
                  </button>
                )}

                {onBatchAddToQueue && (
                  <button
                    onClick={onBatchAddToQueue}
                    className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-slate-200/70 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-300/70 font-medium transition"
                    title="批量加入底部跨收藏夹待读清单"
                  >
                    <ListPlus className="w-3.5 h-3.5" />
                    待读
                  </button>
                )}

                <select
                  onChange={(e) => {
                    if (e.target.value) {
                      onBatchMove(e.target.value);
                      e.target.value = '';
                    }
                  }}
                  defaultValue=""
                  className="px-2.5 py-1.5 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-medium focus:outline-none"
                >
                  <option value="" disabled>
                    移动到收藏夹...
                  </option>
                  {collections.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.title}
                    </option>
                  ))}
                </select>

                <button
                  onClick={onBatchMoveToTrash}
                  disabled={loading}
                  className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-rose-50 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400 hover:bg-rose-100 dark:hover:bg-rose-900/60 font-medium transition"
                  title="移出分拣范围放入回收站（已锁定条目自动受保护）"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  移出
                </button>
              </>
            ) : (
              <>
                <button
                  onClick={onBatchRestore}
                  disabled={loading}
                  className="flex items-center gap-1 px-3 py-1.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 font-medium transition"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  批量恢复回分拣台
                </button>

                <button
                  onClick={onBatchPermanentDelete}
                  disabled={loading}
                  className="flex items-center gap-1 px-3 py-1.5 rounded-xl bg-red-600 text-white hover:bg-red-700 font-medium transition shadow-sm"
                  title="彻底从知乎线上取消收藏并从本地彻底删除"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  彻底从知乎删除
                </button>
              </>
            )}
          </div>
        )}

        {/* 导出下拉（支持 CSV / 一篇摘要 / 批量 ZIP） */}
        {exportScope.length > 0 && (
          <div className="relative">
            <button
              onClick={() => setShowExportMenu((v) => !v)}
              className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-blue-400 font-medium transition"
              title="将当前选中或全部筛选结果导出为 CSV / Markdown 摘要 / ZIP 包"
            >
              <Download className="w-3.5 h-3.5 text-blue-500" />
              <span>导出 ({exportScope.length})</span>
              <ChevronDown className="w-3 h-3 opacity-60" />
            </button>

            {showExportMenu && (
              <div className="absolute right-0 top-full mt-1 w-44 rounded-2xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 shadow-xl py-1 z-30">
                <button
                  onClick={() => {
                    setShowExportMenu(false);
                    downloadCsvFile(
                      `zhihuflow-articles-${new Date().toISOString().slice(0, 10)}.csv`,
                      formatArticlesToCsv(exportScope)
                    );
                  }}
                  className="w-full text-left px-3 py-1.5 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200"
                >
                  📊 导出 CSV 表格
                </button>
                <button
                  onClick={() => {
                    setShowExportMenu(false);
                    downloadArticlesDigestMarkdown(exportScope);
                  }}
                  className="w-full text-left px-3 py-1.5 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200"
                >
                  📄 合并为一篇摘要 .md
                </button>
                <button
                  onClick={() => {
                    setShowExportMenu(false);
                    downloadArticlesZip(exportScope);
                  }}
                  className="w-full text-left px-3 py-1.5 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200"
                >
                  📦 逐篇打包 .zip (Obsidian)
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
