import { test, expect } from '@playwright/test';

const KEY = 'mahgold_v2_cart';
const IDS = {
  A: '11111111-1111-4111-8111-111111111111',
  B: '22222222-2222-4222-8222-222222222222',
  C: '33333333-3333-4333-8333-333333333333'
};

const PRODUCTS = {
  [IDS.A]: { id: IDS.A, name: 'CART01 Synthetic Ring A', stock: 12, weight_grams: 2, karat: 18, pricing_mode: 'manual', pricing_verified: true, price_toman: 100000 },
  [IDS.B]: { id: IDS.B, name: 'CART01 Synthetic Necklace B', stock: 8, weight_grams: 3, karat: 18, pricing_mode: 'manual', pricing_verified: true, price_toman: 250000 },
  [IDS.C]: { id: IDS.C, name: 'CART01 Synthetic Bracelet C', stock: 5, weight_grams: 4, karat: 18, pricing_mode: 'manual', pricing_verified: true, price_toman: 400000 }
};

const CASES = {
  'FR-01': ['Return to the original tab', 'Open a cart with one valid item, switch to a second same-origin tab, then return to the original tab.', 'The original cart remains correct; no item or quantity is lost or duplicated.'],
  'FR-02': ['Receive another tab item change', 'With the original cart open, add a different valid item in the second tab.', 'The original tab displays the newly stored item after the cross-tab storage update.'],
  'FR-03': ['Receive another tab quantity change', 'Change an existing item quantity in the second tab.', 'The original tab shows the exact new quantity and recalculated total.'],
  'FR-04': ['Return after inactivity', 'Leave the cart tab in the background while the second tab updates the shared cart, then return.', 'The visible cart matches the latest shared Storage state.'],
  'FR-05': ['Temporary API outage on return', 'Load a valid stored cart while the product API responds with a temporary server error.', 'A clear error is shown and the previously stored cart data is not cleared.'],
  'FR-06': ['Repeated tab switching', 'Switch repeatedly between two same-origin tabs without changing the cart.', 'No duplicate items or unintended quantity increases appear.'],
  'RP-01': ['One product survives refresh', 'Store one valid product and refresh the cart page.', 'The product remains in the cart with its exact quantity.'],
  'RP-02': ['Multiple products survive refresh', 'Store multiple valid products and refresh the cart page.', 'All valid products remain; none is lost or duplicated.'],
  'RP-03': ['Quantity greater than one survives refresh', 'Store one valid product with quantity greater than one and refresh.', 'The exact stored quantity remains.'],
  'RP-04': ['Repeated refresh does not duplicate', 'Refresh the cart page repeatedly with a valid multi-item cart.', 'The cart contents and quantities remain stable with no duplicates.'],
  'RP-05': ['Close and reopen tab', 'Close the cart tab and open the cart page again in the same browser context.', 'The cart is restored from the same-origin Storage state.'],
  'RP-06': ['Unavailable product is removed', 'Store a product that the mocked API reports as unavailable or not found.', 'The unavailable product is removed in accordance with the authoritative API state.'],
  'RP-07': ['API outage preserves Storage', 'Store a valid cart while the mocked product API returns a temporary error.', 'A clear error is shown and Storage remains unchanged.'],
  'RP-08': ['Invalid JSON is handled safely', 'Seed the cart key with malformed JSON and open the cart page.', 'The page does not crash; invalid data is handled in a controlled way.'],
  'CT-01': ['Add in tab A, receive in tab B', 'Add a valid product to the cart in tab A.', 'Tab B receives and displays the newly added product.'],
  'CT-02': ['Delete in tab A, remove in tab B', 'Delete a product from the cart in tab A.', 'Tab B no longer displays the deleted product.'],
  'CT-03': ['Quantity change in tab A, update tab B', 'Change a product quantity in tab A.', 'Tab B displays the exact updated quantity.'],
  'CT-04': ['Add a different product in tab B', 'Add a different valid product in tab B.', 'Tab A receives and displays the new shared cart state.'],
  'CT-05': ['Sequential changes across two tabs', 'Apply successive cart updates from alternating tabs.', 'No unintended or duplicate updates occur; the rendered cart matches the latest stored state.'],
  'CT-06': ['Close one tab', 'Close one of the two tabs while a valid cart exists.', 'The remaining tab and shared cart data remain intact.'],
  'CT-07': ['Conflicting updates in two tabs', 'Write competing synthetic cart states from both tabs at the same time.', 'The final stored state is authoritative and the other tab converges to that state without restoring stale in-memory data.']
};

