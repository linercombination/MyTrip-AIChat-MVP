import { useState } from 'react';
import { createRows } from './mockData';
import { VirtualList } from './VirtualList';

const rowOptions = [200, 1000];

export default function App() {
  const [rowCount, setRowCount] = useState(200);
  const [jumpRequest, setJumpRequest] = useState(null);
  const [expandedMap, setExpandedMap] = useState({});

  const rows = createRows(rowCount);

  function toggleRow(index) {
    setExpandedMap((current) => ({
      ...current,
      [index]: !current[index],
    }));
  }

  function collapseAll() {
    setExpandedMap({});
  }

  function expandRandomRow() {
    const index = Math.floor(Math.random() * rowCount);

    setExpandedMap((current) => ({
      ...current,
      [index]: !current[index],
    }));
    setJumpRequest({
      index,
      nonce: Date.now(),
    });
  }

  return (
    <div className="app-shell">
      <header className="hero">
        <div>
          <p className="eyebrow">Principle Demo</p>
          <h1>Virtual list with manual windowing and ResizeObserver</h1>
          <p className="hero-copy">
            This demo deliberately avoids third-party virtualization libraries. It
            estimates row height first, renders only a moving window, then uses
            ResizeObserver to write real heights back into the cache.
          </p>
        </div>

        <div className="control-stack">
          <div className="chip-row">
            {rowOptions.map((count) => (
              <button
                key={count}
                type="button"
                className={rowCount === count ? 'chip-button is-active' : 'chip-button'}
                onClick={() => {
                  setRowCount(count);
                  setExpandedMap({});
                  setJumpRequest(null);
                }}
              >
                {count} rows
              </button>
            ))}
          </div>

          <div className="chip-row">
            <button
              type="button"
              className="chip-button"
              onClick={() => setJumpRequest({ index: 0, nonce: Date.now() })}
            >
              Jump top
            </button>
            <button
              type="button"
              className="chip-button"
              onClick={() =>
                setJumpRequest({
                  index: Math.floor(rowCount / 2),
                  nonce: Date.now(),
                })
              }
            >
              Jump middle
            </button>
            <button
              type="button"
              className="chip-button"
              onClick={expandRandomRow}
            >
              Toggle random row
            </button>
            <button type="button" className="chip-button" onClick={collapseAll}>
              Collapse all
            </button>
          </div>
        </div>
      </header>

      <section className="explain-panel">
        <h2>What to observe</h2>
        <ol>
          <li>Scroll quickly and watch how only a small window of rows stays mounted.</li>
          <li>Compare rendered rows with the total row count.</li>
          <li>Expand a row and watch the measured height update immediately.</li>
          <li>Jump to the middle and notice that the list still renders only nearby rows.</li>
        </ol>
      </section>

      <VirtualList
        rows={rows}
        expandedMap={expandedMap}
        jumpRequest={jumpRequest}
        onToggle={toggleRow}
      />
    </div>
  );
}
