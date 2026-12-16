import React from 'react';
import {
  Search,
  Clock,
  CheckCircle2,
  XCircle,
  HelpCircle,
  Tag,
  AlertTriangle,
  ArrowUpDown,
  Pin,
} from 'lucide-react';
import type { ZhihuArticleItem } from '../db';

export type RatingFilter =
  | 'all'
  | 'untriaged'
  | 'keep'
  | 'discard'
  | 'review'
  | 'uncategorized'
  | 'kept'
  | 'invalid';

export type StageFilter = 'all' | 'unprocessed' | 'quick' | 'categorized' | 'deep';
export type ArticleSortBy = 'default' | 'voteup' | 'comments' | 'words' | 'updated' | 'random';

interface FilterBarProps {
  searchInputRef?: React.RefObject<HTMLInputElement | null>;
  searchQuery: string;
  onSearchChange: (value: string) => void;
  filterRating: RatingFilter;
  onRatingChange: (value: RatingFilter) => void;
  stageFilter: StageFilter;
  onStageChange: (value: StageFilter) => void;
  sortBy: ArticleSortBy;
  onSortChange: (value: ArticleSortBy) => void;
  currentPool: readonly ZhihuArticleItem[];
}

export const FilterBar: React.FC<FilterBarProps> = ({
  searchInputRef,
  searchQuery,
  onSearchChange,
  filterRating,
  onRatingChange,
  stageFilter,
  onStageChange,
  sortBy,
  onSortChange,
  currentPool,
}) => (
  <div className="glass-panel shrink-0 border-b border-slate-200/80 dark:border-slate-800 px-6 py-3 space-y-2.5">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="relative flex-1 min-w-[220px] max-w-md">
        <Search className="w-4 h-4 absolute left-3 top-2 text-slate-400 dark:text-slate-500" />
        <input
          ref={searchInputRef}
          type="text"
          value={searchQuery}
          onChange={(e) => onSearchChange(e.target.value)}
          placeholder="搜索标题、作者、AI观点、备注、标签... (按 / 聚焦)"
          className="w-full pl-9 pr-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 bg-white/80 dark:bg-slate-900/80 text-xs text-slate-800 dark:text-slate-100"
        />
      </div>

      {/* 阶段状态页签 + 排序选择器 */}
      <div className="flex items-center gap-2 flex-wrap text-xs">
        <div className="flex items-center gap-1 bg-slate-100/80 dark:bg-slate-900/80 p-1 rounded-xl">
          {(
            [
              ['all', '全阶段'],
              ['unprocessed', '未分析'],
              ['quick', '粗看完成'],
              ['categorized', '分类完成'],
              ['deep', '精读完成'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              onClick={() => onStageChange(key)}
              className={`px-2 py-0.5 rounded-lg text-[11px] font-medium transition ${
                stageFilter === key
                  ? 'bg-white dark:bg-slate-800 text-blue-600 dark:text-blue-400 shadow-xs'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1 px-2 py-1 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[11px]">
          <ArrowUpDown className="w-3 h-3 text-slate-400" />
          <select
            value={sortBy}
            onChange={(e) => onSortChange(e.target.value as ArticleSortBy)}
            className="bg-transparent text-slate-700 dark:text-slate-200 focus:outline-none cursor-pointer"
            title="排序方式"
          >
            <option value="default">默认收录序</option>
            <option value="voteup">按赞同数降序</option>
            <option value="comments">按评论数降序</option>
            <option value="words">按正文字数降序</option>
            <option value="updated">按更新时间降序</option>
            <option value="random">随机重排</option>
          </select>
        </div>
      </div>
    </div>

    {/* 评级药丸标签 */}
    <div className="flex items-center gap-1.5 bg-slate-100/80 dark:bg-slate-900/80 p-1 rounded-xl text-xs flex-wrap">
      <button
        onClick={() => onRatingChange('all')}
        className={`px-2.5 py-1 rounded-lg font-medium transition ${
          filterRating === 'all'
            ? 'bg-white dark:bg-slate-800 shadow-sm text-slate-900 dark:text-slate-100'
            : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
        }`}
      >
        全部 ({currentPool.length})
      </button>
      <button
        onClick={() => onRatingChange('untriaged')}
        className={`flex items-center gap-1 px-2.5 py-1 rounded-lg font-medium transition ${
          filterRating === 'untriaged'
            ? 'bg-blue-600 text-white shadow-sm'
            : 'text-slate-500 dark:text-slate-400 hover:text-blue-600'
        }`}
      >
        <Clock className="w-3 h-3" />
        待粗读 ({currentPool.filter((a) => !a.aiTriageRating && !a.isDeletedOrInvalid).length})
      </button>
      <button
        onClick={() => onRatingChange('keep')}
        className={`flex items-center gap-1 px-2.5 py-1 rounded-lg font-medium transition ${
          filterRating === 'keep' ? 'bg-emerald-500 text-white shadow-sm' : 'text-slate-500 dark:text-slate-400 hover:text-emerald-600'
        }`}
      >
        <CheckCircle2 className="w-3 h-3" />
        值得留 ({currentPool.filter((a) => a.aiTriageRating === 'keep').length})
      </button>
      <button
        onClick={() => onRatingChange('discard')}
        className={`flex items-center gap-1 px-2.5 py-1 rounded-lg font-medium transition ${
          filterRating === 'discard' ? 'bg-rose-500 text-white shadow-sm' : 'text-slate-500 dark:text-slate-400 hover:text-rose-600'
        }`}
      >
        <XCircle className="w-3 h-3" />
        可清理 ({currentPool.filter((a) => a.aiTriageRating === 'discard').length})
      </button>
      <button
        onClick={() => onRatingChange('review')}
        className={`flex items-center gap-1 px-2.5 py-1 rounded-lg font-medium transition ${
          filterRating === 'review' ? 'bg-amber-500 text-white shadow-sm' : 'text-slate-500 dark:text-slate-400 hover:text-amber-600'
        }`}
      >
        <HelpCircle className="w-3 h-3" />
        不确定 ({currentPool.filter((a) => a.aiTriageRating === 'review').length})
      </button>
      <button
        onClick={() => onRatingChange('uncategorized')}
        className={`flex items-center gap-1 px-2.5 py-1 rounded-lg font-medium transition ${
          filterRating === 'uncategorized'
            ? 'bg-indigo-600 text-white shadow-sm'
            : 'text-slate-500 dark:text-slate-400 hover:text-indigo-600'
        }`}
      >
        <Tag className="w-3 h-3" />
        未打标 ({currentPool.filter((a) => (!a.tags || a.tags.length === 0) && !a.isDeletedOrInvalid).length})
      </button>
      <button
        onClick={() => onRatingChange('kept')}
        className={`flex items-center gap-1 px-2.5 py-1 rounded-lg font-medium transition ${
          filterRating === 'kept' ? 'bg-amber-600 text-white shadow-sm' : 'text-slate-500 dark:text-slate-400 hover:text-amber-600'
        }`}
      >
        <Pin className="w-3 h-3" />
        已锁定 ({currentPool.filter((a) => a.userKept).length})
      </button>
      <button
        onClick={() => onRatingChange('invalid')}
        className={`flex items-center gap-1 px-2.5 py-1 rounded-lg font-medium transition ${
          filterRating === 'invalid' ? 'bg-red-500 text-white shadow-sm' : 'text-slate-500 dark:text-slate-400 hover:text-red-600'
        }`}
      >
        <AlertTriangle className="w-3 h-3" />
        已失效 ({currentPool.filter((a) => a.isDeletedOrInvalid).length})
      </button>
    </div>
  </div>
);
