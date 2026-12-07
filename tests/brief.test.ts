import { describe, it, expect, vi } from 'vitest';
import { generateBrief, MODEL } from '../src/server/briefHandler';
import { toBriefInput, deterministicBrief, briefSourceLabel } from '../src/lib/brief';
import { analyze } from '../src/lib/analyze';
import { generateDemoBatches } from '../src/lib/synthetic';

const input = toBriefInput(analyze(generateDemoBatches()));
const body = JSON.stringify(input);

describe('shift brief endpoint', () => {
  it('only sends aggregates, never batch rows', () => {
    expect(body).not.toMatch(/L2-26\d{4}-N/);
    expect(body.length).toBeLessThan(8000);
  });

  it('falls back to the deterministic brief without a key', async () => {
    const r = await generateBrief(body, undefined);
    expect(r.body.source).toBe('deterministic');
    expect(r.body.reason).toBe('no_key');
    expect(r.body.text).toBe(deterministicBrief(input));
  });

  it('uses Claude Haiku when a key is present', async () => {
    const fake = vi.fn(async () => new Response(JSON.stringify({ content: [{ type: 'text', text: 'Brief from model' }] }), { status: 200 }));
    const r = await generateBrief(body, 'sk-test', fake as unknown as typeof fetch);
    expect(r.body).toEqual({ source: MODEL, text: 'Brief from model' });
    const sent = JSON.parse((fake.mock.calls[0] as unknown as [string, RequestInit])[1].body as string);
    expect(sent.model).toBe('claude-haiku-5-5');
  });

  it('falls back when the API errors', async () => {
    const fake = vi.fn(async () => new Response('overloaded', { status: 529 }));
    const r = await generateBrief(body, 'sk-test', fake as unknown as typeof fetch);
    expect(r.body.source).toBe('deterministic');
    expect(r.body.note).toMatch(/529/);
    expect(r.body.reason).toBe('model_error');
  });

  it('a model failure is never silent: empty answers and thrown errors are marked model_error too', async () => {
    const empty = vi.fn(async () => new Response(JSON.stringify({ content: [] }), { status: 200 }));
    expect((await generateBrief(body, 'sk-test', empty as unknown as typeof fetch)).body.reason).toBe('model_error');
    const boom = vi.fn(async () => { throw new TypeError('network down'); });
    const r = await generateBrief(body, 'sk-test', boom as unknown as typeof fetch);
    expect(r.body).toMatchObject({ source: 'deterministic', reason: 'model_error', text: deterministicBrief(input) });
  });

  it('the UI label says "rules (model error)" for a failed model call and stays plain otherwise', () => {
    expect(briefSourceLabel({ source: 'deterministic', text: 't', note: 'LLM unavailable (HTTP 529)', reason: 'model_error' })).toEqual({ text: 'Source: rules (model error) · LLM unavailable (HTTP 529)', warn: true });
    expect(briefSourceLabel({ source: 'deterministic', text: 't', reason: 'unreachable' })).toEqual({ text: 'Source: rules (API not reachable)', warn: true });
    expect(briefSourceLabel({ source: 'deterministic', text: 't', note: 'No ANTHROPIC_API_KEY configured', reason: 'no_key' })).toEqual({ text: 'Source: deterministic · No ANTHROPIC_API_KEY configured', warn: false });
    expect(briefSourceLabel({ source: 'claude-haiku-5-5', text: 't' })).toEqual({ text: 'Source: claude-haiku-5-5', warn: false });
  });

  it('the brief input carries totals and recommendation texts only (no CO2e guess, no batch ids)', () => {
    expect(Object.keys(input).sort()).toEqual(['batches', 'costAtRiskEur', 'divertibleKgPerMonth', 'flagged', 'inputProcessedTonnes', 'periodDays', 'recommendations', 'topCategories', 'unaccountedPct']);
    expect(body).not.toMatch(/co2/i);
  });

  it('rejects bad input', async () => {
    expect((await generateBrief('{nope', 'k')).status).toBe(400);
    expect((await generateBrief('{"a":1}', 'k')).status).toBe(400);
    expect((await generateBrief('x'.repeat(9000), 'k')).status).toBe(413);
  });
});
