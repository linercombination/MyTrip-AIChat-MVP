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
        code: [
          ...(defaultSchema.attributes?.code || []),
          ['className'],
        ],
        span: [
          ...(defaultSchema.attributes?.span || []),
          ['className'],
        ],
        div: [
          ...(defaultSchema.attributes?.div || []),
          ['className'],
        ],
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
          code({ inline, className, children, ...props }) {
            const text = String(children).replace(/\n$/, '');

            if (inline) {
              return (
                <code className={className} {...props}>
                  {children}
                </code>
              );
            }

            // 代码块用自定义壳层承载语言标识和复制按钮，避免直接依赖第三方默认样式。
            return (
              <div className="markdown-block is-code">
                <div className="block-actions">
                  <span>{className || 'code'}</span>
                  <CopyButton text={text} />
                </div>
                <pre>
                  <code className={className} {...props}>
                    {children}
                  </code>
                </pre>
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