const runtimeErrors = new WeakMap();
const diagnosticsByPage = new WeakMap();

function item(id, quantity = 1) {
  return { id, quantity };
}

async function installApiMock(page, { products = PRODUCTS, outage = false, responseDelayMs = 0 } = {}) {
  await page.route('**/api/products/*', async route => {
    if (outage) {
      await route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ ok: false, error: 'service_unavailable' }) });
      return;
    }
    const url = new URL(route.request().url());
    const id = decodeURIComponent(url.pathname.split('/').pop());
    const product = products[id];
    if (responseDelayMs > 0) await new Promise(resolve => setTimeout(resolve, responseDelayMs));
    if (!product) {
      await route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ ok: false, error: 'not_found' }) });
      return;
    }
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, product }) });
  });
}

async function installCart01Diagnostics(page, tab) {
  const network = [];
  diagnosticsByPage.set(page, { tab, network });
  await page.addInitScript(({ key, tabName }) => {
    const trace = window.__cart01Trace = { tab: tabName, events: [] };
    const record = event => trace.events.push({ ...event, at: Date.now() });
    const nativeSetItem = Storage.prototype.setItem;
    Storage.prototype.setItem = function (storageKey, value) {
      if (this === window.localStorage && storageKey === key) {
        record({ kind: 'localStorage.setItem', key: storageKey, oldValue: this.getItem(storageKey), newValue: String(value) });
      }
      return nativeSetItem.call(this, storageKey, value);
    };
    window.addEventListener('storage', event => {
      if (event.key === key) record({ kind: 'storage', key: event.key, oldValue: event.oldValue, newValue: event.newValue });
    });
    document.addEventListener('click', event => {
      const button = event.target.closest('button[data-action]');
      if (!button) return;
      const row = button.closest('.cart-item');
      record({
        kind: 'ui-click',
        action: button.dataset.action,
        productName: row?.querySelector('h2')?.textContent?.trim() || '',
        buttonLabel: button.getAttribute('aria-label') || button.textContent.trim()
      });
    });
  }, { key: KEY, tabName: tab });
  const isProductRequest = request => new URL(request.url()).pathname.startsWith('/api/products/');
  page.on('request', request => {
    if (isProductRequest(request)) network.push({ kind: 'request', method: request.method(), url: request.url(), at: Date.now() });
  });
  page.on('response', response => {
    if (isProductRequest(response.request())) network.push({ kind: 'response', status: response.status(), url: response.url(), at: Date.now() });
  });
  page.on('requestfailed', request => {
    if (isProductRequest(request)) network.push({ kind: 'requestfailed', error: request.failure()?.errorText || 'unknown', url: request.url(), at: Date.now() });
  });
}

