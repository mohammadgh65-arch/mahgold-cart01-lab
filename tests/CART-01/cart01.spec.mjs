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

function item(id, quantity = 1) {
  return { id, quantity };
}

async function installApiMock(page, { products = PRODUCTS, outage = false } = {}) {
  await page.route('**/api/products/*', async route => {
    if (outage) {
      await route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ ok: false, error: 'service_unavailable' }) });
      return;
    }
    const url = new URL(route.request().url());
    const id = decodeURIComponent(url.pathname.split('/').pop());
    const product = products[id];
    if (!product) {
      await route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ ok: false, error: 'not_found' }) });
      return;
    }
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, product }) });
  });
}

async function openCart(page, { initial = [], rawStorage, products = PRODUCTS, outage = false, seed = true } = {}) {
  await installApiMock(page, { products, outage });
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
    const updated = [item(IDS.A), item(IDS.B)];
    await setStoredCart(second, updated);
    await expectVisibleItems(page, updated);
    expect(JSON.parse(await storedCart(page))).toEqual(updated);
  });

  test('FR-03 — receive another tab quantity change', async ({ context, page }) => {
    const initial = [item(IDS.A)];
    await openCart(page, { initial });
    const second = await context.newPage();
    await openCart(second, { initial });
    const updated = [item(IDS.A, 3)];
    await setStoredCart(second, updated);
    await expectVisibleItems(page, updated);
    await expect(page.locator('#cart-total')).toContainText('۳۰۰٬۰۰۰');
  });

  test('FR-04 — return after inactivity', async ({ context, page }) => {
    const initial = [item(IDS.A)];
    await openCart(page, { initial });
    const second = await context.newPage();
    await openCart(second, { initial });
    await second.bringToFront();
    const updated = [item(IDS.A, 2), item(IDS.B)];
    await setStoredCart(second, updated);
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
    const updated = [item(IDS.A)];
    await setStoredCart(page, updated);
    await expectVisibleItems(second, updated);
  });

  test('CT-02 — delete in tab A is reflected in tab B', async ({ context, page }) => {
    const initial = [item(IDS.A), item(IDS.B)];
    await openCart(page, { initial });
    const second = await context.newPage();
    await openCart(second, { initial });
    const updated = [item(IDS.B)];
    await setStoredCart(page, updated);
    await expectVisibleItems(second, updated);
    expect(JSON.parse(await storedCart(second))).toEqual(updated);
  });

  test('CT-03 — quantity change in tab A updates tab B', async ({ context, page }) => {
    const initial = [item(IDS.A)];
    await openCart(page, { initial });
    const second = await context.newPage();
    await openCart(second, { initial });
    const updated = [item(IDS.A, 5)];
    await setStoredCart(page, updated);
    await expectVisibleItems(second, updated);
    await expect(second.locator('#cart-total')).toContainText('۵۰۰٬۰۰۰');
  });

  test('CT-04 — adding a different product in tab B updates tab A', async ({ context, page }) => {
    const initial = [item(IDS.A)];
    await openCart(page, { initial });
    const second = await context.newPage();
    await openCart(second, { initial });
    const updated = [item(IDS.A), item(IDS.C)];
    await setStoredCart(second, updated);
    await expectVisibleItems(page, updated);
    expect(JSON.parse(await storedCart(page))).toEqual(updated);
  });

  test('CT-05 — successive alternating updates do not duplicate or regress', async ({ context, page }) => {
    const initial = [item(IDS.A)];
    await openCart(page, { initial });
    const second = await context.newPage();
    await openCart(second, { initial });
    const firstUpdate = [item(IDS.A, 2)];
    await setStoredCart(second, firstUpdate);
    await expectVisibleItems(page, firstUpdate);
    const secondUpdate = [item(IDS.A, 3), item(IDS.B)];
    await setStoredCart(page, secondUpdate);
    await expectVisibleItems(second, secondUpdate);
    const finalUpdate = [item(IDS.A, 4), item(IDS.B), item(IDS.C)];
    await setStoredCart(second, finalUpdate);
    await expectVisibleItems(page, finalUpdate);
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

  test('CT-07 — conflicting tab writes converge on the latest stored state', async ({ context, page }) => {
    const initial = [item(IDS.A)];
    await openCart(page, { initial });
    const second = await context.newPage();
    await openCart(second, { initial });
    const earlier = [item(IDS.A, 2)];
    const latest = [item(IDS.B, 3)];
    await Promise.all([
      setStoredCart(page, earlier),
      setStoredCart(second, latest)
    ]);
    const finalState = JSON.parse(await storedCart(page));
    const isEarlier = JSON.stringify(finalState) === JSON.stringify(earlier);
    const isLatest = JSON.stringify(finalState) === JSON.stringify(latest);
    expect(isEarlier || isLatest).toBe(true);
    await expectVisibleItems(page, finalState);
    await expectVisibleItems(second, finalState);
  });
});
