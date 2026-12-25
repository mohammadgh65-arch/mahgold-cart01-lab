import { test, expect } from '@playwright/test';

const KEY = 'mahgold_v2_cart';
const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';

async function boot(page, { locks = true, indexedDBMode = 'native' } = {}) {
  await page.addInitScript(({ locks, indexedDBMode }) => {
    if (!locks) {
      try { Object.defineProperty(navigator, 'locks', { configurable: true, value: undefined }); } catch {}
    }
    if (indexedDBMode === 'missing') {
      try { delete window.indexedDB; } catch {}
    }
    if (indexedDBMode === 'blocked' || indexedDBMode === 'open-error') {
      const factory = window.indexedDB;
      Object.defineProperty(factory, 'open', {
        configurable: true,
        writable: true,
        value: function () {
          const request = {};
          setTimeout(() => {
            if (indexedDBMode === 'blocked') request.onblocked?.({ target: { error: new DOMException('blocked', 'InvalidStateError') } });
            else {
              request.error = new DOMException('open failed', 'UnknownError');
              request.onerror?.({ target: { error: request.error } });
            }
          }, 0);
          return request;
        }
      });
    }
  }, { locks, indexedDBMode });
  await page.goto('/new-store/atelier.html');
  await page.evaluate(key => localStorage.setItem(key, JSON.stringify([{ id: '11111111-1111-4111-8111-111111111111', quantity: 1 }])), KEY);
  await page.addScriptTag({ url: '/new-store/cart-store.js' });
}

async function update(page, id = B) {
  return page.evaluate(async id => window.MahgoldCartStore.update(items => {
    const found = items.find(item => item.id === id);
    if (found) found.quantity += 1;
    else items.push({ id, quantity: 1 });
    return items;
  }), id);
}

async function read(page) {
  return page.evaluate(key => JSON.parse(localStorage.getItem(key) || '[]'), KEY);
}

