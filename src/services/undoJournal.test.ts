import { describe, expect, it } from 'vitest';
import {
  clearUndoScope,
  loadUndoJournal,
  peekUndoEntry,
  popUndoEntry,
  pushUndoEntry,
  type UndoStorage,
} from './undoJournal';

function memoryUndoStorage(): UndoStorage {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => {
      map.set(k, v);
    },
  };
}

describe('undoJournal', () => {
  it('按作用域压栈与弹出撤销记录，互不串扰', () => {
    const storage = memoryUndoStorage();
    pushUndoEntry({ scope: 'favorites', kind: 'keep', summary: '保留 1 篇', payload: { id: 'a1' } }, storage);
    pushUndoEntry({ scope: 'follows', kind: 'follow_tags', summary: '修改 UP 标签', payload: { id: 'u1' } }, storage);
    pushUndoEntry({ scope: 'favorites', kind: 'tags', summary: '修改标签', payload: { id: 'a2' } }, storage);

    expect(peekUndoEntry('favorites', storage)?.summary).toBe('修改标签');
    const popped = popUndoEntry('favorites', undefined, storage);
    expect(popped?.kind).toBe('tags');
    expect(peekUndoEntry('favorites', storage)?.kind).toBe('keep');
    expect(peekUndoEntry('follows', storage)?.kind).toBe('follow_tags');

    clearUndoScope('favorites', storage);
    expect(peekUndoEntry('favorites', storage)).toBeUndefined();
    expect(loadUndoJournal(storage)).toHaveLength(1);
  });
});
