const roles = ['assistant', 'user'];

function buildCodeBlock(index) {
  return [
    '```js',
    `const itinerary${index} = {`,
    `  day: ${index % 7},`,
    `  city: "City ${index % 12}",`,
    `  budget: ${80 + (index % 5) * 35},`,
    '};',
    '',
    `console.log(itinerary${index});`,
    '```',
  ].join('\n');
}

function buildList(index) {
  return [
    `- checkpoint ${index}: compare DOM nodes`,
    `- checkpoint ${index}: compare JS heap size`,
    `- checkpoint ${index}: compare scroll smoothness`,
  ].join('\n');
}

function buildMessageContent(index) {
  const intro = `### Message ${index}\nThis benchmark entry keeps the same markdown rendering path as the main app.`;
  const paragraph =
    'A longer message creates more nested DOM, more text nodes, and more markdown elements. ' +
    'That makes the difference between a virtualized list and a fully rendered list easier to observe in DevTools.';
  const quote =
    '> Watch JS heap size, DOM Nodes, and the number of rendered message rows while switching between modes.';
  const table = [
    '| Metric | Value |',
    '| --- | --- |',
    `| index | ${index} |`,
    `| bucket | ${index % 8} |`,
    `| weight | ${(index % 4) + 1}x |`,
  ].join('\n');

  return [intro, paragraph, buildList(index), quote, table, buildCodeBlock(index)].join(
    '\n\n',
  );
}

export function createMessages(count) {
  return Array.from({ length: count }, (_, offset) => {
    const index = offset + 1;

    return {
      id: `message-${index}`,
      role: roles[index % roles.length],
      status: index % 9 === 0 ? 'streaming' : 'done',
      content: buildMessageContent(index),
    };
  });
}
