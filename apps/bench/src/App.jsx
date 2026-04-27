import { useEffect, useMemo, useRef, useState } from 'react';
import { Virtuoso } from 'react-virtuoso';
import { createMessages } from './data';
import { MarkdownMessage } from './MarkdownMessage';

const countOptions = [50, 200, 1000];

function formatBytes(value) {
  if (!Number.isFinite(value)) {
    return 'n/a';
  }

  if (value < 1024 * 1024) {
    return `${(value / 1024).toFixed(1)} KB`;
  }

  return `${(value / (1024 * 1024)).toFixed(2)} MB`;
}

function StatCard({ label, value, hint }) {
  return (
    <article className="stat-card">
      <span className="stat-label">{label}</span>
      <strong className="stat-value">{value}</strong>
      <span className="stat-hint">{hint}</span>
    </article>
  );
}

function MessageRow({ message }) {
  return (
    <article className={`bench-message-row is-${message.role}`}>
      <div className="bench-bubble">
        <div className="bench-meta">
          <span>{message.role}</span>
          <span>{message.status}</span>
        </div>
        <MarkdownMessage content={message.content} />
      </div>
    </article>
  );
}

function PlainList({ messages }) {
  return (
    <div className="plain-list-scroll">
      <div className="plain-list">
        {messages.map((message) => (
          <MessageRow key={message.id} message={message} />
        ))}
      </div>
    </div>
  );
}

function VirtualList({ messages }) {
  return (
    <Virtuoso
      className="virtuoso-list"
      data={messages}
      followOutput={false}
      overscan={320}
      increaseViewportBy={{ top: 240, bottom: 320 }}
      computeItemKey={(_, message) => message.id}
      itemContent={(_, message) => <MessageRow message={message} />}
    />
  );
}

export default function App() {
  const [mode, setMode] = useState('virtual');
  const [messageCount, setMessageCount] = useState(200);
  const [stats, setStats] = useState({
    renderedRows: 0,
    totalNodes: 0,
    usedHeap: null,
    totalHeap: null,
  });
  const hostRef = useRef(null);

  const messages = useMemo(() => createMessages(messageCount), [messageCount]);

  useEffect(() => {
    const sample = () => {
      const host = hostRef.current;

      if (!host) {
        return;
      }

      const renderedRows = host.querySelectorAll('.bench-message-row').length;
      const totalNodes = host.querySelectorAll('*').length;
      const memory = window.performance?.memory;

      setStats({
        renderedRows,
        totalNodes,
        usedHeap: memory?.usedJSHeapSize ?? null,
        totalHeap: memory?.totalJSHeapSize ?? null,
      });
    };

    sample();

    const observer = new MutationObserver(sample);
    observer.observe(hostRef.current, {
      childList: true,
      subtree: true,
    });

    const intervalId = window.setInterval(sample, 1000);
    window.addEventListener('resize', sample);

    return () => {
      observer.disconnect();
      window.clearInterval(intervalId);
      window.removeEventListener('resize', sample);
    };
  }, [mode, messageCount]);

  return (
    <div className="bench-shell">
      <div className="bench-hero">
        <div>
          <p className="eyebrow">Benchmark App</p>
          <h1>Virtual list memory benchmark</h1>
          <p className="hero-copy">
            Compare a virtualized chat list and a plain mapped list with the same 200
            markdown-heavy messages. Watch DOM nodes and heap size while toggling modes.
          </p>
        </div>

        <div className="control-panel">
          <div className="toggle-group">
            <button
              type="button"
              className={mode === 'virtual' ? 'is-active' : ''}
              onClick={() => setMode('virtual')}
            >
              Virtualized
            </button>
            <button
              type="button"
              className={mode === 'plain' ? 'is-active' : ''}
              onClick={() => setMode('plain')}
            >
              Plain map
            </button>
          </div>

          <div className="toggle-group">
            {countOptions.map((count) => (
              <button
                key={count}
                type="button"
                className={messageCount === count ? 'is-active' : ''}
                onClick={() => setMessageCount(count)}
              >
                {count} items
              </button>
            ))}
          </div>
        </div>
      </div>

      <section className="stats-grid">
        <StatCard
          label="mode"
          value={mode}
          hint="Only one list mode is mounted at a time."
        />
        <StatCard
          label="dataset"
          value={`${messageCount} messages`}
          hint="Default target is 200 items."
        />
        <StatCard
          label="rendered rows"
          value={String(stats.renderedRows)}
          hint="Rows currently mounted in the DOM."
        />
        <StatCard
          label="DOM nodes"
          value={String(stats.totalNodes)}
          hint="Quick page-level DOM size estimate."
        />
        <StatCard
          label="used JS heap"
          value={formatBytes(stats.usedHeap)}
          hint="From Chrome performance.memory when available."
        />
        <StatCard
          label="total JS heap"
          value={formatBytes(stats.totalHeap)}
          hint="Use DevTools Memory for accurate snapshots."
        />
      </section>

      <section className="instruction-panel">
        <h2>How to measure</h2>
        <ol>
          <li>Open this page in Chrome and keep the item count at 200 first.</li>
          <li>Open DevTools and enable Performance monitor.</li>
          <li>Switch between Virtualized and Plain map after the UI becomes idle.</li>
          <li>Compare JS heap size, DOM Nodes, and rendered rows.</li>
          <li>Use the Memory tab and Heap snapshot for a precise diff after forcing GC.</li>
        </ol>
      </section>

      <section className="list-panel">
        <div className="list-panel-header">
          <div>
            <p className="eyebrow">Live Surface</p>
            <h2>{mode === 'virtual' ? 'react-virtuoso list' : 'plain array.map list'}</h2>
          </div>
          <div className="legend">
            <span>overscan 320</span>
            <span>viewport buffer 240 / 320</span>
          </div>
        </div>

        <div ref={hostRef} className="list-host">
          {mode === 'virtual' ? <VirtualList messages={messages} /> : <PlainList messages={messages} />}
        </div>
      </section>
    </div>
  );
}