test.describe('CART-01 / Fallback coordination FB-01..FB-12', () => {
  test('FB-01 — Web Locks available: update succeeds under the named lock', async ({ page }) => {
    await boot(page);
    expect(await page.evaluate(() => !!navigator.locks?.request)).toBeTruthy();
    await update(page);
    expect(await read(page)).toEqual([{ id: A, quantity: 1 }, { id: B, quantity: 1 }]);
  });

  test('FB-02 — Web Locks absent, IndexedDB available: transactional fallback succeeds', async ({ page }) => {
    await boot(page, { locks: false });
    expect(await page.evaluate(() => !!window.indexedDB)).toBeTruthy();
    await update(page);
    expect(await read(page)).toEqual([{ id: A, quantity: 1 }, { id: B, quantity: 1 }]);
  });

  test('FB-03 — both coordination APIs absent: reject safely without writing', async ({ page }) => {
    await boot(page, { locks: false, indexedDBMode: 'missing' });
    await expect(update(page)).rejects.toThrow();
    expect(await read(page)).toEqual([{ id: A, quantity: 1 }]);
  });

  test('FB-04 — IndexedDB blocked and Web Locks absent: reject instead of local fallback', async ({ page }) => {
    await boot(page, { locks: false, indexedDBMode: 'blocked' });
    await expect(update(page)).rejects.toThrow();
    expect(await read(page)).toEqual([{ id: A, quantity: 1 }]);
  });

  test('FB-05 — IndexedDB open error: reject and preserve the existing cart', async ({ page }) => {
    await boot(page, { locks: false, indexedDBMode: 'open-error' });
    await expect(update(page)).rejects.toThrow();
    expect(await read(page)).toEqual([{ id: A, quantity: 1 }]);
  });

  test('FB-06 — IndexedDB transaction failure: reject and preserve the existing cart', async ({ page }) => {
    await boot(page, { locks: false });
    await page.evaluate(() => {
      IDBDatabase.prototype.transaction = function () {
        const tx = {
          error: new DOMException('synthetic transaction failure', 'UnknownError'),
          objectStore() {
            return { get() {
              const request = {};
              setTimeout(() => request.onerror?.({ target: { error: tx.error } }), 0);
              return request;
            }};
          },
          abort() {}
        };
        return tx;
      };
    });
    await expect(update(page)).rejects.toThrow();
    expect(await read(page)).toEqual([{ id: A, quantity: 1 }]);
  });

  test('FB-07 — two tabs with Web Locks: concurrent updates preserve both changes', async ({ context, page }) => {
    await boot(page);
    const second = await context.newPage();
    await boot(second);
    await Promise.all([update(page, A), update(second, B)]);
    await expect.poll(async () => read(page)).toEqual([{ id: A, quantity: 2 }, { id: B, quantity: 1 }]);
    await expect.poll(async () => read(second)).toEqual([{ id: A, quantity: 2 }, { id: B, quantity: 1 }]);
  });

  test('FB-08 — two tabs without Web Locks but with IndexedDB: concurrent updates preserve both changes', async ({ context, page }) => {
    await boot(page, { locks: false });
    const second = await context.newPage();
    await boot(second, { locks: false });
    await Promise.all([update(page, A), update(second, B)]);
    await expect.poll(async () => read(page)).toEqual([{ id: A, quantity: 2 }, { id: B, quantity: 1 }]);
    await expect.poll(async () => read(second)).toEqual([{ id: A, quantity: 2 }, { id: B, quantity: 1 }]);
  });

  test('FB-09 — two tabs with neither coordination API: updates must fail closed', async ({ context, page }) => {
    await boot(page, { locks: false, indexedDBMode: 'missing' });
    const second = await context.newPage();
    await boot(second, { locks: false, indexedDBMode: 'missing' });

    // Observe all side effects after the initial cart has been seeded.
    for (const target of [page, second]) {
      await target.evaluate(key => {
        window.__fb09MutatorCalls = 0;
        window.__fb09CartWrites = 0;
        window.__fb09CartEvents = 0;

        window.addEventListener('mahgold:cart-change', () => {
          window.__fb09CartEvents += 1;
        });

        const originalSetItem = Storage.prototype.setItem;
        Storage.prototype.setItem = function (storageKey, value) {
          if (storageKey === key) window.__fb09CartWrites += 1;
          return originalSetItem.call(this, storageKey, value);
        };
      }, KEY);
    }

    const results = await Promise.allSettled([
      page.evaluate(id => window.MahgoldCartStore.update(items => {
        window.__fb09MutatorCalls += 1;
        items.push({ id, quantity: 1 });
        return items;
      }), A),
      second.evaluate(id => window.MahgoldCartStore.update(items => {
        window.__fb09MutatorCalls += 1;
        items.push({ id, quantity: 1 });
        return items;
      }), B)
    ]);

    expect(results.map(result => result.status))
      .toEqual(['rejected', 'rejected']);

    for (const target of [page, second]) {
      expect(await target.evaluate(() => window.__fb09MutatorCalls)).toBe(0);
      expect(await target.evaluate(() => window.__fb09CartWrites)).toBe(0);
      expect(await target.evaluate(() => window.__fb09CartEvents)).toBe(0);
    }

    expect(await read(page)).toEqual([{ id: A, quantity: 1 }]);
    expect(await read(second)).toEqual([{ id: A, quantity: 1 }]);
  });

  test('FB-10 — coordination failure exposes a rejected operation for the UI to handle', async ({ page }) => {
    test.fail(true, 'Known baseline defect: unavailable coordination is silently downgraded to local success.');
    await boot(page, { locks: false, indexedDBMode: 'missing' });
    await expect(update(page)).rejects.toThrow(/coordination/i);
  });

  test('FB-11 — IndexedDB can recover after a transient open failure', async ({ page }) => {
    test.fail(true, 'Known baseline defect: the rejected databasePromise is cached and not reset.');
    await boot(page, { locks: false, indexedDBMode: 'open-error' });
    await expect(update(page)).rejects.toThrow();
    await page.evaluate(() => {
      const factory = window.indexedDB;
      factory.open = IDBFactory.prototype.open.bind(factory);
    });
    await expect(update(page)).resolves.toBeTruthy();
    expect(await read(page)).toEqual([{ id: A, quantity: 1 }, { id: B, quantity: 1 }]);
  });

  test('FB-12 — malformed persisted JSON is normalized without throwing', async ({ page }) => {
    await boot(page);
    await page.evaluate(key => localStorage.setItem(key, '{malformed'), KEY);
    expect(await page.evaluate(() => window.MahgoldCartStore.read())).toEqual([]);
    expect(await page.evaluate(key => localStorage.getItem(key), KEY)).toBe('[]');
  });
});
