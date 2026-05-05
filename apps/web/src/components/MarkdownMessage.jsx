import { useMemo, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import rehypeHighlight from 'rehype-highlight';
import rehypeRaw from 'rehype-raw';
import rehypeSanitize, { defaultSchema } from 'rehype-sanitize';
import remarkGfm from 'remark-gfm';

function CopyButton({ text, label = '复制' }) {
  const [copied, setCopied] = useState(false);

  return (
    <button
      className="copy-button"
      type="button"
      onClick={async () => {
        await navigator.clipboard.writeText(text);
        setCopied(true);
        window.setTimeout(() => setCopied(false), 1600);
      }}
    >
      {copied ? '已复制' : label}
    </button>
  );
}

export function MarkdownMessage({ content }) {
  const schema = useMemo(
    () => ({
      ...defaultSchema,
      attributes: {
        ...defaultSchema.attributes,
        // 代码高亮会给 code / span / div 注入 className，这里需要在 sanitize 阶段显式放行。
        code: [...(defaultSchema.attributes?.code || []), ['className']],
        span: [...(defaultSchema.attributes?.span || []), ['className']],
        div: [...(defaultSchema.attributes?.div || []), ['className']],
      },
    }),
    [],
  );

  return (
    <div className="markdown-body">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        rehypePlugins={[
          // raw 允许解析模型返回的少量 HTML，但后面一定要接 sanitize 做兜底。
          rehypeRaw,
          [rehypeSanitize, schema],
          rehypeHighlight,
        ]}
        components={{
          // 列表块额外包一层，用来放 Gemini 风格的复制按钮。
          ul({ children, ...props }) {
            const text = flattenChildren(children).join('\n');
            return (
              <div className="markdown-block">
                <div className="block-actions">
                  <CopyButton text={text} />
                </div>
                <ul {...props}>{children}</ul>
              </div>
            );
          },
          ol({ children, ...props }) {
            const text = flattenChildren(children).join('\n');
            return (
              <div className="markdown-block">
                <div className="block-actions">
                  <CopyButton text={text} />
                </div>
                <ol {...props}>{children}</ol>
              </div>
            );
          },
          // 仅拦截 <pre>：block code 在 markdown 里始终是 <pre><code>，
          // 而 inline code 直接是裸 <code>。这样自定义壳层不会出现在段落 <p> 里，
          // 避免 React 抛出 validateDOMNesting 警告。
          pre({ children }) {
            const codeNode = Array.isArray(children) ? children[0] : children;
            const codeProps = codeNode?.props || {};
            const codeClassName = codeProps.className || '';
            const text = String(codeProps.children || '').replace(/\n$/, '');
            const language =
              /language-([\w-]+)/.exec(codeClassName)?.[1] || 'code';

            return (
              <div className="markdown-block is-code">
                <div className="block-actions">
                  <span>{language}</span>
                  <CopyButton text={text} />
                </div>
                <pre>{children}</pre>
              </div>
            );
          },
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
}

// ReactMarkdown 传进来的 children 可能是嵌套节点树，这里递归拍平成纯文本，供复制按钮使用。
function flattenChildren(children) {
  const arrayChildren = Array.isArray(children) ? children : [children];
  return arrayChildren.map(readNodeText).filter(Boolean);
}

function readNodeText(node) {
  if (typeof node === 'string') {
    return node;
  }

  if (!node?.props?.children) {
    return '';
  }

  const children = Array.isArray(node.props.children)
    ? node.props.children
    : [node.props.children];

  return children.map(readNodeText).join('');
}
