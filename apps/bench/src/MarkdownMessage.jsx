import { useMemo } from 'react';
import ReactMarkdown from 'react-markdown';
import rehypeHighlight from 'rehype-highlight';
import rehypeRaw from 'rehype-raw';
import rehypeSanitize, { defaultSchema } from 'rehype-sanitize';
import remarkGfm from 'remark-gfm';

export function MarkdownMessage({ content }) {
  const schema = useMemo(
    () => ({
      ...defaultSchema,
      attributes: {
        ...defaultSchema.attributes,
        code: [...(defaultSchema.attributes?.code || []), ['className']],
        span: [...(defaultSchema.attributes?.span || []), ['className']],
        div: [...(defaultSchema.attributes?.div || []), ['className']],
      },
    }),
    [],
  );

  return (
    <div className="bench-markdown">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        rehypePlugins={[rehypeRaw, [rehypeSanitize, schema], rehypeHighlight]}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
}
