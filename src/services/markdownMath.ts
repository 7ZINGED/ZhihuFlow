/**
 * 轻量安全的 Markdown + LaTeX 数学公式解析器：
 * 解析块级（标题、列表、引用、代码块、块公式 $$...$$ / \[...\]）与行内语法（粗体、斜体、行内代码、链接、行内公式 $...$ / \(...\)）。
 */

export type InlineToken =
  | { type: 'text'; value: string }
  | { type: 'bold'; value: string }
  | { type: 'italic'; value: string }
  | { type: 'code'; value: string }
  | { type: 'link'; label: string; href: string }
  | { type: 'math'; tex: string };

export type MarkdownBlock =
  | { type: 'heading'; level: number; tokens: InlineToken[] }
  | { type: 'paragraph'; tokens: InlineToken[] }
  | { type: 'list'; items: InlineToken[][] }
  | { type: 'blockquote'; tokens: InlineToken[] }
  | { type: 'code'; lang: string; value: string }
  | { type: 'math_block'; tex: string };

const GREEK_MAP: Record<string, string> = {
  '\\alpha': 'α',
  '\\beta': 'β',
  '\\gamma': 'γ',
  '\\delta': 'δ',
  '\\epsilon': 'ε',
  '\\theta': 'θ',
  '\\lambda': 'λ',
  '\\mu': 'μ',
  '\\pi': 'π',
  '\\sigma': 'σ',
  '\\phi': 'φ',
  '\\omega': 'ω',
  '\\Delta': 'Δ',
  '\\Sigma': 'Σ',
  '\\sum': '∑',
  '\\prod': '∏',
  '\\int': '∫',
  '\\infty': '∞',
  '\\leq': '≤',
  '\\geq': '≥',
  '\\neq': '≠',
  '\\approx': '≈',
  '\\times': '×',
  '\\cdot': '·',
  '\\pm': '±',
  '\\rightarrow': '→',
  '\\to': '→',
  '\\Rightarrow': '⇒',
  '\\in': '∈',
  '\\forall': '∀',
  '\\exists': '∃',
  '\\sqrt': '√',
};

/** 将常见 TeX 公式转为易读文本表达，无需加载外部字体 */
export function formatTexReadable(tex: string): string {
  let out = tex.trim();
  out = out.replace(/\\frac\{([^{}]+)\}\{([^{}]+)\}/g, '($1)/($2)');
  for (const [cmd, sym] of Object.entries(GREEK_MAP)) {
    out = out.split(cmd).join(sym);
  }
  out = out.replace(/\\text\{([^{}]+)\}/g, '$1');
  out = out.replace(/\\mathbf\{([^{}]+)\}/g, '$1');
  return out;
}

export function stripThinkTags(raw: string): string {
  return raw.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
}

