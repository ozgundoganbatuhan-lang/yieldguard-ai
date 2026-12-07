import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { classifyNotes } from '../src/server/classifyHandler';
import { combineWithLlm, parseLlmLabels, NOTE_SYSTEM_PROMPT, MAX_NOTES_PER_CALL } from '../src/lib/noteLlm';
import { classifyNote, defaultModel } from '../src/lib/classifier';
import { briefSourceLabel } from '../src/lib/brief';
import { resetMemoryBudget, setCounterStore } from '../src/server/aiBudget';
import { devKey } from '../src/server/devKey';

const { model } = defaultModel();
const body = JSON.stringify({ notes: ['green spots on crust', 'made 40 trays more than the order book'] });
const answer = (labels: unknown) => new Response(JSON.stringify({ stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify({ labels }) }] }), { status: 200 });
const good = [{ i: 0, category: 'unsafe', hazard: true }, { i: 1, category: 'overproduction', hazard: false }];
const asFetch = (f: unknown) => f as typeof fetch;

describe('Claude Haiku note classifier endpoint', () => {
  beforeEach(() => { resetMemoryBudget(); setCounterStore(null); delete process.env.AI_DAILY_CAP; });
  afterEach(() => { setCounterStore(undefined); delete process.env.AI_DAILY_CAP; });

  it('without a key it returns no labels and the reason, and never calls the API', async () => {
    const fake = vi.fn();
    const r = await classifyNotes(body, undefined, asFetch(fake));
    expect(r.body).toMatchObject({ source: 'rules', labels: null, reason: 'no_key' });
    expect(fake).not.toHaveBeenCalled();
  });

  it('with a key it asks claude-haiku-5-5 for strict JSON and returns one label per note', async () => {
    const fake = vi.fn(async () => answer(good));
    const r = await classifyNotes(body, 'sk-test', asFetch(fake));
    expect(r.body).toEqual({ source: 'claude-haiku-5-5', labels: [{ category: 'unsafe', hazard: true }, { category: 'overproduction', hazard: false }] });
    const [url, init] = fake.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://api.anthropic.com/v1/messages');
    const sent = JSON.parse(init.body as string);
    expect(sent.model).toBe('claude-haiku-5-5');
    expect(sent.output_config.format.type).toBe('json_schema');
    expect(sent.system).toBe(NOTE_SYSTEM_PROMPT);
    expect(sent.messages[0].content).toContain('green spots on crust');
  });

  it('labels come back in note order even if the model answers out of order', async () => {
    const fake = vi.fn(async () => answer([good[1], good[0]]));
    const r = await classifyNotes(body, 'sk-test', asFetch(fake));
    expect(r.body.labels?.map((l) => l.category)).toEqual(['unsafe', 'overproduction']);
  });

  it.each([
    ['HTTP error', async () => new Response('overloaded', { status: 529 })],
    ['not JSON', async () => new Response(JSON.stringify({ content: [{ type: 'text', text: 'Sure! unsafe, overproduction' }] }), { status: 200 })],
    ['a label missing', async () => answer([good[0]])],
    ['unknown stream', async () => answer([good[0], { i: 1, category: 'donate_it', hazard: false }])],
    ['duplicate index', async () => answer([good[0], { ...good[1], i: 0 }])],
    ['refusal', async () => new Response(JSON.stringify({ stop_reason: 'refusal', content: [] }), { status: 200 })],
    ['thrown network error', async () => { throw new TypeError('network down'); }],
  ])('visible fallback on %s: no labels, reason model_error', async (_name, impl) => {
    const r = await classifyNotes(body, 'sk-test', asFetch(vi.fn(impl)));
    expect(r.status).toBe(200);
    expect(r.body.labels).toBeNull();
    expect(r.body.reason).toBe('model_error');
    expect(briefSourceLabel({ source: r.body.source, text: '', note: r.body.note, reason: r.body.reason })).toMatchObject({ warn: true, text: expect.stringContaining('Source: rules (model error)') });
  });

  it('respects the global daily cap (AI_DAILY_CAP=0 switches the model off)', async () => {
    process.env.AI_DAILY_CAP = '0';
    const fake = vi.fn(async () => answer(good));
    const r = await classifyNotes(body, 'sk-test', asFetch(fake));
    expect(r.body).toMatchObject({ labels: null, reason: 'limit', limit: 'daily' });
    expect(fake).not.toHaveBeenCalled();
  });

  it('rejects bad input', async () => {
    expect((await classifyNotes('{nope', 'k')).status).toBe(400);
    expect((await classifyNotes(JSON.stringify({ notes: [] }), 'k')).status).toBe(400);
    expect((await classifyNotes(JSON.stringify({ notes: Array(MAX_NOTES_PER_CALL + 1).fill('x') }), 'k')).status).toBe(400);
    expect((await classifyNotes(JSON.stringify({ notes: ['x'.repeat(201)] }), 'k')).status).toBe(400);
    expect((await classifyNotes(JSON.stringify({ notes: [42] }), 'k')).status).toBe(400);
    expect((await classifyNotes('x'.repeat(9000), 'k')).status).toBe(413);
  });

  it('the key is read only through the env gating', () => {
    expect(devKey({ ANTHROPIC_API_KEY: 'k', YIELDGUARD_NO_LLM: '1' })).toBeUndefined();
    expect(devKey({ ANTHROPIC_API_KEY: 'k' })).toBe('k');
    expect(devKey({})).toBeUndefined(); // the local key file is not read unless YIELDGUARD_USE_LOCAL_KEY=1
  });
});