async function captureCT07Evidence({ page, second, testInfo, initial, expected, delays }) {
  const snapshot = async target => {
    if (target.isClosed()) return { closed: true };
    return target.evaluate(key => {
      const statusNode = document.querySelector('#cart-status');
      return {
      url: location.href,
      storageRaw: localStorage.getItem(key),
      storageParsed: (() => { try { return JSON.parse(localStorage.getItem(key) || 'null'); } catch { return 'INVALID_JSON'; } })(),
      status: statusNode?.textContent?.trim() || '',
      statusHidden: statusNode ? statusNode.hidden : null,
      statusVisible: statusNode ? !statusNode.hidden : false,
      items: [...document.querySelectorAll('.cart-item')].map(row => ({
        name: row.querySelector('h2')?.textContent?.trim() || '',
        quantity: row.querySelector('.cart-qty')?.textContent?.trim() || ''
      })),
      total: document.querySelector('#cart-total')?.textContent?.trim() || '',
      cartCount: [...document.querySelectorAll('[data-cart-count]')].map(node => node.textContent.trim()),
      trace: window.__cart01Trace?.events || []
      };
    }, KEY);
  };
  const [tabA, tabB] = await Promise.all([snapshot(page), snapshot(second)]);
  const evidence = {
    testId: 'CT-07',
    browser: 'Chromium',
    sessionId: `worker-${testInfo.workerIndex}-${testInfo.testId}`,
    initialState: initial,
    operations: [
      { tab: 'A', operation: 'click the real + quantity control for Synthetic Ring A' },
      { tab: 'B', operation: 'click the real + quantity control for Synthetic Necklace B' }
    ],
    concurrency: 'Both Playwright locator.click() operations were started through Promise.all; no direct localStorage writes were used to create the competing updates.',
    mockedApiResponseDelaysMs: delays,
    tabs: {
      A: { snapshot: tabA, network: diagnosticsByPage.get(page)?.network || [], runtimeErrors: runtimeErrors.get(page) || [] },
      B: { snapshot: tabB, network: diagnosticsByPage.get(second)?.network || [], runtimeErrors: runtimeErrors.get(second) || [] }
    },
    expectedFinalStorage: expected,
    result: testInfo.status || 'unknown',
    notes: [
      'The localStorage.setItem wrapper records writes made by the application in the writing tab.',
      'The native storage event is recorded independently in the receiving tab.',
      'API request and response timestamps are captured per tab to expose out-of-order completion.'
    ]
  };
  await testInfo.attach('CART-01-CT-07-two-tab-trace.json', {
    body: Buffer.from(JSON.stringify(evidence, null, 2)),
    contentType: 'application/json'
  });
  for (const [label, target] of [['A', page], ['B', second]]) {
    if (!target.isClosed()) {
      try {
        await testInfo.attach(`CART-01-CT-07-tab-${label}.png`, {
          body: await target.screenshot({ fullPage: true }),
          contentType: 'image/png'
        });
      } catch { /* JSON trace remains available. */ }
    }
  }
}

async function openCart(page, { initial = [], rawStorage, products = PRODUCTS, outage = false, responseDelayMs = 0, seed = true } = {}) {
  await installApiMock(page, { products, outage, responseDelayMs });
  if (seed) {
    await page.addInitScript(({ key, initial, rawStorage }) => {
      const marker = '__mahgold_cart01_seeded';
      if (sessionStorage.getItem(marker) !== '1') {
        localStorage.setItem(key, rawStorage === undefined ? JSON.stringify(initial) : rawStorage);
        sessionStorage.setItem(marker, '1');
      }
    }, { key: KEY, initial, rawStorage });
  }
  await page.goto('/new-store/cart.html');
}

async function openExistingCart(page, options = {}) {
  await installApiMock(page, options);
  await page.goto('/new-store/cart.html');
}

async function setStoredCart(page, items) {
  await page.evaluate(({ key, items }) => localStorage.setItem(key, JSON.stringify(items)), { key: KEY, items });
}

async function storedCart(page) {
  return page.evaluate(key => localStorage.getItem(key), KEY);
}

async function expectVisibleItems(page, expected) {
  await expect(page.locator('.cart-item')).toHaveCount(expected.length);
  for (const expectedItem of expected) {
    const row = page.locator('.cart-item').filter({ hasText: PRODUCTS[expectedItem.id].name });
    await expect(row).toHaveCount(1);
    await expect(row.locator('.cart-qty')).toHaveText(new Intl.NumberFormat('fa-IR').format(expectedItem.quantity));
  }
}

async function openProductDetail(page, id, options = {}) {
  await installApiMock(page, options);
  await page.goto(`/new-store/product.html?id=${encodeURIComponent(id)}`);
  await expect(page.locator('#add-product-to-cart')).toBeVisible();
  await expect(page.locator('#add-product-to-cart')).toBeEnabled();
}

async function addProductThroughUi(page, id, options = {}) {
  await openProductDetail(page, id, options);
  await page.locator('#add-product-to-cart').click();
  await expect(page.locator('#add-product-to-cart')).toHaveText('به سبد خرید اضافه شد');
}

async function cartAction(page, id, action) {
  const row = page.locator('.cart-item').filter({ hasText: PRODUCTS[id].name });
  await expect(row).toHaveCount(1);
  const control = row.locator(`button[data-action="${action}"]`);
  await expect(control).toBeEnabled();
  await control.click();
}

