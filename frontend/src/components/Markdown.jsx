import { memo } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';

/** Markdown renderer that turns [n] citation markers into interactive chips. */
function Markdown({ content, sources = [], onCite }) {
  // Convert [1] / [1][2] / [1, 2] into links we can intercept (skip fenced code).
  const parts = content.split(/(```[\s\S]*?```)/g);
  const processed = parts
    .map((p) =>
      p.startsWith('```')
        ? p
        : p
            .replace(/\[(\d+(?:\s*,\s*\d+)+)\]/g, (_, list) => list.split(',').map((n) => `[${n.trim()}]`).join(''))
            .replace(/\[(\d{1,2})\](?!\()/g, (m, n) => (sources.some((s) => s.n === +n) ? `[${n}](#cite-${n})` : m))
    )
    .join('');

  return (
    <ReactMarkdown
      remarkPlugins={[remarkGfm]}
      components={{
        a({ href, children }) {
          if (href?.startsWith('#cite-')) {
            const n = +href.slice(6);
            const s = sources.find((x) => x.n === n);
            return (
              <button type="button" className="cite" title={s?.title} onClick={() => onCite?.(n)}>
                {n}
              </button>
            );
          }
          return <a href={href} target="_blank" rel="noreferrer noopener">{children}</a>;
        },
        table({ children }) {
          return <div className="table-wrap"><table>{children}</table></div>;
        },
      }}
    >
      {processed}
    </ReactMarkdown>
  );
}

export default memo(Markdown);
