import React, { useEffect, useRef, useState } from 'react';
import { Check, Plus, X } from 'lucide-react';
import type { TagDefinition } from '../db';
import { MAX_TAG_NAME_LENGTH, normalizeTagName, pickNextTagColor, upsertTagDefinition } from '../services/tagSystem';

interface TagPickerPopoverProps {
  isOpen: boolean;
  title?: string;
  scope: string;
  availableTags: readonly TagDefinition[];
  selectedTags: readonly string[];
  /** 多选批量打标时，用于标识“部分条目已打” */
  partialTags?: ReadonlySet<string>;
  maxTagsPerScope?: number;
  onToggleTag: (tagName: string) => void | Promise<void>;
  onCreatedTag?: (tag: TagDefinition) => void | Promise<void>;
  onClose: () => void;
}

export const TagPickerPopover: React.FC<TagPickerPopoverProps> = ({
  isOpen,
  title = '选择或新建标签',
  scope,
  availableTags,
  selectedTags,
  partialTags,
  maxTagsPerScope = 50,
  onToggleTag,
  onCreatedTag,
  onClose,
}) => {
  const [query, setQuery] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isOpen) {
      setQuery('');
      setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [isOpen]);

  const cleanQuery = normalizeTagName(query);
  const filtered = availableTags.filter((t) =>
    !cleanQuery ? true : t.name.toLowerCase().includes(cleanQuery.toLowerCase())
  );
  const exactExists = availableTags.some((t) => t.name === cleanQuery);
  const atCap = availableTags.length >= maxTagsPerScope;

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
        return;
      }
      if (!query && /^[0-9]$/.test(e.key)) {
        const idx = e.key === '0' ? 9 : Number(e.key) - 1;
        const target = filtered[idx];
        if (target) {
          e.preventDefault();
          void onToggleTag(target.name);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [isOpen, query, filtered, onToggleTag, onClose]);

  if (!isOpen) return null;

  const handleCreate = async () => {
    if (!cleanQuery || exactExists || atCap) return;
    const created = await upsertTagDefinition({
      scope,
      name: cleanQuery,
      color: pickNextTagColor(availableTags),
    });
    await onCreatedTag?.(created);
    await onToggleTag(created.name);
    setQuery('');
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl p-4 space-y-3"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-bold text-slate-800 dark:text-slate-100">{title}</h3>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <input
          ref={inputRef}
          type="text"
          maxLength={MAX_TAG_NAME_LENGTH}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
              e.preventDefault();
              if (cleanQuery && !exactExists && !atCap) {
                void handleCreate();
              } else if (filtered[0]) {
                void onToggleTag(filtered[0].name);
              }
            }
          }}
          placeholder="筛选或输入新标签（空框按 1~9、0 快选）"
          className="w-full px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
        />

        <div className="grid grid-cols-3 gap-1.5 max-h-60 overflow-y-auto">
          {filtered.map((tag, idx) => {
            const active = selectedTags.includes(tag.name);
            const partial = !active && Boolean(partialTags?.has(tag.name));
            const shortcut = !query && idx < 10 ? (idx === 9 ? '0' : String(idx + 1)) : null;
            return (
              <button
                key={tag.id}
                type="button"
                onClick={() => void onToggleTag(tag.name)}
                title={tag.description ? `${tag.name}：${tag.description}` : tag.name}
                className={`flex items-center justify-between gap-1 px-2 py-1.5 rounded-xl border text-xs transition text-left ${
                  active
                    ? 'border-blue-500 bg-blue-50 dark:bg-blue-950/50 text-slate-900 dark:text-slate-100 font-semibold'
                    : partial
                    ? 'border-amber-400 bg-amber-50/60 dark:bg-amber-950/30 text-slate-700 dark:text-slate-200'
                    : 'border-slate-200 dark:border-slate-700 hover:border-slate-300 dark:hover:border-slate-600 text-slate-700 dark:text-slate-300'
                }`}
              >
                <span className="flex items-center gap-1.5 min-w-0">
                  <span
                    className="w-2.5 h-2.5 rounded-full shrink-0 flex items-center justify-center text-white"
                    style={{ backgroundColor: tag.color }}
                  >
                    {active && <Check className="w-2 h-2 stroke-[3]" />}
                  </span>
                  <span className="truncate">{tag.name}</span>
                </span>
                {shortcut && (
                  <kbd className="text-[10px] px-1 rounded bg-slate-100 dark:bg-slate-800 text-slate-400 shrink-0">
                    {shortcut}
                  </kbd>
                )}
              </button>
            );
          })}
        </div>

        {cleanQuery && !exactExists && (
          <button
            type="button"
            disabled={atCap}
            onClick={() => void handleCreate()}
            className="w-full flex items-center justify-center gap-1.5 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-40 text-white text-xs font-semibold transition"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{atCap ? `已达上限 ${maxTagsPerScope} 个` : `新建「${cleanQuery}」并打上`}</span>
          </button>
        )}

        <p className="text-[10px] text-slate-400 text-center">
          按 Esc 或点击空白处关闭并保存
        </p>
      </div>
    </div>
  );
};
