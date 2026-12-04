import type { Message, Source } from '../repositories/message.repository.js';
import type { StreamChunk } from './stream.types.js';

/** Build the terminal SSE response for an answer already persisted in history. */
export function completedStreamReplay(content: string, sources: Source[] | null): StreamChunk[] {
  const chunks: StreamChunk[] = [{ type: 'content', content }];

  if (sources && sources.length > 0) {
    chunks.push({
      type: 'done',
      content: JSON.stringify({
        sources: sources.map((source) => ({
          url: source.url,
          title: source.title,
          relevanceScore: 0,
          citationCount: 0,
          claims: [],
        })),
      }),
    });
  } else {
    chunks.push({ type: 'done', content: '' });
  }

  return chunks;
}

/** Return persisted answer chunks associated with a specific user message. */
export function completedAnswerForRequest(
  messages: Message[],
  messageId: string,
): StreamChunk[] | null {
  const userMessageIndex = messages.findIndex(
    (message) => message.id === messageId && message.role === 'user',
  );
  const assistantMessage = userMessageIndex >= 0 ? messages[userMessageIndex + 1] : undefined;
  if (!assistantMessage || assistantMessage.role !== 'assistant') return null;
  return completedStreamReplay(assistantMessage.content, assistantMessage.sources);
}
