// Stands in for Anthropic's address with answers that were written down before. It proves nothing about a model.

/** One answer as the maker streams it. A turn is { say?, calls?: [name, input][], stop?, usage? }. */
export function answerOf({ say, calls = [], stop = calls.length ? 'tool_use' : 'end_turn', usage = {} }, number = 1) {
  const events = [];
  const send = (type, data) => events.push(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`);
  send('message_start', { message: {
    id: `msg_${number}`, type: 'message', role: 'assistant', model: 'scripted', content: [], stop_reason: null, stop_sequence: null,
    usage: { input_tokens: 0, cache_creation_input_tokens: 0, cache_read_input_tokens: 0, ...usage, output_tokens: 0 },
  } });
  let index = 0;
  if (say) {
    send('content_block_start', { index, content_block: { type: 'text', text: '' } });
    send('content_block_delta', { index, delta: { type: 'text_delta', text: say } });
    send('content_block_stop', { index: index++ });
  }
  calls.forEach(([name, input], i) => {
    send('content_block_start', { index, content_block: { type: 'tool_use', id: `toolu_${number}_${i}`, name, input: {} } });
    send('content_block_delta', { index, delta: { type: 'input_json_delta', partial_json: JSON.stringify(input) } });
    send('content_block_stop', { index: index++ });
  });
  send('message_delta', { delta: { stop_reason: stop, stop_sequence: null }, usage: { output_tokens: usage.output_tokens ?? 0 } });
  send('message_stop', {});
  return events.join('');
}
export const refusal = (status, message, type = 'error') => ({ status, body: JSON.stringify({ type: 'error', error: { type, message } }) });
