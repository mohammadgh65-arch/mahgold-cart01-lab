# CART-01 isolated browser verification

This project is isolated in `mohammadgh65-arch/mahgold-cart01-lab`.
The storefront baseline is pinned to Mahgold commit
`a3e9fe87d30ac873e203b2cbe190cb5ecd4dcf8a`.

## Approved scenario registry

| Group | IDs | Count |
|---|---|---:|
| Focus Return | FR-01 through FR-06 | 6 |
| Refresh Persistence | RP-01 through RP-08 | 8 |
| Cross-tab synchronization | CT-01 through CT-07 | 7 |
| **Total** | | **21** |

The test file now contains 21 executable Playwright cases based on the
previously approved action/PASS criteria.

### Focus Return

- FR-01: Return to the original tab; cart remains correct.
- FR-02: A new item stored by the other tab appears in the original tab.
- FR-03: A quantity change in the other tab updates quantity and total.
- FR-04: After background inactivity, the visible cart matches shared Storage.
- FR-05: A temporary API outage displays an error without clearing stored data.
- FR-06: Repeated tab switching causes no duplicate items or quantity increases.

### Refresh Persistence

- RP-01: One valid product remains after refresh.
- RP-02: All valid products remain after refresh.
- RP-03: A quantity greater than one remains exact after refresh.
- RP-04: Repeated refreshes do not duplicate items.
- RP-05: Closing and reopening the tab restores the cart.
- RP-06: A product reported unavailable/not found by the API is removed.
- RP-07: A temporary API outage displays an error and preserves Storage.
- RP-08: Malformed JSON is handled without a page crash.

### Cross-tab synchronization

- CT-01: An item added in tab A appears in tab B.
- CT-02: An item deleted in tab A disappears from tab B.
- CT-03: A quantity changed in tab A updates tab B.
- CT-04: A different item added in tab B appears in tab A.
- CT-05: Successive alternating updates cause no duplicate or stale state.
- CT-06: Closing one tab leaves the remaining tab and cart intact.
- CT-07: Competing writes converge on the latest stored state.

## Shared rules

- All tabs use the same origin and Storage key: `mahgold_v2_cart`.
- Cross-tab updates are observed through the browser's real `storage` event.
- A tab's own localStorage write is not treated as a `storage` event in that same tab.
- Cart count and rendered contents must agree with the stored items.
- The tests use synthetic UUIDs and mocked product API responses only.
- No Stage or Production API, customer account, real login, order, payment, or OTP is used.

The approved acceptance document did not define numeric timing thresholds.
Playwright's configured assertion timeout is a harness timeout, not a new
business acceptance criterion.

## Evidence

After each case, the runner attaches a JSON evidence record and a screenshot
when available. The record includes Test ID, Browser/version, Session ID,
Initial State, Action, Expected, Actual, Result, runtime errors, and evidence
references. Playwright trace/video are retained on failure.

## Acceptance criteria

- 21/21 scenarios pass.
- Zero critical browser/runtime errors.
- No unintended deletion of a valid cart.
- Evidence is reviewable and runs are reproducible.

## Execution safety

- Workflow: `.github/workflows/cart01-isolated.yml`.
- Manual dispatch only; `run_cart01` defaults to `false`.
- Job runs only when the operator explicitly sets `run_cart01=true`.
- No push or pull-request trigger exists.
- No test or workflow was executed during preparation.
- This repository must remain independent of `mohammadgh65-arch/Mahgold`.
