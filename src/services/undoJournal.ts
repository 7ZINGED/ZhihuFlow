/**
 * 持久化撤销日志（支持跨刷新保留最近操作并按 U 快捷键撤销）。
 * 覆盖：移入回收站、批量移动、人工保留锁定、标签修改、AI 打标、待读清单、关注取关/回关与分组调整。
 */

export type UndoActionKind =
  | 'trash'
  | 'move'
  | 'keep'
  | 'tags'
  | 'reading_queue'
  | 'follow_unfollow'
  | 'follow_refollow'
  | 'follow_tags'
  | 'follow_groups';

export interface UndoEntry {
  id: string;
  scope: 'favorites' | 'follows' | 'history';
  kind: UndoActionKind;
  summary: string;
  createdAt: number;
  payload: unknown;
}

const STORAGE_KEY = 'zh_undo_journal_v1';
const MAX_ENTRIES = 100;

export interface UndoStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function defaultStorage(): UndoStorage {
  return {
    getItem: (k) => (typeof localStorage !== 'undefined' ? localStorage.getItem(k) : null),
    setItem: (k, v) => {
      if (typeof localStorage !== 'undefined') localStorage.setItem(k, v);
    },
  };
}

export function loadUndoJournal(storage: UndoStorage = defaultStorage()): UndoEntry[] {
  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as UndoEntry[]) : [];
  } catch {
    return [];
  }
}

export function saveUndoJournal(entries: UndoEntry[], storage: UndoStorage = defaultStorage()): void {
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(entries.slice(0, MAX_ENTRIES)));
  } catch {
    // 忽略配额异常
  }
}

export function pushUndoEntry(
  entry: Omit<UndoEntry, 'id' | 'createdAt'>,
  storage: UndoStorage = defaultStorage()
): UndoEntry {
  const full: UndoEntry = {
    ...entry,
    id: `undo-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    createdAt: Date.now(),
  };
  const current = loadUndoJournal(storage);
  saveUndoJournal([full, ...current].slice(0, MAX_ENTRIES), storage);
  return full;
}

export function peekUndoEntry(
  scope: UndoEntry['scope'],
  storage: UndoStorage = defaultStorage()
): UndoEntry | undefined {
  return loadUndoJournal(storage).find((e) => e.scope === scope);
}

export function popUndoEntry(
  scope: UndoEntry['scope'],
  id?: string,
  storage: UndoStorage = defaultStorage()
): UndoEntry | undefined {
  const list = loadUndoJournal(storage);
  const idx = id
    ? list.findIndex((e) => e.id === id)
    : list.findIndex((e) => e.scope === scope);
  if (idx < 0) return undefined;
  const target = list[idx];
  const next = [...list.slice(0, idx), ...list.slice(idx + 1)];
  saveUndoJournal(next, storage);
  return target;
}

export function clearUndoScope(
  scope: UndoEntry['scope'],
  storage: UndoStorage = defaultStorage()
): void {
  const list = loadUndoJournal(storage);
  saveUndoJournal(
    list.filter((e) => e.scope !== scope),
    storage
  );
}
