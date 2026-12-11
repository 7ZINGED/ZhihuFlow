import React, { useState } from 'react';
import { ListTodo, ChevronUp, ChevronDown, ExternalLink, Eye, Trash2 } from 'lucide-react';
import type { ReadingQueueItem } from '../db';

interface ReadingQueueDrawerProps {
  items: readonly ReadingQueueItem[];
  onPreview: (item: ReadingQueueItem) => void;
  onRemove: (id: string) => Promise<void>;
  onClearAll: () => Promise<void>;
}

export const ReadingQueueDrawer: React.FC<ReadingQueueDrawerProps> = ({
  items,
  onPreview,
  onRemove,
  onClearAll,
}) => {
  const [expanded, setExpanded] = useState(false);

  if (items.length === 0) return null;

  return (
    <div className="fixed bottom-4 left-76 z-30 w-96 max-w-[calc(100vw-21rem)] rounded-2xl bg-white/95 dark:bg-slate-900/95 backdrop-blur-xl border border-slate-200/80 dark:border-slate-800 shadow-2xl overflow-hidden text-xs">
      <div
        onClick={() => setExpanded((v) => !v)}
        className="px-3.5 py-2 flex items-center justify-between cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/70 transition"
      >
        <div className="flex items-center gap-2 font-semibold text-slate-800 dark:text-slate-100">
          <ListTodo className="w-3.5 h-3.5 text-indigo-500" />
          <span>待读清单 ({items.length})</span>
        </div>
        <div className="flex items-center gap-1.5">
          {expanded && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                void onClearAll();
              }}
              className="px-2 py-0.5 rounded-md text-[11px] text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40"
            >
              清空
            </button>
          )}
          {expanded ? <ChevronDown className="w-4 h-4 text-slate-400" /> : <ChevronUp className="w-4 h-4 text-slate-400" />}
        </div>
      </div>

      {expanded && (
        <div className="max-h-64 overflow-y-auto border-t border-slate-100 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800">
          {items.map((item) => (
            <div
              key={item.id}
              className="px-3.5 py-2 flex items-center justify-between gap-2 hover:bg-slate-50/70 dark:hover:bg-slate-800/40"
            >
              <div className="min-w-0 flex-1">
                <p className="font-medium text-slate-800 dark:text-slate-100 truncate" title={item.title}>
                  {item.title}
                </p>
                <span className="text-[10px] text-slate-400 truncate block">{item.collectionTitle}</span>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  onClick={() => onPreview(item)}
                  className="p-1 rounded-lg text-slate-400 hover:text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-950/40"
                  title="在右侧预览阅读"
                >
                  <Eye className="w-3.5 h-3.5" />
                </button>
                <a
                  href={item.url}
                  target="_blank"
                  rel="noreferrer"
                  className="p-1 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                  title="打开原文"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
                <button
                  onClick={() => void onRemove(item.id)}
                  className="p-1 rounded-lg text-slate-400 hover:text-rose-500"
                  title="移出待读清单"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
