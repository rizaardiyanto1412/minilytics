import { expect, it } from 'vitest';
import { ingest } from '../src/worker/collect';
import type { Site } from '../src/worker/env';
import { resolveRange } from '../src/worker/lib/time';
import { breakdown, parseFilters } from '../src/worker/stats';
import { fakeD1 } from './d1';

it('attributes goals to translated sessions and keeps targets paired with their pages', async () => {
  const { db, sql } = fakeD1();
  const site = { id: 'site', domain: 'example.com' } as Site;
  const now = Date.now();
  const geo = { country: null, region: null, city: null, lat: null, lon: null };
  const visit = { w: site.id, vid: 'visitor1', sid: 'session1', u: 'https://example.com/' };
  async function send(t: string, fields: Partial<Parameters<typeof ingest>[2]>) {
    const body = { ...visit, t, ...fields };
    await ingest(db, site, body, new URL(body.u), 'Chrome', geo, now);
  }
  await send('pageview', { language: 'pt-br' });
  await send('translation', { target_language: 'ES' });
  await send('pageview', { u: 'https://example.com/help' });
  await send('translation', { u: 'https://example.com/help?secret=abc', target_language: 'invalid tag' });
  await send('goal', { n: 'signup_completed' });
  await send('pageview', { sid: 'session2', vid: 'visitor2', language: 'invalid tag' });
  await send('goal', { sid: 'session2', vid: 'visitor2', n: 'signup_completed' });
  expect(sql.prepare("SELECT pageviews, goals, language FROM sessions WHERE id = 'session1'").get())
    .toEqual({ pageviews: 2, goals: 1, language: 'pt-BR' });
  const range = resolveRange({ period: '24h' }, 'UTC', 0, now + 1000);
  const rows = (dim: string, filter = {}) =>
    breakdown({ db, site, range, offset: 0, filters: parseFilters(JSON.stringify(filter)) }, dim);
  expect(await rows('goal', { translation: '*' })).toMatchObject([{ label: 'signup_completed', visitors: 1 }]);
  expect(await rows('language', { translation: 'es' })).toMatchObject([{ label: 'pt-BR', visitors: 1 }]);
  expect(await rows('translation', { translated_page: '/help' })).toMatchObject([{ label: null }]);
  expect(await rows('translated_page', { translation: 'es' })).toMatchObject([{ label: '/' }]);
  expect(await rows('translated_page', { translation: '' })).toMatchObject([{ label: '/help' }]);
  expect(await rows('goal', { translation: 'es' })).toMatchObject([{ label: 'signup_completed', visitors: 1 }]);
  expect(await rows('goal', { translation: 'es', translated_page: '/help' })).toEqual([]);
  expect(await rows('page', { language: 'pt-BR' })).toHaveLength(2);
});
