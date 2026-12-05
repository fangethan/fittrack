import Anthropic from '@anthropic-ai/sdk';

export const client = new Anthropic(); // reads ANTHROPIC_API_KEY

export class RefusedError extends Error {}

type Effort = 'low' | 'medium' | 'high';

/**
 * One Claude call that must return JSON matching `schema`.
 * Streams under the hood so long, high-effort answers don't hit HTTP timeouts.
 */
export async function structuredCall(opts: {
  system: string;
  content: Anthropic.Beta.Messages.BetaContentBlockParam[];
  schema: Record<string, unknown>;
  effort: Effort;
}): Promise<unknown> {
  const stream = client.beta.messages.stream({
    model: 'claude-opus-5-5',
    max_tokens: 32000,
    // If a safety classifier declines, the API retries on a fallback model inside the same call.
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    thinking: { type: 'adaptive' },
    output_config: { effort: opts.effort, format: { type: 'json_schema', schema: opts.schema } },
    system: opts.system,
    messages: [{ role: 'user', content: opts.content }],
  });
  const response = await stream.finalMessage();

  if (response.stop_reason === 'refusal') throw new RefusedError('The model declined this request.');
  if (response.stop_reason === 'max_tokens') throw new Error('Response was cut off before it finished.');
  const text = response.content.find((b) => b.type === 'text');
  if (!text || text.type !== 'text') throw new Error('No text in model response.');
  return JSON.parse(text.text);
}