async function captureEvidence(page, testInfo) {
  const id = testInfo.title.split(' ')[0];
  const definition = CASES[id] || ['Unclassified case', 'See test body.', 'See test body.'];
  let actual = { pageAvailable: !page.isClosed() };
  let browserVersion = 'unavailable';
  try {
    browserVersion = page.context().browser()?.version() || 'unavailable';
    actual = await page.evaluate(key => ({
      url: location.href,
      storageRaw: localStorage.getItem(key),
      status: document.querySelector('#cart-status')?.textContent?.trim() || '',
      items: [...document.querySelectorAll('.cart-item')].map(row => ({
        name: row.querySelector('h2')?.textContent?.trim() || '',
        quantity: row.querySelector('.cart-qty')?.textContent?.trim() || ''
      })),
      total: document.querySelector('#cart-total')?.textContent?.trim() || '',
      cartLayoutVisible: !document.querySelector('#cart-layout')?.hidden
    }), KEY);
  } catch (error) {
    actual.captureError = String(error);
  }
  const payload = {
    testId: id,
    browser: 'Chromium',
    browserVersion,
    sessionId: `worker-${testInfo.workerIndex}-${testInfo.testId}`,
    initialState: 'Synthetic UUID product fixtures; isolated browser context and same-origin localStorage.',
    action: definition[1],
    expected: definition[2],
    actual,
    result: testInfo.status || 'unknown',
    evidence: 'Attached JSON state snapshot and screenshot where available.',
    runtimeErrors: runtimeErrors.get(page) || []
  };
  await testInfo.attach(`CART-01-${id}-evidence.json`, { body: Buffer.from(JSON.stringify(payload, null, 2)), contentType: 'application/json' });
  if (!page.isClosed()) {
    try {
      await testInfo.attach(`CART-01-${id}-screenshot.png`, { body: await page.screenshot({ fullPage: true }), contentType: 'image/png' });
    } catch { /* Evidence JSON remains attached if screenshot capture is unavailable. */ }
  }
}

test.beforeEach(async ({ page }) => {
  runtimeErrors.set(page, []);
  page.on('pageerror', error => runtimeErrors.get(page).push(error.message));
});

test.afterEach(async ({ page }, testInfo) => {
  await captureEvidence(page, testInfo);
});

test.describe('CART-01 / Focus Return', () => {
  test('FR-01 — return to the original tab', async ({ context, page }) => {
    const initial = [item(IDS.A)];
    await openCart(page, { initial });
    await expectVisibleItems(page, initial);
    const second = await context.newPage();
    await openCart(second, { initial });
    await second.bringToFront();
    await page.bringToFront();
    await expectVisibleItems(page, initial);
    expect(JSON.parse(await storedCart(page))).toEqual(initial);
  });

  test('FR-02 — receive another tab item change', async ({ context, page }) => {
    const initial = [item(IDS.A)];
    await openCart(page, { initial });
    const second = await context.newPage();
    await openCart(second, { initial });
    await addProductThroughUi(second, IDS.B);
    const updated = [item(IDS.A), item(IDS.B)];
    await expectVisibleItems(page, updated);
    expect(JSON.parse(await storedCart(page))).toEqual(updated);
  });

  test('FR-03 — receive another tab quantity change', async ({ context, page }) => {
    const initial = [item(IDS.A)];
    await openCart(page, { initial });
    const second = await context.newPage();
    await openCart(second, { initial });
    await cartAction(second, IDS.A, 'plus');
    await cartAction(second, IDS.A, 'plus');
    const updated = [item(IDS.A, 3)];
    await expectVisibleItems(page, updated);
    await expect(page.locator('#cart-total')).toContainText('۳۰۰٬۰۰۰');
  });

  test('FR-04 — return after inactivity', async ({ context, page }) => {
    const initial = [item(IDS.A)];
    await openCart(page, { initial });
    const second = await context.newPage();
    await openCart(second, { initial });
    await second.bringToFront();
    await cartAction(second, IDS.A, 'plus');
    const updated = [item(IDS.A, 2)];
    await page.bringToFront();
    await expectVisibleItems(page, updated);
    expect(JSON.parse(await storedCart(page))).toEqual(updated);
  });

  test('FR-05 — temporary API outage preserves stored cart', async ({ page }) => {
    const initial = [item(IDS.A), item(IDS.B, 2)];
    await openCart(page, { initial, outage: true });
    await expect(page.locator('#cart-status')).toContainText('دریافت اطلاعات سبد خرید ممکن نشد');
    expect(JSON.parse(await storedCart(page))).toEqual(initial);
  });

  test('FR-06 — repeated tab switching does not duplicate items', async ({ context, page }) => {
    const initial = [item(IDS.A)];
    await openCart(page, { initial });
    const second = await context.newPage();
    await openCart(second, { initial });
    for (let index = 0; index < 3; index += 1) {
      await second.bringToFront();
      await page.bringToFront();
    }
    await expectVisibleItems(page, initial);
    expect(JSON.parse(await storedCart(page))).toEqual(initial);
  });
});

