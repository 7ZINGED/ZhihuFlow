import React from 'react';
import { Trash2, FolderOpen } from 'lucide-react';
import { ArticleCard } from './ArticleCard';
import { db, updateContentSharedFields } from '../db';
import type { ZhihuArticleItem, ZhihuCollection } from '../db';
import { moveArticleBetweenCollections } from '../services/zhihuApi';

interface ArticleListProps {
  filteredArticles: readonly ZhihuArticleItem[];
  collections: ZhihuCollection[];
  selectedIds: Set<string>;
  focusedId?: string;
  queueArticleIds?: Set<string>;
  tagColorMap?: Map<string, string>;
  isTrashView: boolean;
  currentArticleId?: string;
  selectedTag: string;
  onSelectIds: (ids: Set<string>) => void;
  onSelectArticle?: (articleId: string, selected: boolean, shiftKey?: boolean) => void;
  onSelectTag: (tag: string) => void;
  onQuickRead: (article: ZhihuArticleItem) => Promise<void>;
  onCategorize: (article: ZhihuArticleItem) => Promise<void>;
  onDeepRead: (article: ZhihuArticleItem) => Promise<void>;
  onMoveToTrash: (article: ZhihuArticleItem) => void;
  onRestore: (article: ZhihuArticleItem) => void;
  onPermanentDelete: (article: ZhihuArticleItem) => void;
  onPreview?: (article: ZhihuArticleItem) => void;
  onToggleKept?: (article: ZhihuArticleItem) => Promise<void>;
  onToggleQueue?: (article: ZhihuArticleItem) => Promise<void>;
  onOpenTagPicker?: (article: ZhihuArticleItem) => void;
  onAskSidepanel?: (article: ZhihuArticleItem) => void;
}

export const ArticleList: React.FC<ArticleListProps> = (props) => {
  const {
    filteredArticles,
    collections,
    selectedIds,
    focusedId,
    queueArticleIds,
    tagColorMap,
    isTrashView,
    currentArticleId,
    selectedTag,
    onSelectIds,
    onSelectArticle,
    onSelectTag,
    onQuickRead,
    onCategorize,
    onDeepRead,
    onMoveToTrash,
    onRestore,
    onPermanentDelete,
    onPreview,
    onToggleKept,
    onToggleQueue,
    onOpenTagPicker,
    onAskSidepanel,
  } = props;
  return (
    <div className="flex-1 overflow-y-auto p-6">
      {filteredArticles.length === 0 ? (
        <div className="h-full flex flex-col items-center justify-center text-slate-400 dark:text-slate-600 space-y-3">
          <div className="w-16 h-16 rounded-3xl bg-slate-100 dark:bg-slate-900 flex items-center justify-center text-slate-300 dark:text-slate-700">
            {isTrashView ? <Trash2 className="w-8 h-8" /> : <FolderOpen className="w-8 h-8" />}
          </div>
          <p className="text-sm">
            {isTrashView
              ? '回收站为空，移出分拣范围的内容会在此暂存'
              : '暂无内容，请在左侧收藏夹点击刷新拉取或调整筛选条件'}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredArticles.map((article) => (
            <ArticleCard
              key={article.id}
              article={article}
              collections={collections}
              isSelected={selectedIds.has(article.id)}
              isFocused={focusedId === article.id}
              inReadingQueue={queueArticleIds?.has(article.id)}
              tagColorMap={tagColorMap}
              isTrashView={isTrashView}
              isQueueProcessing={currentArticleId === article.id}
              onSelect={(sel, shiftKey) => {
                if (onSelectArticle) {
                  onSelectArticle(article.id, sel, shiftKey);
                } else {
                  const next = new Set(selectedIds);
                  sel ? next.add(article.id) : next.delete(article.id);
                  onSelectIds(next);
                }
              }}
              onQuickRead={() => onQuickRead(article)}
              onCategorize={() => onCategorize(article)}
              onDeepRead={() => onDeepRead(article)}
              onMove={async (targetColId) => {
                await moveArticleBetweenCollections(
                  article.contentId,
                  article.contentType,
                  article.collectionId,
                  targetColId
                );
                await db.articles.delete(article.id);
              }}
              onRemove={async () => {
                onMoveToTrash(article);
              }}
              onRestore={async () => {
                onRestore(article);
              }}
              onPermanentDelete={async () => {
                onPermanentDelete(article);
              }}
              onUpdateRating={async (rating) => {
                await db.articles.update(article.id, { aiTriageRating: rating });
              }}
              onUpdateTags={async (tags) => {
                await updateContentSharedFields(article.contentId, { tags });
              }}
              onTagClick={(tag) => {
                onSelectTag(selectedTag === tag ? '' : tag);
              }}
              onPreview={onPreview ? () => onPreview(article) : undefined}
              onToggleKept={onToggleKept ? () => onToggleKept(article) : undefined}
              onToggleQueue={onToggleQueue ? () => onToggleQueue(article) : undefined}
              onOpenTagPicker={onOpenTagPicker ? () => onOpenTagPicker(article) : undefined}
              onAskSidepanel={onAskSidepanel ? () => onAskSidepanel(article) : undefined}
            />
          ))}
        </div>
      )}
    </div>
  );
};
