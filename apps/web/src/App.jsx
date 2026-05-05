import { useEffect, useMemo, useState } from 'react';
import { ChatComposer } from './components/ChatComposer';
import { ChatHeader } from './components/ChatHeader';
import { MessageList } from './components/MessageList';
import { SettingsDialog } from './components/SettingsDialog';
import { useChatController } from './hooks/useChatController';
import { useAppStore } from './store/useAppStore';

const quickPrompts = [
  {
    id: 'city-plan',
    label: '城市行程规划',
    prompt:
      '帮我规划一次 3 天 2 晚的成都旅行，包含每日路线、美食推荐、交通方式和预算建议。',
  },
  {
    id: 'budget-plan',
    label: '预算控制方案',
    prompt: '我想去上海玩 2 天，预算 1500 元以内，请给我一份高性价比行程安排。',
  },
  {
    id: 'packing-list',
    label: '出行清单',
    prompt:
      '我要去云南旅行 5 天，请根据早晚温差、徒步和拍照场景给我一份详细打包清单。',
  },
  {
    id: 'visa-guide',
    label: '出境准备',
    prompt:
      '请帮我整理日本自由行前的准备事项，包含签证材料、网络、支付、交通卡和注意事项。',
  },
];

function App() {
  const theme = useAppStore((state) => state.theme);
  const isSettingsOpen = useAppStore((state) => state.isSettingsOpen);
  const runtimeSettings = useAppStore((state) => state.runtimeSettings);
  const connectionState = useAppStore((state) => state.connectionState);
  const retryMeta = useAppStore((state) => state.retryMeta);
  const summaryFallbackToastShown = useAppStore(
    (state) => state.summaryFallbackToastShown,
  );
  const setTheme = useAppStore((state) => state.setTheme);
  const openSettings = useAppStore((state) => state.openSettings);
  const closeSettings = useAppStore((state) => state.closeSettings);
  const saveRuntimeSettings = useAppStore((state) => state.saveRuntimeSettings);
  const setResponseMode = useAppStore((state) => state.setResponseMode);
  const setComposerValue = useAppStore((state) => state.setComposerValue);
  const [toastVisible, setToastVisible] = useState(false);

  useEffect(() => {
    if (!summaryFallbackToastShown) {
      return undefined;
    }
    setToastVisible(true);
    const timer = setTimeout(() => setToastVisible(false), 4000);
    return () => clearTimeout(timer);
  }, [summaryFallbackToastShown]);
  const {
    messages,
    composerValue,
    isStreaming,
    sendMessage,
    stopStreaming,
    runDemoPrompt,
  } = useChatController();

  const themeLabel = useMemo(
    () => (theme === 'light' ? '切换深色' : '切换浅色'),
    [theme],
  );

  return (
    <div className="app-shell" data-theme={theme}>
      <div className="app-backdrop" />
      <main className="workspace">
        <ChatHeader
          isStreaming={isStreaming}
          connectionState={connectionState}
          retryMeta={retryMeta}
          onRunDemo={runDemoPrompt}
          onOpenSettings={openSettings}
          onToggleTheme={() =>
            setTheme((current) => (current === 'light' ? 'dark' : 'light'))
          }
          themeLabel={themeLabel}
        />

        {/* 对话区只处理聊天内容；主题、设置和网络状态都从外层 store 注入。 */}
        <section className="chat-panel">
          <MessageList
            messages={messages}
            quickPrompts={quickPrompts}
            onSelectPrompt={setComposerValue}
            onRunPrompt={sendMessage}
          />
          <ChatComposer
            value={composerValue}
            onChange={setComposerValue}
            onSubmit={() => sendMessage()}
            onStop={stopStreaming}
            isStreaming={isStreaming}
            responseMode={runtimeSettings.responseMode}
            onResponseModeChange={setResponseMode}
          />
        </section>
      </main>

      <SettingsDialog
        isOpen={isSettingsOpen}
        initialSettings={runtimeSettings}
        onClose={closeSettings}
        onSave={saveRuntimeSettings}
      />

      {toastVisible ? (
        <div className="app-toast" role="status" aria-live="polite">
          摘要失败，已使用截断模式
        </div>
      ) : null}
    </div>
  );
}

export default App;