test.describe('CART-01 / Refresh Persistence', () => {
  test('RP-01 — one product survives refresh', async ({ page }) => {
    const initial = [item(IDS.A)];
    await openCart(page, { initial });
    await expectVisibleItems(page, initial);
    await page.reload();
    await expectVisibleItems(page, initial);
    expect(JSON.parse(await storedCart(page))).toEqual(initial);
  });

  test('RP-02 — multiple products survive refresh', async ({ page }) => {
    const initial = [item(IDS.A), item(IDS.B), item(IDS.C)];
    await openCart(page, { initial });
    await page.reload();
    await expectVisibleItems(page, initial);
    expect(JSON.parse(await storedCart(page))).toEqual(initial);
  });

  test('RP-03 — quantity greater than one survives refresh', async ({ page }) => {
    const initial = [item(IDS.A, 4)];
    await openCart(page, { initial });
    await page.reload();
    await expectVisibleItems(page, initial);
    expect(JSON.parse(await storedCart(page))).toEqual(initial);
  });

  test('RP-04 — repeated refresh does not duplicate items', async ({ page }) => {
    const initial = [item(IDS.A, 2), item(IDS.B, 3)];
    await openCart(page, { initial });
    for (let index = 0; index < 3; index += 1) {
      await page.reload();
      await expectVisibleItems(page, initial);
    }
    expect(JSON.parse(await storedCart(page))).toEqual(initial);
  });

  test('RP-05 — cart restores after closing and reopening the tab', async ({ context, page }) => {
    const initial = [item(IDS.A, 2), item(IDS.B)];
    await openCart(page, { initial });
    await expectVisibleItems(page, initial);
    await page.close();
    const reopened = await context.newPage();
    await openExistingCart(reopened);
    await expectVisibleItems(reopened, initial);
    expect(JSON.parse(await storedCart(reopened))).toEqual(initial);
  });

  test('RP-06 — unavailable product is removed by API state', async ({ page }) => {
    const initial = [item(IDS.A)];
    await openCart(page, { initial, products: {} });
    await expect(page.locator('#cart-status')).toContainText('سبد خرید شما خالی است');
    expect(JSON.parse(await storedCart(page))).toEqual([]);
  });

  test('RP-07 — API outage shows error and preserves Storage', async ({ page }) => {
    const initial = [item(IDS.A, 2), item(IDS.B)];
    await openCart(page, { initial, outage: true });
    await expect(page.locator('#cart-status')).toContainText('دریافت اطلاعات سبد خرید ممکن نشد');
    expect(JSON.parse(await storedCart(page))).toEqual(initial);
  });

  test('RP-08 — malformed JSON is handled without a page crash', async ({ page }) => {
    await openCart(page, { rawStorage: '{invalid-json' });
    await expect(page.locator('#cart-status')).toContainText('سبد خرید شما خالی است');
    expect(await storedCart(page)).toBe('[]');
    expect(runtimeErrors.get(page)).toEqual([]);
  });
});

