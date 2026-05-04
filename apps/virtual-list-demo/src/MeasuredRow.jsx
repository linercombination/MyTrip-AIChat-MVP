import { useLayoutEffect, useRef } from 'react';

export function MeasuredRow({
  index,
  row,
  expanded,
  measuredHeight,
  estimatedHeight,
  onResize,
  onToggle,
}) {
  const rowRef = useRef(null);

  useLayoutEffect(() => {
    const node = rowRef.current;

    if (!node) {
      return undefined;
    }

    const reportSize = () => {
      // console.log('reportSize', index,node.getBoundingClientRect());
      const nextHeight = node.getBoundingClientRect().height;
      onResize(index, nextHeight);
    };

    reportSize();
    //ResizeObserver 监听元素尺寸变化
    const observer = new ResizeObserver(reportSize);
    observer.observe(node);

    return () => {
      observer.disconnect();
    };
  }, [index, expanded,onResize]);

  return (
    <article ref={rowRef} className="demo-row">
      <div className="demo-row-head">
        <div>
          <p className="row-kicker">{row.title}</p>
          <h3>{expanded ? 'Dynamic height item' : 'Collapsed dynamic item'}</h3>
        </div>
        <button type="button" className="ghost-button" onClick={() => onToggle(index)}>
          {expanded ? 'Collapse' : 'Expand'}
        </button>
      </div>

      <p className="row-copy">{row.summary}</p>

      {expanded ? (
        <div className="row-details">
          <p>{row.details}</p>
          <p>{row.details}</p>
        </div>
      ) : null}

      <div className="row-meta">
        <span>estimated: {Math.round(estimatedHeight)}px</span>
        <span>measured: {Math.round(measuredHeight ?? estimatedHeight)}px</span>
      </div>
    </article>
  );
}