export function parseInlineTokens(text: string): InlineToken[] {
  const tokens: InlineToken[] = [];
  const pattern =
    /(\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`|\[[^\]]+\]\([^)]+\)|\\\([^)]+\\\)|\$[^$\n]+?\$)/g;
  let lastIndex = 0;
  for (const match of text.matchAll(pattern)) {
    const idx = match.index ?? 0;
    if (idx > lastIndex) {
      tokens.push({ type: 'text', value: text.slice(lastIndex, idx) });
    }
    const raw = match[0];
    if (raw.startsWith('**') && raw.endsWith('**')) {
      tokens.push({ type: 'bold', value: raw.slice(2, -2) });
    } else if (raw.startsWith('*') && raw.endsWith('*')) {
      tokens.push({ type: 'italic', value: raw.slice(1, -1) });
    } else if (raw.startsWith('`') && raw.endsWith('`')) {
      tokens.push({ type: 'code', value: raw.slice(1, -1) });
    } else if (raw.startsWith('[')) {
      const m = raw.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
      if (m?.[1] && m[2]) {
        tokens.push({ type: 'link', label: m[1], href: m[2] });
      } else {
        tokens.push({ type: 'text', value: raw });
      }
    } else if (raw.startsWith('\\(') && raw.endsWith('\\)')) {
      tokens.push({ type: 'math', tex: raw.slice(2, -2).trim() });
    } else if (raw.startsWith('$') && raw.endsWith('$')) {
      tokens.push({ type: 'math', tex: raw.slice(1, -1).trim() });
    }
    lastIndex = idx + raw.length;
  }
  if (lastIndex < text.length) {
    tokens.push({ type: 'text', value: text.slice(lastIndex) });
  }
  return tokens;
}

export function parseMarkdownBlocks(raw: string): MarkdownBlock[] {
  const clean = stripThinkTags(raw);
  if (!clean) return [];
  const lines = clean.split(/\r?\n/);
  const blocks: MarkdownBlock[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i] ?? '';
    const trimmed = line.trim();
    if (!trimmed) {
      i += 1;
      continue;
    }

    if (trimmed.startsWith('```')) {
      const lang = trimmed.slice(3).trim();
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !(lines[i] ?? '').trim().startsWith('```')) {
        codeLines.push(lines[i] ?? '');
        i += 1;
      }
      i += 1;
      blocks.push({ type: 'code', lang, value: codeLines.join('\n') });
      continue;
    }

    if (trimmed.startsWith('$$') || trimmed.startsWith('\\[')) {
      const closing = trimmed.startsWith('$$') ? '$$' : '\\]';
      const singleLine = trimmed.endsWith(closing) && trimmed.length > closing.length * 2;
      if (singleLine) {
        blocks.push({
          type: 'math_block',
          tex: trimmed.slice(closing.length, -closing.length).trim(),
        });
        i += 1;
        continue;
      }
      const mathLines: string[] = [trimmed.slice(2)];
      i += 1;
      while (i < lines.length && !(lines[i] ?? '').trim().endsWith(closing)) {
        mathLines.push(lines[i] ?? '');
        i += 1;
      }
      if (i < lines.length) {
        const endLine = (lines[i] ?? '').trim();
        mathLines.push(endLine.slice(0, endLine.length - closing.length));
        i += 1;
      }
      blocks.push({ type: 'math_block', tex: mathLines.join('\n').trim() });
      continue;
    }

    const headingMatch = trimmed.match(/^(#{1,6})\s+(.+)$/);
    if (headingMatch?.[1] && headingMatch[2]) {
      blocks.push({
        type: 'heading',
        level: headingMatch[1].length,
        tokens: parseInlineTokens(headingMatch[2]),
      });
      i += 1;
      continue;
    }

    if (/^[-*•]\s+/.test(trimmed) || /^\d+\.\s+/.test(trimmed)) {
      const items: InlineToken[][] = [];
      while (i < lines.length) {
        const cur = (lines[i] ?? '').trim();
        const itemMatch = cur.match(/^(?:[-*•]|\d+\.)\s+(.+)$/);
        if (!itemMatch?.[1]) break;
        items.push(parseInlineTokens(itemMatch[1]));
        i += 1;
      }
      blocks.push({ type: 'list', items });
      continue;
    }

    if (trimmed.startsWith('>')) {
      const quoteLines: string[] = [];
      while (i < lines.length && (lines[i] ?? '').trim().startsWith('>')) {
        quoteLines.push((lines[i] ?? '').trim().replace(/^>\s?/, ''));
        i += 1;
      }
      blocks.push({ type: 'blockquote', tokens: parseInlineTokens(quoteLines.join(' ')) });
      continue;
    }

    const paraLines: string[] = [trimmed];
    i += 1;
    while (i < lines.length) {
      const next = (lines[i] ?? '').trim();
      if (
        !next ||
        next.startsWith('#') ||
        next.startsWith('```') ||
        next.startsWith('$$') ||
        next.startsWith('\\[') ||
        next.startsWith('>') ||
        /^[-*•]\s+/.test(next) ||
        /^\d+\.\s+/.test(next)
      ) {
        break;
      }
      paraLines.push(next);
      i += 1;
    }
    blocks.push({ type: 'paragraph', tokens: parseInlineTokens(paraLines.join(' ')) });
  }

  return blocks;
}
