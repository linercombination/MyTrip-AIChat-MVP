import { ResponseModeSwitch } from './ResponseModeSwitch';

export function ChatComposer({
  value,
  onChange,
  onSubmit,
  onStop,
  isStreaming,
  responseMode,
  onResponseModeChange,
}) {
  return (
    <form
      className="composer"
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit();
      }}
    >
      <ResponseModeSwitch
        value={responseMode}
        onChange={onResponseModeChange}
        disabled={isStreaming}
      />

      <textarea
        className="composer-input"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          // Enter 直接发送，Shift + Enter 换行，符合常见聊天输入习惯。
          if (event.key === 'Enter' && !event.shiftKey) {
            event.preventDefault();
            onSubmit();
          }
        }}
        placeholder="输入你的旅行问题，支持复杂上下文。"
        rows={4}
      />

      <div className="composer-actions">
        <p className="composer-hint">Enter 发送，Shift + Enter 换行</p>
        <div className="composer-buttons">
          {/* 只有请求仍在进行时才显示中断按钮，避免界面出现无效操作。 */}
          {isStreaming ? (
            <button className="danger-button" onClick={onStop} type="button">
              手动中断
            </button>
          ) : null}
          <button className="primary-button" type="submit">
            发送消息
          </button>
        </div>
      </div>
    </form>
  );
}
