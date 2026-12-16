import { describe, expect, it } from 'vitest';
import { formatTexReadable, parseInlineTokens, parseMarkdownBlocks, stripThinkTags } from './markdownMath';

describe('markdownMath', () => {
  it('过滤 think 标签并解析标题、列表、行内数学公式与块公式', () => {
    const md = `<think>内部推理</think>
## 💡 核心结论

- **复杂度**：时间复杂度为 $O(n \\log n)$，详见 [链接](https://example.com)

$$
E = mc^2 + \\frac{a}{b}
$$`;
    expect(stripThinkTags(md)).not.toContain('内部推理');
    const blocks = parseMarkdownBlocks(md);
    expect(blocks.map((b) => b.type)).toEqual(['heading', 'list', 'math_block']);
    if (blocks[1]?.type === 'list') {
      const firstItem = blocks[1].items[0] ?? [];
      expect(firstItem.some((t) => t.type === 'math' && t.tex === 'O(n \\log n)')).toBe(true);
      expect(firstItem.some((t) => t.type === 'link' && t.href === 'https://example.com')).toBe(true);
    }
    expect(formatTexReadable('\\frac{a}{b} + \\alpha')).toBe('(a)/(b) + α');
  });

  it('解析行内 \\(...\\) 公式与粗体代码', () => {
    const tokens = parseInlineTokens('计算 \\(x^2\\) 和 `foo`');
    expect(tokens.some((t) => t.type === 'math' && t.tex === 'x^2')).toBe(true);
    expect(tokens.some((t) => t.type === 'code' && t.value === 'foo')).toBe(true);
  });
});
