import { useEffect, useMemo, useRef, useState } from 'react';
import { MeasuredRow } from './MeasuredRow';

function findStartIndex(offsets, heights, fallbackHeight, target) {
  let low = 0;
  let high = offsets.length - 1;
  let answer = Math.max(0, offsets.length - 1);

  while (low <= high) {
    const mid = Math.floor((low + high) / 2);
    const top = offsets[mid];
    const bottom = top + (heights[mid] ?? fallbackHeight);

    if (bottom >= target) {
      answer = mid;
      high = mid - 1;
    } else {
      low = mid + 1;
    }
  }

  return answer;
}

export function VirtualList({
  rows,
  expandedMap,
  estimatedItemHeight = 92,
  overscan = 320,
  jumpRequest,
  onToggle,
}) {
  const scrollerRef = useRef(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(0);
  const [measuredHeights, setMeasuredHeights] = useState({});

  const { offsets, totalHeight } = useMemo(() => {
    const nextOffsets = [];
    let nextTotalHeight = 0;

    for (let index = 0; index < rows.length; index += 1) {
      nextOffsets[index] = nextTotalHeight;
      nextTotalHeight += measuredHeights[index] ?? estimatedItemHeight;
    }

    return {
      offsets: nextOffsets,
      totalHeight: nextTotalHeight,
    };
  }, [rows.length, measuredHeights, estimatedItemHeight]);

  const startIndex = findStartIndex(
    offsets,
    measuredHeights,
    estimatedItemHeight,
    Math.max(0, scrollTop - overscan),
  );
  const windowBottom = scrollTop + viewportHeight + overscan;
  let endIndex = startIndex;

  while (endIndex < rows.length) {
    const currentBottom =
      offsets[endIndex] + (measuredHeights[endIndex] ?? estimatedItemHeight);

    if (currentBottom >= windowBottom) {
      break;
    }

    endIndex += 1;
  }

  const safeEndIndex = Math.min(rows.length - 1, endIndex);
  const anchorIndexRef = useRef(startIndex);
  const measuredHeightsRef = useRef(measuredHeights);

  anchorIndexRef.current = startIndex;
  measuredHeightsRef.current = measuredHeights;

  const translateY = offsets[startIndex] ?? 0;
  const renderedCount = rows.length === 0 ? 0 : safeEndIndex - startIndex + 1;
  const measuredCount = Object.keys(measuredHeights).length;

  useEffect(() => {
    const node = scrollerRef.current;

    if (!node) {
      return undefined;
    }

    const syncViewport = () => {
      setViewportHeight(node.clientHeight);
    };

    syncViewport();

    const observer = new ResizeObserver(() => {
      syncViewport();
    });

    observer.observe(node);

    return () => {
      observer.disconnect();
    };
  }, []);

  useEffect(() => {
    const node = scrollerRef.current;

    if (
      !node ||
      !jumpRequest ||
      jumpRequest.index < 0 ||
      jumpRequest.index >= rows.length
    ) {
      return;
    }

    node.scrollTop =
      offsets[jumpRequest.index] ?? jumpRequest.index * estimatedItemHeight;
  }, [estimatedItemHeight, jumpRequest, offsets, rows.length]);

  function handleResize(index, nextHeight) {
    const roundedHeight = Math.ceil(nextHeight);
    const prevHeight = measuredHeightsRef.current[index] ?? estimatedItemHeight;

    if (prevHeight === roundedHeight) {
      return;
    }

    const nextIndexDelta = roundedHeight - prevHeight;
    const shouldAnchorFix = index < anchorIndexRef.current;

    if (shouldAnchorFix && scrollerRef.current) {
      const nextScrollTop = scrollerRef.current.scrollTop + nextIndexDelta;
      scrollerRef.current.scrollTop = nextScrollTop;
      setScrollTop(nextScrollTop);
    }

    setMeasuredHeights((current) => {
      if (current[index] === roundedHeight) {
        return current;
      }

      return {
        ...current,
        [index]: roundedHeight,
      };
    });
  }

  return (
    <section className="virtual-list-shell">
      <div className="metrics-grid">
        <article className="metric-card">
          <span className="metric-label">scrollTop</span>
          <strong>{Math.round(scrollTop)}px</strong>
        </article>
        <article className="metric-card">
          <span className="metric-label">viewport</span>
          <strong>{Math.round(viewportHeight)}px</strong>
        </article>
        <article className="metric-card">
          <span className="metric-label">visible range</span>
          <strong>
            {startIndex} - {safeEndIndex}
          </strong>
        </article>
        <article className="metric-card">
          <span className="metric-label">rendered rows</span>
          <strong>{renderedCount}</strong>
        </article>
        <article className="metric-card">
          <span className="metric-label">measured rows</span>
          <strong>{measuredCount}</strong>
        </article>
        <article className="metric-card">
          <span className="metric-label">total height</span>
          <strong>{Math.round(totalHeight)}px</strong>
        </article>
      </div>

      <div
        ref={scrollerRef}
        className="virtual-scroller"
        onScroll={(event) => setScrollTop(event.currentTarget.scrollTop)}
      >
        <div className="spacer" style={{ height: totalHeight }}>
          <div
            className="window-layer"
            style={{ transform: `translateY(${translateY}px)` }}
          >
            {rows.slice(startIndex, safeEndIndex + 1).map((row, localIndex) => {
              const index = startIndex + localIndex;

              return (
                <MeasuredRow
                  key={row.id}
                  index={index}
                  row={row}
                  expanded={Boolean(expandedMap[index])}
                  measuredHeight={measuredHeights[index]}
                  estimatedHeight={estimatedItemHeight}
                  onResize={handleResize}
                  onToggle={onToggle}
                />
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}