describe('strict parser and combination rule', () => {
  it('parses only complete, valid answers', () => {
    expect(parseLlmLabels(JSON.stringify({ labels: good }), 2)).toHaveLength(2);
    expect(parseLlmLabels('```json\n' + JSON.stringify({ labels: good }) + '\n```', 2)).toHaveLength(2);
    expect(parseLlmLabels(JSON.stringify({ labels: good }), 3)).toBeNull();
    expect(parseLlmLabels(JSON.stringify({ labels: [{ i: 0, category: 'unsafe', hazard: 'yes' }] }), 1)).toBeNull();
    expect(parseLlmLabels('[]', 0)).toBeNull();
  });

  it('a strong lexicon hazard is never cleared by the model, but the disagreement goes to a person', () => {
    const rule = classifyNote(model, 'green spots on crust');
    const d = combineWithLlm(rule, { category: 'off_spec', hazard: false });
    expect(d).toMatchObject({ category: 'unsafe', needsReview: true, source: 'rules+llm' });
    expect(combineWithLlm(rule, { category: 'unsafe', hazard: true })).toMatchObject({ category: 'unsafe', needsReview: false });
  });

  it('the model can add an unsafe flag the lexicon missed (category or hazard flag)', () => {
    const rule = classifyNote(model, 'made 40 trays more than the order book');
    expect(rule.category).toBe('overproduction');
    expect(combineWithLlm(rule, { category: 'unsafe', hazard: true })).toMatchObject({ category: 'unsafe', needsReview: true });
    expect(combineWithLlm(rule, { category: 'overproduction', hazard: true })).toMatchObject({ category: 'unsafe', needsReview: true });
  });

  it('otherwise the model stream is used; a confident lexicon decision that differs is reviewed', () => {
    const rule = classifyNote(model, 'made 40 trays more than the order book');
    expect(combineWithLlm(rule, { category: 'overproduction', hazard: false })).toMatchObject({ category: 'overproduction', needsReview: false });
    expect(combineWithLlm(rule, { category: 'off_spec', hazard: false })).toMatchObject({ category: 'off_spec', needsReview: true });
    const vague = classifyNote(model, 'zzz qqq xyzzy');
    expect(combineWithLlm(vague, { category: 'expired', hazard: false })).toMatchObject({ category: 'expired', needsReview: false, source: 'rules+llm' });
  });
});
