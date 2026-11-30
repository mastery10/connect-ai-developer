# Consoles in the browser: `DEV connect`

The consoles people used to click through by hand (test keys, webhooks, redirect addresses, login apps, API tokens) are recipes the kit runs in the person's own signed-in browser: ELDO (`cab`) first, Ego Lite (`ego-browser`) when ELDO is not installed. Each recipe reads, fills, takes a picture and stops before the last button. The person's own steps are handed to them with the gold banner (`askHuman`), and the recipe waits.

`DEV connect` lists them. `DEV connect <provider>` lists one provider's.

| Command | What it does | Kind |
|---|---|---|
| `connect toss keys` | test client key and secret (widget keys `test_gck_` / `test_gsk_`) into `.env` | read |
| `connect toss webhook` | fills 웹훅 등록 with `<PUBLIC_URL>/webhooks/toss` and PAYMENT_STATUS_CHANGED, saves on yes (https only) | change |
| `connect kakao keys` | REST API key and client secret into `.env` (never the Admin, JavaScript or Native key) | read |
| `connect kakao redirect` / `on` / `app` | adds the callback address / turns Kakao Login on / starts a new app with only its name filled | change |
| `connect naver app` / `keys` / `callback` | registers a Naver Login application / reads Client ID and Secret / adds the callback | change / read / change |
| `connect google client` / `redirect` | a Web application OAuth client (keys into `.env`) / adds the redirect URI | change |
| `connect paypal keys` / `app` | sandbox app client id and secret / a new sandbox app | read / change |
| `connect polar token` | a sandbox access token (scopes and expiry are the person's choice) | change |
| `connect paddle key` | a sandbox API key (`pdl_sdbx_`) | change |
| `connect stripe keys` | the test secret key (`sk_test_`) | read |
| `connect portone keys` | store id and the TEST channel key; `PORTONE_TEST=1` is set by the person | read |
| `connect cloudflare token --domain <d>` | a token that can edit DNS for one zone (kept in the ops file, not the service `.env`) | change |
| `connect resend key` | a sending-only API key | change |
| `connect paypal|polar|paddle|stripe webhook` | through the provider's sandbox API, not the browser (see payments.md) | API plan |
| `connect polar|paddle products` | one product and price per plan in `lib/plans.mjs`, through the sandbox API | API plan |
| `connect stripe listen` | prints the `stripe listen` command; the CLI shows its own `whsec_` in the person's terminal | info |

Callback and webhook addresses come from the project: `PUBLIC_URL`, else `http://127.0.0.1:<PORT>`. Login callbacks are `<base>/auth/<kakao|naver|google>/callback`. A provider that calls a webhook needs https (`PUBLIC_URL`), so deploy first.

## How a run goes

1. **Read kind** (keys): runs at once. The browser opens the console page. Signed out: the page is handed to the person with the gold banner; they sign in and press Done; the recipe goes on. The key is read on the page and written straight into `.env` by the kit (0600, `.env` added to `.gitignore`). The screen and the chat get the name, a mask (prefix and length) and `written` / `same` / `replaced`. A live key is refused. Two candidates on the page: nothing is guessed, the line says `missing`.
2. **Change kind**: first a look. The recipe fills the form, takes a picture (`form.png`, every key-shaped text blurred) and stops before the last button (Save, 등록, Create). Then the kit makes ONE plan (`kind: console`, the picture path on the card). Show the plan and the picture, wait for the person's yes, `DEV approve <id> --yes --code <code>`: the recipe runs again inside the plan, checks the page still matches, presses the last button and checks the result on the page.
3. Already there (the address is registered, the switch is on): `already`, nothing changes, no plan.

`DEV approve <id> --rehearse` runs the browser steps with nothing pressed (`dry`).

## Human gates (never automated)

Sign-in, passwords, 2FA and verification codes, CAPTCHA and bot checks, creating an account, accepting terms or consent, business registration, ID, bank or card details, any payment or purchase (a paid plan, a billing account, a domain checkout), and switching a provider to LIVE. The recipe recognises these pages (password boxes, code boxes, terms checkboxes, live toggles, a site's security check) and hands the page over with a guide line (`by hand ...`). It never types into them, never ticks a terms box and never tries to get past a bot check. If a site blocks the automated browser, say so and fall back to the provider's API or CLI, or give the person the page and the guide.

## What the result says

| Status | Say |
|---|---|
| `read` | "키를 .env 에 넣었어요. 값은 안 보여 드리고 이름이랑 앞자리만요." |
| `ready` | the plan card: "이렇게 채워 뒀어요 (사진). 저장할까요?" |
| `done` | "저장했고, 페이지에서 확인했어요." |
| `already` | "이미 되어 있어요. 바꾼 건 없어요." |
| `unverified` | "버튼은 눌렀는데 페이지에 아직 안 보여요. 콘솔을 한번 봐 주세요. 다시 돌리기 전에요." |
| `done-by-you` | "직접 하신 게 페이지에 보여요." |
| `waiting` / `waiting-sign-in` / `waiting-check` | "브라우저에 금색 배너가 떠 있어요. 로그인 (또는 확인) 직접 해 주시고, 끝나면 같은 명령을 다시 돌릴게요." |
| `no-app` / `pick-app` | "앱이 없어요 (또는 여러 개예요). 어느 걸로 할까요?" then `--app <id>` |

## Rules for anyone changing a recipe

- Recipes are data in `lib/recipes.mjs` (`go`, `ready`, `already`, `human`, `keys`, `reveal`, `fill`, `check`, `pick`, `open`, `final`). The readers find things by visible text and labels, never by a site's class names.
- Values never leave the browser process except into `.env`: not in the result, not in logs, not in pictures (blur before every picture).
- The last button is pressed only inside an approved plan (`dev-step console`, `CONNECT_AI_PLAN`).
- Each recipe has recorded sign-in pages in `tests/fixtures/` so `npm test` stays offline. A real console run needs the person's own signed-in account; it is never part of the tests.
- Facts in recipes (menu names, key prefixes) carry the date they were read (`CHECKED`). A console that changed shows up as `missing` or `handed-back`, never as a guess.
