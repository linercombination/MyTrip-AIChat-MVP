import { useEffect, useRef } from 'react';
import { Virtuoso } from 'react-virtuoso';
import { MarkdownMessage } from './MarkdownMessage';

function PromptCards({ quickPrompts, onSelectPrompt, onRunPrompt }) {
  return (
    <section className="prompt-section">
      <div className="prompt-section-copy">
        <p className="eyebrow">Travel Starters</p>
        <h2>从一个旅行任务开始</h2>
        <p>选择一个默认场景快速开始，也可以点击后再补充你的偏好条件。</p>
      </div>
      <div className="prompt-grid">
        {quickPrompts.map((item) => (
          <button
            key={item.id}
            className="prompt-chip"
            type="button"
            onClick={() => onSelectPrompt(item.prompt)}
            onDoubleClick={() => onRunPrompt(item.prompt)}
          >
            <strong>{item.label}</strong>
            <span>{item.prompt}</span>
          </button>
        ))}
      </div>
    </section>
  );
}

export function MessageList({
  messages,
  quickPrompts,
  onSelectPrompt,
  onRunPrompt,
}) {
  const virtuosoRef = useRef(null);
  const showPromptCards =
    messages.length === 1 && messages[0]?.role === 'assistant';

  useEffect(() => {
    if (!virtuosoRef.current || messages.length === 0) {
      return;
    }

    // 新消息到达时主动贴底，避免流式输出期间视口停在旧位置。
    virtuosoRef.current.scrollToIndex({
      index: messages.length - 1,
      align: 'end',
      behavior: 'smooth',
    });
  }, [messages]);

  return (
    <div className="message-list">
      <Virtuoso
        ref={virtuosoRef}
        data={messages}
        className="virtuoso"
        followOutput="smooth"
        overscan={320}
        // 额外保留上下缓冲区，降低不定高 Markdown 消息的滚动抖动。
        increaseViewportBy={{ top: 240, bottom: 320 }}
        components={{
          Header: () =>
            showPromptCards ? (
              <PromptCards
                quickPrompts={quickPrompts}
                onSelectPrompt={onSelectPrompt}
                onRunPrompt={onRunPrompt}
              />
            ) : null,
        }}
        computeItemKey={(_, message) => message.id}
        itemContent={(_, message) => (
          <article className={`message-row is-${message.role}`}>
            <div className="message-bubble">
              <div className="message-meta">
                <span>{message.role === 'assistant' ? 'MyTrip AI' : '你'}</span>
                {message.status ? <span>{message.status}</span> : null}
              </div>
              <MarkdownMessage content={message.content} />
            </div>
          </article>
        )}
      />
    </div>
  );
}
