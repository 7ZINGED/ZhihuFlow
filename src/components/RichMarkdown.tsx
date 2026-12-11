import React from 'react';
import { formatTexReadable, parseMarkdownBlocks, type InlineToken } from '../services/markdownMath';

interface RichMarkdownProps {
  content: string;
  className?: string;
}

function renderInline(tokens: InlineToken[]) {
  return tokens.map((token, idx) => {
    switch (token.type) {
      case 'bold':
        return (
          <strong key={idx} className="font-semibold text-slate-900 dark:text-slate-100">
            {token.value}
          </strong>
        );
      case 'italic':
        return (
          <em key={idx} className="italic">
            {token.value}
          </em>
        );
      case 'code':
        return (
          <code
            key={idx}
            className="px-1 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[11px] font-mono text-indigo-700 dark:text-indigo-300"
          >
            {token.value}
          </code>
        );
      case 'link':
        return (
          <a
            key={idx}
            href={token.href}
            target="_blank"
            rel="noreferrer"
            className="text-blue-600 dark:text-blue-400 hover:underline break-all"
          >
            {token.label}
          </a>
        );
      case 'math':
        return (
          <span
            key={idx}
            title={token.tex}
            className="inline-block px-1.5 py-0.5 mx-0.5 rounded bg-indigo-50/70 dark:bg-indigo-950/50 text-indigo-800 dark:text-indigo-200 font-serif italic text-[12px]"
          >
            {formatTexReadable(token.tex)}
          </span>
        );
      default:
        return <React.Fragment key={idx}>{token.value}</React.Fragment>;
    }
  });
}

export const RichMarkdown: React.FC<RichMarkdownProps> = ({ content, className = '' }) => {
  const blocks = parseMarkdownBlocks(content);
  if (blocks.length === 0) return null;

  return (
    <div className={`space-y-2 text-xs leading-relaxed text-slate-700 dark:text-slate-200 ${className}`}>
      {blocks.map((block, idx) => {
        switch (block.type) {
          case 'heading': {
            const sizeClass =
              block.level <= 2
                ? 'text-[13px] font-bold text-slate-900 dark:text-slate-100 pt-1'
                : 'text-xs font-semibold text-slate-800 dark:text-slate-200 pt-0.5';
            return (
              <div key={idx} className={sizeClass}>
                {renderInline(block.tokens)}
              </div>
            );
          }
          case 'list':
            return (
              <ul key={idx} className="space-y-1 pl-3.5 list-disc marker:text-blue-500">
                {block.items.map((item, j) => (
                  <li key={j}>{renderInline(item)}</li>
                ))}
              </ul>
            );
          case 'blockquote':
            return (
              <blockquote
                key={idx}
                className="border-l-2 border-blue-400 pl-2.5 py-0.5 text-slate-600 dark:text-slate-300 bg-slate-50/70 dark:bg-slate-800/40 rounded-r-lg"
              >
                {renderInline(block.tokens)}
              </blockquote>
            );
          case 'code':
            return (
              <pre
                key={idx}
                className="p-2.5 rounded-xl bg-slate-900 text-slate-100 text-[11px] font-mono overflow-x-auto"
              >
                <code>{block.value}</code>
              </pre>
            );
          case 'math_block':
            return (
              <div
                key={idx}
                title={block.tex}
                className="p-2.5 rounded-xl bg-indigo-50/70 dark:bg-indigo-950/40 border border-indigo-200/60 dark:border-indigo-800/40 text-center font-serif italic text-indigo-900 dark:text-indigo-200 overflow-x-auto"
              >
                {formatTexReadable(block.tex)}
              </div>
            );
          default:
            return <p key={idx}>{renderInline(block.tokens)}</p>;
        }
      })}
    </div>
  );
};
