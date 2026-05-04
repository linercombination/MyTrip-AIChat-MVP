const fragments = [
  'Virtual lists only render a moving window of rows.',
  'Dynamic heights make offset calculations harder than fixed rows.',
  'ResizeObserver lets the list learn real row heights after mount.',
  'When a measured height changes, the cached offsets must update too.',
  'Overscan trades a bit more DOM for smoother scrolling.',
  'Chat and markdown UIs are classic dynamic-height list scenarios.',
];

function buildParagraph(index, repeat) {
  const lines = [];

  for (let cursor = 0; cursor < repeat; cursor += 1) {
    lines.push(fragments[(index + cursor) % fragments.length]);
  }

  return lines.join(' ');
}

export function createRows(count) {
  return Array.from({ length: count }, (_, offset) => {
    const index = offset + 1;

    return {
      id: `row-${index}`,
      title: `Row ${index}`,
      summary: buildParagraph(index, 1 + (index % 2)),
      details: buildParagraph(index + 2, 3 + (index % 5)),
    };
  });
}
