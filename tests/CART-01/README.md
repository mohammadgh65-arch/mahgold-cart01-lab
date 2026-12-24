# CART-01 isolated browser verification

This test project is isolated in `mohammadgh65-arch/mahgold-cart01-lab`.
Its storefront baseline was copied from Mahgold commit
`a3e9fe87d30ac873e203b2cbe190cb5ecd4dcf8a`.

## Scope

| Group | IDs | Count |
|---|---|---:|
| Focus Return | FR-01 through FR-06 | 6 |
| Refresh Persistence | RP-01 through RP-08 | 8 |
| Cross-tab synchronization | CT-01 through CT-07 | 7 |
| **Total** | | **21** |

The scenario registry is intentionally marked `test.fixme`. The available
handoff record confirms the IDs and groups but does not contain the complete
step-by-step expected results for each ID. Do not invent those steps. Convert
each placeholder into an executable test only after transcribing the approved
CART-01 case definitions.

## Evidence contract

Every executed case must produce or record:

- Test ID
- Browser and version (Chromium)
- Session ID
- Initial State
- Action
- Expected
- Actual
- Result (`PASS` or `FAIL`)
- Evidence reference (screenshot, trace, log, or state snapshot)

Use synthetic cart fixtures only. Do not include real customer, login,
order, payment, OTP, or personal data in test data or artifacts.

## Acceptance criteria

- 21/21 scenarios pass.
- Zero critical browser/runtime errors.
- No unintended deletion of a valid cart.
- Evidence is reviewable and runs are reproducible.

## Safety and execution

- The workflow is manual-dispatch only; it does not run on push or pull request.
- Its `run_cart01` input defaults to `false`; the job is skipped unless the
  operator explicitly changes it to `true`.
- All 21 placeholders currently use `test.fixme`, so this scaffold does not
  yet claim to implement the approved scenarios.
- The workflow has not been run as part of repository preparation.
- This repository must remain independent of `mohammadgh65-arch/Mahgold`.
