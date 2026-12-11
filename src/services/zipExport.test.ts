import { describe, expect, it } from 'vitest';
import { buildZipBytes, crc32, deduplicateEntryNames } from './zipExport';

describe('zipExport', () => {
  it('计算标准 IEEE CRC32', () => {
    const bytes = new TextEncoder().encode('123456789');
    expect(crc32(bytes)).toBe(0xcbf43926);
  });

  it('重名文件自动追加编号而不丢内容', () => {
    const deduped = deduplicateEntryNames([
      { name: '笔记.md', content: 'A' },
      { name: '笔记.md', content: 'B' },
      { name: '笔记.md', content: 'C' },
    ]);
    expect(deduped.map((e) => e.name)).toEqual(['笔记.md', '笔记 (2).md', '笔记 (3).md']);
  });

  it('生成带有效 PK 头、UTF-8 标记与中央目录的 ZIP 字节流', () => {
    const zip = buildZipBytes([
      { name: '中文笔记.md', content: '# 标题\n正文' },
      { name: 'second.md', content: 'hello' },
    ]);
    const view = new DataView(zip.buffer);
    expect(view.getUint32(0, true)).toBe(0x04034b50); // Local header
    expect(view.getUint16(6, true)).toBe(0x0800); // UTF-8
    const eocdOffset = zip.length - 22;
    expect(view.getUint32(eocdOffset, true)).toBe(0x06054b50); // EOCD
    expect(view.getUint16(eocdOffset + 10, true)).toBe(2); // 2 entries
    expect(new TextDecoder().decode(zip)).toContain('中文笔记.md');
  });
});
