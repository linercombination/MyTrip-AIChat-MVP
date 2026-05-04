export function ChatHeader({
  isStreaming,
  connectionState,
  retryMeta,
  onRunDemo,
  onOpenSettings,
  onToggleTheme,
  themeLabel,
}) {
  const retryLabel = retryMeta.scope === 'upstream' ? '服务端重试' : '前端重试';
  const retryDelayText =
    retryMeta.delayMs > 0
      ? ` / ${Math.round(retryMeta.delayMs / 100) / 10}s`
      : '';
  const retryText =
    retryMeta.attempt > 0
      ? `${retryLabel} ${retryMeta.attempt} / ${retryMeta.maxAttempts}${retryDelayText}`
      : '重试待命';

  return (
    <header className="chat-header">
      <div>
        <p className="eyebrow">v1.0.0</p>
        <h1>MyTrip 你的旅行小助手</h1>
        <p className="subtitle">
          我可以帮助你规划旅行，推荐景点，制定行程，以及回答关于旅行的问题。
        </p>
      </div>

      <div className="header-actions">
        <div className="status-card">
          <span className={`status-dot is-${connectionState}`} />
          <div>
            <strong>{getStatusTitle({ isStreaming, connectionState })}</strong>
            <p>{retryText}</p>
          </div>
        </div>

        <button className="secondary-button" onClick={onRunDemo} type="button">
          运行 Demo
        </button>
        <button
          className="secondary-button"
          onClick={onOpenSettings}
          type="button"
        >
          模型设置
        </button>
        <button
          className="secondary-button"
          onClick={onToggleTheme}
          type="button"
        >
          {themeLabel}
        </button>
      </div>
    </header>
  );
}

function getStatusTitle({ isStreaming, connectionState }) {
  if (connectionState === 'retrying') {
    return '前端重试中';
  }

  if (connectionState === 'upstream-retrying') {
    return '服务端重试中';
  }

  if (isStreaming) {
    return '流式响应中';
  }

  return '空闲';
}
