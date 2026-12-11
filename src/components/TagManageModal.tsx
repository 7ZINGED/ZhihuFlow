import React, { useEffect, useState } from 'react';
import { Plus, Tag, Trash2, X } from 'lucide-react';
import type { TagDefinition } from '../db';
import {
  MAX_TAG_NAME_LENGTH,
  MAX_TAG_RULE_LENGTH,
  TAG_COLORS,
  deleteTagDefinition,
  normalizeTagName,
  pickNextTagColor,
  renameTagDefinition,
  upsertTagDefinition,
} from '../services/tagSystem';

interface TagManageModalProps {
  isOpen: boolean;
  scope: string;
  title?: string;
  unitLabel?: string;
  tags: readonly TagDefinition[];
  usageCounts: Record<string, number>;
  maxTags?: number;
  onChanged: () => void | Promise<void>;
  onClose: () => void;
}

export const TagManageModal: React.FC<TagManageModalProps> = ({
  isOpen,
  scope,
  title = '标签管理',
  unitLabel = '篇内容',
  tags,
  usageCounts,
  maxTags = 50,
  onChanged,
  onClose,
}) => {
  const [selectedName, setSelectedName] = useState<string>('');
  const [newName, setNewName] = useState('');
  const [editName, setEditName] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [editColor, setEditColor] = useState<string>(TAG_COLORS[0] ?? '#2563EB');

  const selectedTag = tags.find((t) => t.name === selectedName) ?? tags[0];

  useEffect(() => {
    if (isOpen) {
      const target = tags.find((t) => t.name === selectedName) ?? tags[0];
      if (target) {
        setSelectedName(target.name);
        setEditName(target.name);
        setEditDesc(target.description ?? '');
        setEditColor(target.color);
      } else {
        setSelectedName('');
        setEditName('');
        setEditDesc('');
      }
    }
  }, [isOpen, tags, selectedName]);

  if (!isOpen) return null;

  const cleanNew = normalizeTagName(newName);
  const newDuplicate = tags.some((t) => t.name === cleanNew);
  const atCap = tags.length >= maxTags;

  const handleCreate = async () => {
    if (!cleanNew || newDuplicate || atCap) return;
    const created = await upsertTagDefinition({
      scope,
      name: cleanNew,
      color: pickNextTagColor(tags),
    });
    setNewName('');
    setSelectedName(created.name);
    await onChanged();
  };

  const handleCommitDetail = async (nextColor?: string) => {
    if (!selectedTag) return;
    const clean = normalizeTagName(editName) || selectedTag.name;
    if (clean !== selectedTag.name) {
      await renameTagDefinition({ scope, oldName: selectedTag.name, newName: clean });
      setSelectedName(clean);
    }
    await upsertTagDefinition({
      scope,
      name: clean,
      color: nextColor ?? editColor,
      description: editDesc,
    });
    await onChanged();
  };

  const handleDelete = async () => {
    if (!selectedTag) return;
    const used = usageCounts[selectedTag.name] ?? 0;
    if (!confirm(`确定删除标签「${selectedTag.name}」吗？将从 ${used} ${unitLabel}上去掉。`)) return;
    await deleteTagDefinition(scope, selectedTag.name);
    setSelectedName('');
    await onChanged();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl p-5 flex flex-col max-h-[85vh] space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between pb-2 border-b border-slate-200/70 dark:border-slate-800">
          <div className="flex items-center gap-2 font-bold text-sm text-slate-800 dark:text-slate-100">
            <Tag className="w-4 h-4 text-indigo-600" />
            <span>{title}</span>
            <span className="text-[11px] font-normal text-slate-400">
              {tags.length}/{maxTags}
            </span>
          </div>
          <button type="button" onClick={onClose} className="p-1 rounded-full text-slate-400 hover:text-slate-600">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 flex-1 min-h-0 overflow-y-auto">
          {/* 左侧标签列表 */}
          <div className="flex flex-col gap-2 border-r border-slate-100 dark:border-slate-800 pr-2">
            <div className="flex-1 overflow-y-auto space-y-1 max-h-64">
              {tags.length === 0 ? (
                <p className="text-xs text-slate-400 py-8 text-center">还没有标签，在下方新建一个</p>
              ) : (
                tags.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setSelectedName(t.name)}
                    className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-xl text-xs transition ${
                      selectedTag?.name === t.name
                        ? 'bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 font-semibold'
                        : 'hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: t.color }} />
                      <span className="truncate">{t.name}</span>
                    </span>
                    <span className="text-[11px] text-slate-400 shrink-0">{usageCounts[t.name] ?? 0}</span>
                  </button>
                ))
              )}
            </div>

            <div className="flex gap-1.5 pt-2 border-t border-slate-100 dark:border-slate-800">
              <input
                type="text"
                maxLength={MAX_TAG_NAME_LENGTH}
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    void handleCreate();
                  }
                }}
                placeholder="新标签名称"
                className="flex-1 px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
              />
              <button
                type="button"
                disabled={!cleanNew || newDuplicate || atCap}
                onClick={() => void handleCreate()}
                className="px-2.5 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-40 text-white text-xs font-semibold flex items-center gap-1"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>新建</span>
              </button>
            </div>
          </div>

          {/* 右侧详情编辑 */}
          <div className="space-y-3 text-xs">
            {selectedTag ? (
              <>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-500 mb-1">标签名称</label>
                  <input
                    type="text"
                    maxLength={MAX_TAG_NAME_LENGTH}
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                    onBlur={() => void handleCommitDetail()}
                    className="w-full px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-500 mb-1">标签颜色（11 色板）</label>
                  <div className="flex flex-wrap gap-1.5">
                    {TAG_COLORS.map((color) => (
                      <button
                        key={color}
                        type="button"
                        onClick={() => {
                          setEditColor(color);
                          void handleCommitDetail(color);
                        }}
                        className={`w-6 h-6 rounded-full border-2 transition ${
                          editColor.toUpperCase() === color.toUpperCase()
                            ? 'border-slate-900 dark:border-white scale-110'
                            : 'border-transparent opacity-80 hover:opacity-100'
                        }`}
                        style={{ backgroundColor: color }}
                      />
                    ))}
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                    给 AI 看的打标说明（{editDesc.length}/{MAX_TAG_RULE_LENGTH} 字）
                  </label>
                  <textarea
                    rows={3}
                    maxLength={MAX_TAG_RULE_LENGTH}
                    value={editDesc}
                    onChange={(e) => setEditDesc(e.target.value)}
                    onBlur={() => void handleCommitDetail()}
                    placeholder="例如：系统架构、高并发设计与微服务实践相关内容打此标签"
                    className="w-full px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
                  />
                </div>

                <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-800">
                  <span className="text-[11px] text-slate-500">
                    用在 {usageCounts[selectedTag.name] ?? 0} {unitLabel}
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleDelete()}
                    className="flex items-center gap-1 text-xs text-slate-400 hover:text-rose-600 transition"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>删除标签</span>
                  </button>
                </div>
              </>
            ) : (
              <p className="text-xs text-slate-400 py-10 text-center">在左侧选择或新建一个标签</p>
            )}
          </div>
        </div>

        <div className="flex items-center justify-between pt-2 border-t border-slate-200/70 dark:border-slate-800">
          <span className="text-[11px] text-slate-400">改动离开输入框或选色后自动保存</span>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold"
          >
            完成
          </button>
        </div>
      </div>
    </div>
  );
};
