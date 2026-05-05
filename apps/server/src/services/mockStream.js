const demoResponse = `
## Mock Stream Stress Test

This mock response is intentionally long so the stream stays open long enough
to reproduce the tail interruption issue during the final render phase.

### Reproduction Goal
- Keep the response streaming for a visibly longer time.
- Produce enough tokens that the last chunk is easy to inspect.
- Make the tail section obviously identifiable in the UI.

### Checklist
1. Open the app with mock mode enabled.
2. Send any prompt.
3. Let the assistant finish naturally.
4. Check whether the final paragraphs are fully rendered.
5. Repeat several times to compare whether the ending is stable.

### Long Narrative A
The client should receive a steady stream of small chunks. If the UI loses the
very last event, skips the decoder flush, or mishandles the closing phase, the
missing text should appear near the end of this intentionally long payload.

### Long Narrative B
We want enough text to cover multiple render cycles, multiple scroll updates,
and multiple SSE parses. A short mock response often hides boundary bugs
because the stream finishes too quickly and the final chunk lands cleanly.

### Long Narrative C
The final section of this payload contains repeated markers. Those markers make
it easier to see whether the stream stopped early, whether only part of the
last sentence appeared, or whether the UI reached the done state before the
tail text finished painting on screen.

### Code Block
\`\`\`ts
const markers = [
  'tail-check-01',
  'tail-check-02',
  'tail-check-03',
  'tail-check-04',
  'tail-check-05',
];

console.log(markers.join(' | '));
\`\`\`

### Repeated Segment 1
The quick brown fox jumps over the lazy dog. This sentence is repeated to keep
the stream alive. The quick brown fox jumps over the lazy dog. This sentence is
repeated to keep the stream alive. The quick brown fox jumps over the lazy dog.
This sentence is repeated to keep the stream alive.

### Repeated Segment 2
Streaming text should remain continuous from start to finish. Streaming text
should remain continuous from start to finish. Streaming text should remain
continuous from start to finish. Streaming text should remain continuous from
start to finish. Streaming text should remain continuous from start to finish.

### Repeated Segment 3
Boundary conditions usually hide in the last event, the last token, the last
render tick, or the final done signal. Boundary conditions usually hide in the
last event, the last token, the last render tick, or the final done signal.

### Repeated Segment 4
- checkpoint alpha
- checkpoint beta
- checkpoint gamma
- checkpoint delta
- checkpoint epsilon
- checkpoint zeta
- checkpoint eta
- checkpoint theta
- checkpoint iota
- checkpoint kappa

### Repeated Segment 5
We keep adding more paragraphs so the stream duration is no longer trivial.
We keep adding more paragraphs so the stream duration is no longer trivial.
We keep adding more paragraphs so the stream duration is no longer trivial.
We keep adding more paragraphs so the stream duration is no longer trivial.

### Repeated Segment 6
If the app truncates the end, you should notice that one of the following lines
is missing, half-rendered, or abruptly cut:

tail-marker line 01
tail-marker line 02
tail-marker line 03
tail-marker line 04
tail-marker line 05
tail-marker line 06
tail-marker line 07
tail-marker line 08
tail-marker line 09
tail-marker line 10

### Final Tail Markers
final-tail-11
final-tail-12
final-tail-13
final-tail-14
final-tail-15
final-tail-16
final-tail-17
final-tail-18
final-tail-19
final-tail-20

### Very Last Paragraph
If you can read this sentence, the mock stream likely flushed its tail
correctly. If this sentence is missing or incomplete, the ending bug has been
reproduced successfully.
`;

/**
 * In development, when no real upstream model config is available, the server
 * falls back to this mock stream so the frontend can still test SSE rendering.
 */
export async function* createMockStream({ prompt, signal }) {
  const content = prompt
    ? `${demoResponse}\n\n> Current mode: mock response. Received prompt: ${prompt}`
    : demoResponse;

  const tokens = content.split(/(\s+)/).filter(Boolean);
  let chunkCount = 0;

  for (const token of tokens) {
    throwIfAborted(signal);
    chunkCount += 1;

    if (chunkCount === 8) {
      chunkCount = 0;
      await sleep(220, signal);
    } else {
      await sleep(40, signal);
    }

    yield token;
  }
}

function sleep(ms, signal) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      cleanup();
      resolve();
    }, ms);

    const abortListener = () => {
      cleanup();
      reject(new DOMException('The request was aborted.', 'AbortError'));
    };

    const cleanup = () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', abortListener);
    };

    signal?.addEventListener('abort', abortListener);
  });
}

function throwIfAborted(signal) {
  if (signal?.aborted) {
    throw new DOMException('The request was aborted.', 'AbortError');
  }
}
