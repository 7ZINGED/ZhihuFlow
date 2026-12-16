import React from 'react';
import { Keyboard, X } from 'lucide-react';

interface ShortcutsHelpModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const SHORTCUTS: Array<{ keys: string; desc: string }> = [
  { keys: 'J / K', desc: '向下 / 向上切换当前焦点卡片' },
  { keys: 'X', desc: '勾选或取消勾选当前焦点卡片' },
  { keys: 'Shift + 点击', desc: '按列表顺序连选区间卡片' },
  { keys: 'Enter / O', desc: '打开或收起右侧分栏精读预览面板' },
  { keys: 'Q', desc: '将当前焦点内容发送到 AI 侧边栏深入问答' },
  { keys: 'S', desc: '锁定 / 解锁「人工保留」标记（防误删）' },
  { keys: 'T', desc: '为焦点内容打开结构化标签选择器' },
  { keys: 'E', desc: '加入 / 移出底部跨收藏夹「待读清单」' },
  { keys: 'D', desc: '移出分拣范围（安全放入回收站）' },
  { keys: 'U', desc: '撤销上一次操作（持久化撤销栈）' },
  { keys: '/', desc: '快速聚焦顶部搜索框' },
  { keys: '?', desc: '显示或隐藏此快捷键清单' },
];

export const ShortcutsHelpModal: React.FC<ShortcutsHelpModalProps> = ({ isOpen, onClose }) => {
  if (!isOpen) return null;

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden animate-fade-in"
      >
        <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2 font-bold text-sm text-slate-900 dark:text-slate-100">
            <Keyboard className="w-4 h-4 text-blue-600" />
            <span>分拣台全局键盘快捷键</span>
          </div>
          <button
            onClick={onClose}
            className="p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-2 text-xs">
          {SHORTCUTS.map((item) => (
            <div
              key={item.keys}
              className="flex items-center justify-between py-1.5 border-b border-slate-100/70 dark:border-slate-800/70 last:border-0"
            >
              <span className="text-slate-600 dark:text-slate-300">{item.desc}</span>
              <kbd className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-mono text-[11px] font-semibold text-slate-800 dark:text-slate-200">
                {item.keys}
              </kbd>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