test.describe('CART-01 / Cross-tab synchronization', () => {
  test('CT-01 — add in tab A is received by tab B', async ({ context, page }) => {
    await openCart(page);
    const second = await context.newPage();
    await openCart(second);
    await addProductThroughUi(page, IDS.A);
    const updated = [item(IDS.A)];
    await expectVisibleItems(second, updated);
    expect(JSON.parse(await storedCart(second))).toEqual(updated);
  });

  test('CT-02 — delete in tab A is reflected in tab B', async ({ context, page }) => {
    const initial = [item(IDS.A), item(IDS.B)];
    await openCart(page, { initial });
    const second = await context.newPage();
    await openCart(second, { initial });
    await cartAction(page, IDS.A, 'remove');
    const updated = [item(IDS.B)];
    await expectVisibleItems(second, updated);
    expect(JSON.parse(await storedCart(second))).toEqual(updated);
  });

  test('CT-03 — quantity change in tab A updates tab B', async ({ context, page }) => {
    const initial = [item(IDS.A)];
    await openCart(page, { initial });
    const second = await context.newPage();
    await openCart(second, { initial });
    for (let index = 0; index < 4; index += 1) await cartAction(page, IDS.A, 'plus');
    const updated = [item(IDS.A, 5)];
    await expectVisibleItems(second, updated);
    await expect(second.locator('#cart-total')).toContainText('۵۰۰٬۰۰۰');
  });

  test('CT-04 — adding a different product in tab B updates tab A', async ({ context, page }) => {
    const initial = [item(IDS.A)];
    await openCart(page, { initial });
    const second = await context.newPage();
    await openCart(second, { initial });
    await addProductThroughUi(second, IDS.C);
    const updated = [item(IDS.A), item(IDS.C)];
    await expectVisibleItems(page, updated);
    expect(JSON.parse(await storedCart(page))).toEqual(updated);
  });

  test('CT-05 — successive alternating updates do not duplicate or regress', async ({ context, page }) => {
    const initial = [item(IDS.A)];
    await openCart(page, { initial });
    const second = await context.newPage();
    await openCart(second, { initial });
    await cartAction(page, IDS.A, 'plus');
    const firstUpdate = [item(IDS.A, 2)];
    await expectVisibleItems(second, firstUpdate);

    await cartAction(second, IDS.A, 'plus');
    const secondUpdate = [item(IDS.A, 3)];
    await expectVisibleItems(page, secondUpdate);

    await addProductThroughUi(second, IDS.B);
    // Adding from the product detail page leaves this tab on that page; return to the cart before asserting cart rows.
    await openExistingCart(second);
    const thirdUpdate = [item(IDS.A, 3), item(IDS.B)];
    await expectVisibleItems(page, thirdUpdate);

    await cartAction(page, IDS.B, 'plus');
    const finalUpdate = [item(IDS.A, 3), item(IDS.B, 2)];
    await expectVisibleItems(second, finalUpdate);
    expect(JSON.parse(await storedCart(page))).toEqual(finalUpdate);
  });

  test('CT-06 — closing one tab leaves the remaining cart intact', async ({ context, page }) => {
    const initial = [item(IDS.A, 2), item(IDS.B)];
    await openCart(page, { initial });
    const second = await context.newPage();
    await openCart(second, { initial });
    await second.close();
    await page.bringToFront();
    await expectVisibleItems(page, initial);
    expect(JSON.parse(await storedCart(page))).toEqual(initial);
  });

  test('CT-07 — competing UI quantity changes converge across both tabs', async ({ context, page }, testInfo) => {
    const initial = [item(IDS.A), item(IDS.B)];
    const expected = [item(IDS.A, 2), item(IDS.B, 2)];
    const delays = { tabA: 140, tabB: 25 };
    const second = await context.newPage();

    await installCart01Diagnostics(page, 'A');
    await installCart01Diagnostics(second, 'B');
    await openCart(page, { initial, responseDelayMs: delays.tabA });
    await openCart(second, { initial, responseDelayMs: delays.tabB });
    await expectVisibleItems(page, initial);
    await expectVisibleItems(second, initial);

    try {
      const plusA = page.locator('.cart-item')
        .filter({ hasText: PRODUCTS[IDS.A].name })
        .locator('button[data-action="plus"]');
      const plusB = second.locator('.cart-item')
        .filter({ hasText: PRODUCTS[IDS.B].name })
        .locator('button[data-action="plus"]');

      await expect(plusA).toBeEnabled();
      await expect(plusB).toBeEnabled();

      // Both actions use the actual cart UI controls and application click handlers.
      // Promise.all starts the two browser interactions together; Storage is never seeded or overwritten here.
      await Promise.all([plusA.click(), plusB.click()]);

      await expect.poll(async () => JSON.parse(await storedCart(page))).toEqual(expected);
      await expectVisibleItems(page, expected);
      await expectVisibleItems(second, expected);
      expect(JSON.parse(await storedCart(second))).toEqual(expected);
    } finally {
      await captureCT07Evidence({ page, second, testInfo, initial, expected, delays });
    }
  });
});
