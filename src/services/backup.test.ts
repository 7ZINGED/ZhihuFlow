import { describe, expect, it } from 'vitest';
import { formatBackupExportMessage, formatBackupImportMessage } from './backup';

describe('backup message formatters', () => {
  it('导出提示应明确说明 API Key 未写入备份', () => {
    const msg = formatBackupExportMessage({ collectionsCount: 3, articlesCount: 42 });
    expect(msg).toContain('3 个收藏夹');
    expect(msg).toContain('42 篇内容');
    expect(msg).toContain('API Key 未写入备份');
  });

  it('导入含 API 配置的备份时应提示重新填写 Key', () => {
    const msg = formatBackupImportMessage({
      collectionsCount: 2,
      articlesCount: 10,
      keyRequiresRefill: true,
    });
    expect(msg).toContain('2 个收藏夹');
    expect(msg).toContain('10 篇内容');
    expect(msg).toContain('API Key');
    expect(msg).toContain('重新填写');
  });

  it('导入不含 API 配置的备份时不附加重填 Key 提示', () => {
    const msg = formatBackupImportMessage({
      collectionsCount: 1,
      articlesCount: 5,
      keyRequiresRefill: false,
    });
    expect(msg).toContain('1 个收藏夹');
    expect(msg).toContain('5 篇内容');
    expect(msg).not.toContain('API Key');
  });
});
