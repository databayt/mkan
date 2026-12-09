/**
 * Lever 15 — the comments pass's decisions (scripts/crm/tiktok-comments-pure.ts): which comment is a question we
 * answer, in which language, the one reply, and the budget. The page reading is not tested here (it needs the vault Chrome).
 */
import { describe, expect, it } from 'vitest';

import { COMMENTS_PER_DAY, afterReply, classifyComment, commentRoom, commentKey, commentReply, commentsOn, emptyCommentState, kigaliDay, planReplies, type CommentState, type SeenComment } from '../../scripts/crm/tiktok-comments-pure';

const T = Date.parse('2026-12-01T10:00:00Z');
const c = (text: string, over: Partial<SeenComment> = {}): SeenComment => ({ videoId: '7700000000000000001', author: 'viewer1', text, ...over });
const codeOf = (v: string) => (v === '7700000000000000001' ? '72' : v === '7700000000000000002' ? 'K6972' : null);

describe('classifyComment', () => {
  it.each([
    ['how much?', 'price', 'en'],
    ['Price please', 'price', 'en'],
    ['What is the rent per month', 'price', 'en'],
    ['ni angahe?', 'price', 'rw'],
    ['Igiciro ni ikihe', 'price', 'rw'],
    ['combien par mois ?', 'price', 'fr'],
    ['Quel est le loyer', 'price', 'fr'],
    ['where is this', 'place', 'en'],
    ['which area?', 'place', 'en'],
    ['ni he iyi nzu?', 'place', 'rw'],
    ['Où se trouve cette maison', 'place', 'fr'],
    ['adresse svp', 'place', 'fr'],
    ['is it still available', 'free', 'en'],
    ['Iracyahari?', 'free', 'rw'],
    ['toujours disponible ?', 'free', 'fr'],
    ['I am interested', 'contact', 'en'],
    ['nimero yawe?', 'contact', 'rw'],
    ['numéro svp', 'contact', 'fr'],
  ])('%s → %s (%s)', (text, kind, lang) => {
    expect(classifyComment(text)).toEqual({ kind, lang });
  });
  it.each(['nice house', 'beautiful 😍', '🔥🔥🔥', 'ok', 'follow me back', 'call 0788123456 for price', 'visit www.example.com how much', 'dm @someone how much', 'a'.repeat(300), '', null, undefined])('%s is not answered', (text) => {
    expect(classifyComment(text as string)).toBeNull();
  });
  it('price beats a bare contact ask', () => {
    expect(classifyComment('how much, send me the number')?.kind).toBe('price');
  });
});

describe('commentReply — the code and the WhatsApp number', () => {
  it('says the same two things in each language', () => {
    expect(commentReply('72')).toBe('Send 72 on WhatsApp chat (no calls): wa.me/250780984777?text=send%2072%20s%3Atiktok');
    expect(commentReply('K6972', 'rw')).toBe('Ohereza K6972 kuri WhatsApp (ntitwakira): wa.me/250780984777?text=send%20K6972%20s%3Atiktok');
    expect(commentReply('72', 'fr')).toBe('Envoyez 72 sur WhatsApp (pas d\'appels): wa.me/250780984777?text=send%2072%20s%3Atiktok');
  });
});

describe('planReplies', () => {
  const own = 'mkan.rw';
  it('answers a new question once, with that video’s code', () => {
    const p = planReplies([c('how much?'), c('how much?'), c('nice')], emptyCommentState(), { own, codeOf, now: T });
    expect(p).toHaveLength(1);
    expect(p[0]!.text).toBe('Send 72 on WhatsApp chat (no calls): wa.me/250780984777?text=send%2072%20s%3Atiktok');
  });
  it('uses the K code for a video that has no short one, and skips a video it has no code for', () => {
    const p = planReplies([c('price?', { videoId: '7700000000000000002' }), c('price?', { videoId: '7700000000000000009' })], emptyCommentState(), { own, codeOf, now: T });
    expect(p.map((x) => x.text)).toEqual(['Send K6972 on WhatsApp chat (no calls): wa.me/250780984777?text=send%20K6972%20s%3Atiktok']);
  });
  it('leaves our own comments, replies under comments, and answered comments alone', () => {
    const answered = c('how much?', { author: 'old' });
    const state: CommentState = { day: kigaliDay(T), n: 1, replied: { [commentKey(answered)]: new Date(T).toISOString() } };
    const p = planReplies([c('how much?', { author: 'Mkan.rw' }), c('how much?', { author: '@mkan.rw' }), c('where?', { isReply: true }), answered], state, { own, codeOf, now: T });
    expect(p).toEqual([]);
  });
  it('stops at 20 a Kigali day, counting what a pass already sent, and starts again the next day', () => {
    const many = Array.from({ length: 30 }, (_, i) => c('how much?', { author: `viewer${i}` }));
    expect(planReplies(many, emptyCommentState(), { own, codeOf, now: T })).toHaveLength(COMMENTS_PER_DAY);
    const state: CommentState = { day: kigaliDay(T), n: 17, replied: {} };
    expect(planReplies(many, state, { own, codeOf, now: T })).toHaveLength(3);
    expect(planReplies(many, { ...state, n: 20 }, { own, codeOf, now: T })).toHaveLength(0);
    expect(planReplies(many, { ...state, n: 20 }, { own, codeOf, now: T + 86_400_000 })).toHaveLength(COMMENTS_PER_DAY);
  });
  it('the Kigali day turns at 22:00 UTC', () => {
    expect(kigaliDay(Date.parse('2026-12-01T21:59:00Z'))).toBe('2026-12-01');
    expect(kigaliDay(Date.parse('2026-12-01T22:00:00Z'))).toBe('2026-12-02');
  });
});

describe('commentRoom', () => {
  it('is what is left of today’s 20', () => {
    expect(commentRoom(emptyCommentState(), T)).toBe(20);
    expect(commentRoom({ day: kigaliDay(T), n: 5, replied: {} }, T)).toBe(15);
    expect(commentRoom({ day: kigaliDay(T), n: 25, replied: {} }, T)).toBe(0);
    expect(commentRoom({ day: '2026-11-30', n: 20, replied: {} }, T)).toBe(20);
  });
});

describe('afterReply', () => {
  it('counts the reply for the day and remembers the comment', () => {
    const a = c('how much?');
    const s1 = afterReply(emptyCommentState(), commentKey(a), T);
    expect(s1).toMatchObject({ day: '2026-12-01', n: 1 });
    expect(planReplies([a], s1, { own: 'x', codeOf, now: T })).toEqual([]);
    expect(afterReply(s1, 'k2', T).n).toBe(2);
    expect(afterReply(s1, 'k2', T + 86_400_000).n).toBe(1);
  });
  it('forgets answers older than a month', () => {
    const old: CommentState = { day: '2026-10-01', n: 3, replied: { a: '2026-10-01T00:00:00.000Z' } };
    expect(Object.keys(afterReply(old, 'b', T).replied)).toEqual(['b']);
  });
});

describe('the flag', () => {
  it('is off unless TIKTOK_COMMENTS=1', () => {
    expect(commentsOn({})).toBe(false);
    expect(commentsOn({ TIKTOK_COMMENTS: '1' })).toBe(true);
  });
});
