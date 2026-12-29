import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { afterEach, expect, it, vi } from 'vitest';

const tracker = readFileSync(new URL('../public/js/script.js', import.meta.url), 'utf8');

function loadTracker(initialClass = '') {
  vi.useFakeTimers();
  const requests: { t: string; u: string; language?: string; target_language?: string }[] = [];
  const location = new URL('https://example.com/');
  const classes = new Set([initialClass]);
  const root = { lang: 'en', classList: { contains: classes.has.bind(classes), add: classes.add.bind(classes) } };
  let notify = () => {};
  class MutationObserver {
    constructor(private callback: () => void) {}
    observe(element: object, options: MutationObserverInit) {
      if (element === root && options.attributeFilter?.includes('class')) notify = this.callback;
    }
  }
  const history = {
    pushState(_data: object, _title: string, path: string) { location.href = new URL(path, location).href; },
    replaceState() {},
  };
  runInNewContext(tracker, {
    window: { location, history, navigator: { language: 'pt-BR' }, addEventListener() {}, MutationObserver },
    document: {
      currentScript: {
        src: 'https://tracker.example.com/js/script.js',
        getAttribute: (name: string) => name === 'data-website-id' ? 'example123' : null,
        hasAttribute: () => false,
      },
      documentElement: root,
      cookie: '', addEventListener() {}, querySelectorAll: () => [],
    },
    fetch: async (_url: string, { body }: { body: string }) => { requests.push(JSON.parse(body)); },
    URL, URLSearchParams, MutationObserver, setTimeout, clearTimeout, setInterval,
  });
  return { requests, root, notify, history };
}

afterEach(() => { vi.useRealTimers(); });

it('tracks browser language without treating site locale changes as translation', () => {
  const { requests, root, notify } = loadTracker();
  root.lang = 'de';
  notify();
  vi.advanceTimersByTime(500);
  expect(requests).toMatchObject([{ t: 'pageview', language: 'pt-BR' }]);
  root.classList.add('translated-ltr');
  notify();
  vi.advanceTimersByTime(500);
  expect(requests[1].t).toBe('translation');
  expect(requests[1]).not.toHaveProperty('target_language');
});

it('detects delayed translation and counts one event per SPA pageview', () => {
  const { requests, root, notify, history } = loadTracker();
  root.classList.add('translated-rtl');
  notify();
  vi.advanceTimersByTime(50);
  root.lang = 'ar';
  notify();
  vi.advanceTimersByTime(500);
  notify();
  vi.advanceTimersByTime(500);
  history.pushState({}, '', '/help?token=private');
  vi.advanceTimersByTime(500);
  expect(requests).toMatchObject([
    { t: 'pageview', language: 'pt-BR' },
    { t: 'translation', language: 'pt-BR', target_language: 'ar', u: 'https://example.com/' },
    { t: 'pageview', language: 'pt-BR' },
    { t: 'translation', language: 'pt-BR', target_language: 'ar', u: 'https://example.com/help' },
  ]);
});

it('reports an already translated page without guessing the target from the browser or initial lang', () => {
  const { requests } = loadTracker('translated-ltr');
  vi.advanceTimersByTime(500);
  expect(requests).toMatchObject([{ t: 'pageview' }, { t: 'translation' }]);
  expect(requests[1]).not.toHaveProperty('target_language');
});
