// Console recipes: the jobs people did by hand in a provider's web console (copy the test keys, add a redirect URI,
// register a webhook, make an app or a token), done in your own browser (ELDO first, Ego Lite) the way github web works:
// read the page, plan, fill, take a picture, stop before the button that changes anything, and press it only inside approve.
// Official CLIs and APIs come first (lib/payapi.mjs, lib/backends.mjs, lib/dns.mjs); a recipe is for the parts with no API.
//
// The person's turn is never automated: sign-in, passwords, codes, CAPTCHA and bot checks, new accounts, terms and consent,
// business, ID, bank or card facts, payments, and anything live. Then the gold banner (askHuman) hands the page over and the
// run waits until they press Done. When a page is not what the recipe knows, the page is handed over too, with the exact
// values to type, and nothing is guessed.
// Keys read from a page go straight into .env (lib/envfile.mjs) inside the browser's own Node process: they never travel
// in the result, the log or the screen, live keys are refused, and every key on the page is blurred before any picture.
import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {KIT} from './name.mjs';
import * as ego from './ego.mjs';
import {makePlan} from './gate.mjs';

export const CHECKED = '2026-11-29';

const SIGN_IN = (who) => `${who} 로그인은 직접 해 주세요. 로그인하신 다음 금색 배너의 다 했어요를 눌러 주세요. Please sign in to ${who} yourself, then press Done.`;
const BLOCKED = '이 사이트가 자동 브라우저를 확인하고 있어요. 확인은 직접 해 주시고 다 했어요를 눌러 주세요. The site is checking for automation: please do the check yourself, then press Done.';
const KEYS_HIDDEN = '키가 화면에 보이게 해 주세요 (보기 버튼). 키트는 값을 .env 에만 넣어요. Make the keys visible on the page, then press Done.';
const DIFFERS = '화면이 키트가 아는 모양과 달라요. 아래 값대로 직접 해 주시고 다 했어요를 눌러 주세요. The page differs from what the kit knows: please do it by hand with these values, then press Done.';

// ---------------------------------------------------------------- the catalog
// Each recipe: where it starts, the steps, the keys it reads (regex sources, matched whole, near a label, away from others),
// the guide (what the person types when the page differs) and the steps that are always theirs. Menu names follow the
// official docs, read on CHECKED. A step text list is regex sources, case-insensitive.
// args: the values a recipe types (checked again in dev-step). to: 'env' (the project's .env) or 'ops' (.connect-ai-dev/ops.env).
const TOSS = {signinHosts: ['app.tosspayments.com/signin', 'accounts.tosspayments.com'], consoleHosts: ['developers.tosspayments.com/my']};
const KAKAO = {signinHosts: ['accounts.kakao.com/login'], consoleHosts: ['developers.kakao.com/console']};
const NAVER = {signinHosts: ['nid.naver.com/nidlogin'], consoleHosts: ['developers.naver.com/apps']};
const GOOGLE = {signinHosts: ['accounts.google.com'], consoleHosts: ['console.cloud.google.com']};

export const RECIPES = {
  'toss-keys': {provider: 'toss', area: 'payments', kind: 'read', ...TOSS,
    title: '토스페이먼츠 테스트 키 읽기', en: 'Read the Toss Payments test keys (payment widget)',
    start: 'https://developers.tosspayments.com/my/api-keys', doc: 'https://docs.tosspayments.com/reference/using-api/api-keys',
    keys: [
      {env: 'TOSS_CLIENT_KEY', re: 'test_gck_[A-Za-z0-9_]{8,}', label: ['클라이언트 키', 'client key'], avoid: ['API 개별', '라이브', 'live']},
      {env: 'TOSS_SECRET_KEY', re: 'test_gsk_[A-Za-z0-9_]{8,}', label: ['시크릿 키', 'secret key'], avoid: ['API 개별', '라이브', 'live']},
    ],
    steps: [
      {step: '개발자센터 API 키 열기', go: '{start}'},
      {ready: ['결제위젯 연동 키', 'API 키', 'API keys', 'test_g?ck_'], ms: 20000},
      {reveal: ['^보기$', '^표시$', '^show$', '^reveal'], optional: true},
      {step: '테스트 키를 .env 에 넣기', keys: true},
    ],
    guide: ['개발자센터 > API 키 > 결제위젯 연동 키 (테스트): 클라이언트 키는 TOSS_CLIENT_KEY, 시크릿 키는 TOSS_SECRET_KEY 로 .env 에 넣어 주세요.'],
    human: ['토스페이먼츠 개발자센터 로그인'],
    note: 'The service template uses the payment widget, so it reads the widget keys (test_gck_, test_gsk_), never the live ones.'},

  'toss-webhook': {provider: 'toss', area: 'payments', kind: 'change', ...TOSS, args: {url: 'https', name: 'name'},
    title: '토스페이먼츠 웹훅 등록', en: 'Register the Toss Payments webhook',
    start: 'https://developers.tosspayments.com/my/webhooks', doc: 'https://docs.tosspayments.com/guides/v2/webhook',
    verify: '{url}',
    steps: [
      {step: '웹훅 메뉴 열기', go: '{start}'},
      {ready: ['웹훅', 'webhook'], ms: 20000},
      {already: '{url}'},
      {step: '등록 창 열기', open: {text: ['웹훅 등록하기', '^웹훅 등록$', 'add webhook', 'register webhook']}},
      {step: '이름과 주소 넣기', fill: {label: ['웹훅 이름', '^이름', 'name'], value: '{name}'}},
      {fill: {label: ['웹훅 URL', 'URL'], value: '{url}'}},
      {check: {label: ['PAYMENT_STATUS_CHANGED']}, optional: true},
      {step: '등록 버튼 앞에서 멈춤', final: {text: ['^등록하기$', '^등록$', '^register$', '^save$', '^저장$']}},
    ],
    guide: ['개발자센터 > 웹훅 > 웹훅 등록하기', '이름: {name}', 'URL: {url}', '이벤트: PAYMENT_STATUS_CHANGED', '그다음 등록하기'],
    human: ['토스페이먼츠 개발자센터 로그인']},

  'kakao-keys': {provider: 'kakao', area: 'login', kind: 'read', ...KAKAO, args: {app: 'appid?'},
    title: '카카오 로그인 키 읽기', en: 'Read the Kakao REST API key and client secret',
    start: 'https://developers.kakao.com/console/app', doc: 'https://developers.kakao.com/docs/latest/ko/kakaologin/prerequisite',
    keys: [
      {env: 'KAKAO_CLIENT_ID', re: '[0-9a-f]{32}', label: ['REST API 키', 'REST API key'], avoid: ['admin', '어드민', 'javascript', 'native', '네이티브']},
      {env: 'KAKAO_CLIENT_SECRET', re: '[A-Za-z0-9]{32}', label: ['클라이언트 시크릿', 'client secret'], avoid: ['admin', '어드민', 'javascript', 'native', '네이티브']},
    ],
    steps: [
      {step: '내 애플리케이션 열기', go: '{start}'},
      {apps: {link: '/console/app/(\\d+)', go: 'https://developers.kakao.com/console/app/{app}'}},
      {step: '플랫폼 키 열기', open: {text: ['^플랫폼 키$', '^platform keys?$', '^앱 키$']}, optional: true},
      {ready: ['REST API 키', 'REST API key'], ms: 20000},
      {open: {text: ['^REST API 키$', '^REST API key$']}, optional: true},
      {ready: ['클라이언트 시크릿', 'client secret', '리다이렉트 URI', 'redirect uri'], ms: 8000, optional: true},
      {reveal: ['^보기$', '^show$'], optional: true},
      {step: '키를 .env 에 넣기', keys: true},
    ],
    guide: ['앱 > 플랫폼 키 > REST API 키: 키는 KAKAO_CLIENT_ID, 클라이언트 시크릿은 KAKAO_CLIENT_SECRET 로 .env 에 넣어 주세요. Admin 키는 넣지 마세요.'],
    human: ['카카오 계정 로그인']},

  'kakao-redirect': {provider: 'kakao', area: 'login', kind: 'change', ...KAKAO, args: {app: 'appid?', uri: 'url'},
    title: '카카오 로그인 리다이렉트 URI 등록', en: 'Add the redirect URI to the Kakao REST API key',
    start: 'https://developers.kakao.com/console/app', doc: 'https://developers.kakao.com/docs/latest/ko/kakaologin/prerequisite',
    verify: '{uri}',
    steps: [
      {step: '내 애플리케이션 열기', go: '{start}'},
      {apps: {link: '/console/app/(\\d+)', go: 'https://developers.kakao.com/console/app/{app}'}},
      {step: 'REST API 키 열기', open: {text: ['^플랫폼 키$', '^platform keys?$', '^앱 키$']}, optional: true},
      {open: {text: ['^REST API 키$', '^REST API key$']}, optional: true},
      {ready: ['리다이렉트 URI', 'redirect uri'], ms: 20000},
      {already: '{uri}'},
      {open: {text: ['^(리다이렉트 URI )?(등록|추가|수정)$', '^(add|register|edit)( redirect uri)?$']}, optional: true},
      {step: '주소 넣기', fill: {label: ['리다이렉트 URI', 'redirect uri'], value: '{uri}'}},
      {step: '저장 버튼 앞에서 멈춤', final: {text: ['^저장$', '^save$', '^확인$']}},
    ],
    guide: ['앱 > 플랫폼 키 > REST API 키 > 리다이렉트 URI', '추가: {uri}', '그다음 저장'],
    human: ['카카오 계정 로그인', '동의항목 (닉네임, 프로필 사진, 이메일은 비즈 앱만) 고르기']},

  'kakao-login-on': {provider: 'kakao', area: 'login', kind: 'change', ...KAKAO, args: {app: 'appid?'},
    title: '카카오 로그인 사용 설정 켜기', en: 'Turn Kakao Login on for the app',
    start: 'https://developers.kakao.com/console/app', doc: 'https://developers.kakao.com/docs/latest/ko/kakaologin/prerequisite',
    steps: [
      {step: '내 애플리케이션 열기', go: '{start}'},
      {apps: {link: '/console/app/(\\d+)', go: 'https://developers.kakao.com/console/app/{app}'}},
      {step: '카카오 로그인 메뉴', open: {text: ['^카카오 로그인$', '^kakao login$']}},
      {open: {text: ['^사용 설정$', '^general$', '^일반$']}, optional: true},
      {ready: ['사용 설정', '상태', 'status'], ms: 15000},
      {step: '켜기 앞에서 멈춤', final: {kind: 'switch', text: ['사용 설정', '카카오 로그인', 'kakao login', '상태', 'status']}},
    ],
    guide: ['앱 > 카카오 로그인 > 사용 설정: 상태 ON'],
    human: ['카카오 계정 로그인']},

  'kakao-app': {provider: 'kakao', area: 'login', kind: 'change', ...KAKAO, args: {name: 'name'},
    title: '카카오 앱 만들기 (이름만 넣어 드려요)', en: 'Start a new Kakao app (the kit fills the name; the rest is yours)',
    start: 'https://developers.kakao.com/console/app', doc: 'https://developers.kakao.com/docs/latest/ko/app-setting/app',
    steps: [
      {step: '내 애플리케이션 열기', go: '{start}'},
      {ready: ['애플리케이션', 'application'], ms: 20000},
      {step: '앱 추가 창', open: {text: ['애플리케이션 추가', '^앱 생성$', '^새 앱', 'add application', 'create app']}},
      {fill: {label: ['앱 이름', 'app name'], value: '{name}'}},
      {step: '회사명, 카테고리, 운영정책 동의는 직접', human: '회사명, 카테고리, 운영정책 동의와 저장은 직접 해 주세요. Company name, category, the policy agreement and Save are yours.'},
    ],
    guide: ['내 애플리케이션 > 애플리케이션 추가하기', '앱 이름: {name}', '회사명, 카테고리, 운영정책 동의, 저장은 직접'],
    human: ['카카오 계정 로그인', '회사명 (사업자 정보)', '운영정책 동의', '저장']},

  'naver-app': {provider: 'naver', area: 'login', kind: 'change', ...NAVER, args: {name: 'name', site: 'url', uri: 'url'},
    title: '네이버 로그인 애플리케이션 등록', en: 'Register a Naver Login application',
    start: 'https://developers.naver.com/apps/#/register?api=nvlogin', doc: 'https://developers.naver.com/docs/login/devguide/devguide.md',
    keys: [
      {env: 'NAVER_CLIENT_ID', re: '[A-Za-z0-9_]{16,24}', label: ['client id'], avoid: ['client secret']},
      {env: 'NAVER_CLIENT_SECRET', re: '[A-Za-z0-9_]{8,12}', label: ['client secret'], avoid: []},
    ],
    steps: [
      {step: '등록 화면 열기', go: '{start}'},
      {ready: ['애플리케이션 이름', 'application name', '약관', '휴대폰'], ms: 20000},
      {when: ['개발자 이용약관', '휴대폰 인증', '계정 정보 등록'], unless: ['애플리케이션 이름', 'application name'], again: true, ready2: ['애플리케이션 이름', 'application name'], human: '처음이시면 네이버 개발자 약관 동의와 휴대폰 인증은 직접 해 주세요. 끝나면 다 했어요. First time: the developer terms and phone check are yours.'},
      {step: '이름과 주소 넣기', fill: {label: ['애플리케이션 이름', 'application name'], value: '{name}'}},
      {pick: {label: ['사용 API', 'API'], value: '네이버 로그인'}, optional: true},
      {open: {text: ['^PC ?웹$', '^PC web$']}, optional: true},
      {fill: {label: ['서비스 URL', 'service url'], value: '{site}'}},
      {fill: {label: ['Callback URL', '콜백'], value: '{uri}'}},
      {step: '등록하기 앞에서 멈춤', final: {text: ['^등록하기$', '^register$']}},
      {ready: ['Client ID'], ms: 15000, optional: true},
      {step: '키를 .env 에 넣기', keys: true, optional: true},
    ],
    guide: ['Application > 애플리케이션 등록', '이름: {name}', '사용 API: 네이버 로그인 (제공 정보는 직접 고르기)', '환경: PC 웹, 서비스 URL: {site}', 'Callback URL: {uri}', '그다음 등록하기'],
    human: ['네이버 로그인', '처음이면 개발자 약관 동의와 휴대폰 인증', '제공 정보 고르기', '서비스 공개 전 검수 요청']},

  'naver-keys': {provider: 'naver', area: 'login', kind: 'read', ...NAVER, args: {app: 'naverid?'},
    title: '네이버 로그인 키 읽기', en: 'Read the Naver Login client ID and secret',
    start: 'https://developers.naver.com/apps/#/myapps', doc: 'https://developers.naver.com/docs/login/devguide/devguide.md',
    keys: [
      {env: 'NAVER_CLIENT_ID', re: '[A-Za-z0-9_]{16,24}', label: ['client id'], avoid: ['client secret']},
      {env: 'NAVER_CLIENT_SECRET', re: '[A-Za-z0-9_]{8,12}', label: ['client secret'], avoid: []},
    ],
    steps: [
      {step: '내 애플리케이션 열기', go: '{start}'},
      {apps: {link: '#/myapps/([A-Za-z0-9_]{16,24})', go: 'https://developers.naver.com/apps/#/myapps/{app}/overview'}},
      {ready: ['Client ID'], ms: 20000},
      {reveal: ['^보기$', '^show$'], optional: true},
      {step: '키를 .env 에 넣기', keys: true},
    ],
    guide: ['내 애플리케이션 > 개요: Client ID 는 NAVER_CLIENT_ID, Client Secret 은 NAVER_CLIENT_SECRET 로 .env 에 넣어 주세요.'],
    human: ['네이버 로그인']},

  'naver-callback': {provider: 'naver', area: 'login', kind: 'change', ...NAVER, args: {app: 'naverid?', uri: 'url'},
    title: '네이버 로그인 Callback URL 추가', en: 'Add a Naver Login callback URL',
    start: 'https://developers.naver.com/apps/#/myapps', doc: 'https://developers.naver.com/docs/login/devguide/devguide.md',
    verify: '{uri}',
    steps: [
      {step: '내 애플리케이션 열기', go: '{start}'},
      {apps: {link: '#/myapps/([A-Za-z0-9_]{16,24})', go: 'https://developers.naver.com/apps/#/myapps/{app}/config'}},
      {ready: ['Callback URL'], ms: 20000},
      {already: '{uri}'},
      {open: {text: ['^\\+$', '^추가$', '^add$']}, optional: true},
      {step: '주소 넣기', fill: {label: ['Callback URL'], value: '{uri}', empty: true}},
      {step: '수정 앞에서 멈춤', final: {text: ['^수정$', '^저장$', '^save$']}},
    ],
    guide: ['내 애플리케이션 > API 설정 > 네이버 로그인 Callback URL (최대 5개)', '추가: {uri}', '그다음 수정'],
    human: ['네이버 로그인']},

  'google-client': {provider: 'google', area: 'login', kind: 'change', ...GOOGLE, args: {project: 'gcp?', name: 'name', uri: 'url'},
    title: 'Google 로그인 OAuth 클라이언트 만들기', en: 'Create a Google OAuth client (web application)',
    start: 'https://console.cloud.google.com/auth/clients/create{q:project}', doc: 'https://support.google.com/cloud/answer/15549257',
    to: 'env',
    keys: [
      {env: 'GOOGLE_CLIENT_ID', re: '[0-9]{6,}-[a-z0-9]{20,}\\.apps\\.googleusercontent\\.com', label: [], avoid: []},
      {env: 'GOOGLE_CLIENT_SECRET', re: 'GOCSPX-[A-Za-z0-9_-]{20,}', label: [], avoid: []},
    ],
    steps: [
      {step: '클라이언트 만들기 열기', go: '{start}'},
      {ready: ['application type', '애플리케이션 유형', 'branding', '브랜딩', 'OAuth 동의', 'consent', 'get started', '시작하기', 'not configured'], ms: 30000},
      {when: ['get started', '시작하기', 'branding', '브랜딩', 'consent', '동의 화면'], unless: ['application type', '애플리케이션 유형'], again: true, ready2: ['application type', '애플리케이션 유형'], human: 'OAuth 동의 화면 (앱 이름, 지원 이메일)은 직접 만들어 주세요. 끝나면 다 했어요. The consent screen (app name, support email) is yours.'},
      {step: '웹 애플리케이션 고르기', pick: {label: ['application type', '애플리케이션 유형'], value: 'Web application|웹 애플리케이션'}},
      {fill: {label: ['\\bname\\b', '이름'], avoid: ['uri', 'url'], value: '{name}'}},
      {step: '리다이렉트 URI 넣기', open: {text: ['^\\+? ?add uri$', '^\\+? ?uri 추가$']}, near: ['redirect', '리디렉션'], optional: true},
      {fill: {label: ['uris? 1', 'uri'], value: '{uri}', empty: true, near: ['redirect', '리디렉션']}},
      {step: '만들기 앞에서 멈춤', final: {text: ['^create$', '^만들기$']}},
      {ready: ['client id', '클라이언트 id', 'apps.googleusercontent.com'], ms: 20000},
      {step: '키를 .env 에 넣기', keys: true},
      {human: '클라이언트 보안 비밀은 이 화면에서만 보여요. 키트가 .env 에 넣었어요. 확인하셨으면 다 했어요를 눌러 주세요. The secret shows only now; it is in .env.', optional: true, onlyIfMissingKeys: true},
    ],
    guide: ['Google Auth Platform > Clients > Create client', '유형: Web application, 이름: {name}', 'Authorized redirect URIs: {uri}', 'Create, 그다음 Client ID 는 GOOGLE_CLIENT_ID, Client secret 은 GOOGLE_CLIENT_SECRET 로 .env 에'],
    human: ['Google 로그인', '처음이면 OAuth 동의 화면 (앱 이름, 지원 이메일)', '외부 공개 전 게시 상태와 검증']},

  'google-redirect': {provider: 'google', area: 'login', kind: 'change', ...GOOGLE, args: {project: 'gcp?', client: 'gclient', uri: 'url'},
    title: 'Google OAuth 클라이언트에 리다이렉트 URI 추가', en: 'Add a redirect URI to a Google OAuth client',
    start: 'https://console.cloud.google.com/auth/clients/{client}{q:project}', doc: 'https://support.google.com/cloud/answer/15549257',
    verify: '{uri}',
    steps: [
      {step: '클라이언트 열기', go: '{start}'},
      {ready: ['redirect', '리디렉션'], ms: 30000},
      {already: '{uri}'},
      {open: {text: ['^\\+? ?add uri$', '^\\+? ?uri 추가$']}, near: ['redirect', '리디렉션']},
      {step: '주소 넣기', fill: {label: ['uris? \\d', 'uri'], value: '{uri}', empty: true, near: ['redirect', '리디렉션']}},
      {step: '저장 앞에서 멈춤', final: {text: ['^save$', '^저장$']}},
    ],
    guide: ['Google Auth Platform > Clients > (클라이언트) > Authorized redirect URIs', '추가: {uri}', '그다음 Save'],
    human: ['Google 로그인']},

  'paypal-keys': {provider: 'paypal', area: 'payments', kind: 'read', signinHosts: ['www.paypal.com/signin'], consoleHosts: ['developer.paypal.com/dashboard'],
    title: 'PayPal 샌드박스 앱 키 읽기', en: 'Read the PayPal sandbox app client ID and secret',
    start: 'https://developer.paypal.com/dashboard/applications/sandbox', doc: 'https://developer.paypal.com/api/rest/',
    fixedEnv: {PAYPAL_ENV: 'sandbox'},
    keys: [
      {env: 'PAYPAL_CLIENT_ID', re: 'A[A-Za-z0-9_-]{60,90}', label: ['client id'], avoid: ['secret']},
      {env: 'PAYPAL_CLIENT_SECRET', re: 'E[A-Za-z0-9_-]{60,90}', label: ['secret'], avoid: ['client id']},
    ],
    steps: [
      {step: '샌드박스 앱 목록', go: '{start}'},
      {ready: ['apps & credentials', 'sandbox', 'create app'], ms: 20000},
      {open: {text: ['^default application$']}, optional: true},
      {ready: ['client id'], ms: 15000},
      {reveal: ['^show$', 'show secret', '^보기$'], optional: true},
      {step: '키를 .env 에 넣기', keys: true},
    ],
    guide: ['Apps & Credentials > Sandbox > (앱): Client ID 는 PAYPAL_CLIENT_ID, Secret 은 PAYPAL_CLIENT_SECRET 로 .env 에, PAYPAL_ENV=sandbox'],
    human: ['PayPal 개발자 로그인']},

  'paypal-app': {provider: 'paypal', area: 'payments', kind: 'change', signinHosts: ['www.paypal.com/signin'], consoleHosts: ['developer.paypal.com/dashboard'], args: {name: 'name'},
    title: 'PayPal 샌드박스 앱 만들기', en: 'Create a PayPal sandbox app',
    start: 'https://developer.paypal.com/dashboard/applications/sandbox', doc: 'https://developer.paypal.com/api/rest/',
    fixedEnv: {PAYPAL_ENV: 'sandbox'},
    keys: [
      {env: 'PAYPAL_CLIENT_ID', re: 'A[A-Za-z0-9_-]{60,90}', label: ['client id'], avoid: ['secret']},
      {env: 'PAYPAL_CLIENT_SECRET', re: 'E[A-Za-z0-9_-]{60,90}', label: ['secret'], avoid: ['client id']},
    ],
    steps: [
      {step: '샌드박스 앱 목록', go: '{start}'},
      {ready: ['create app'], ms: 20000},
      {already: '{name}'},
      {open: {text: ['^create app$']}},
      {step: '앱 이름 넣기', fill: {label: ['app name'], value: '{name}'}},
      {pick: {label: ['type', 'merchant'], value: 'Merchant'}, optional: true},
      {step: '만들기 앞에서 멈춤', final: {text: ['^create app$']}},
      {ready: ['client id'], ms: 20000},
      {reveal: ['^show$', 'show secret'], optional: true},
      {step: '키를 .env 에 넣기', keys: true},
    ],
    guide: ['Apps & Credentials > Sandbox > Create App', '이름: {name}, 유형: Merchant', 'Create App, 그다음 Client ID 와 Secret 을 .env 에'],
    human: ['PayPal 개발자 로그인']},

  'polar-token': {provider: 'polar', area: 'payments', kind: 'change', signinHosts: ['sandbox.polar.sh/auth', 'sandbox.polar.sh/login'], consoleHosts: ['sandbox.polar.sh/dashboard'], args: {name: 'name'},
    title: 'Polar 샌드박스 액세스 토큰 만들기', en: 'Create a Polar sandbox organization access token',
    start: 'https://sandbox.polar.sh/dashboard', doc: 'https://polar.sh/docs/integrate/oat',
    fixedEnv: {POLAR_SERVER: 'sandbox'},
    keys: [{env: 'POLAR_ACCESS_TOKEN', re: 'polar_oat_[A-Za-z0-9_-]{20,}', label: [], avoid: []}],
    steps: [
      {step: '샌드박스 대시보드', go: '{start}'},
      {ready: ['settings', '설정'], ms: 20000},
      {open: {text: ['^settings$', '^설정$']}},
      {open: {text: ['^developers$', '^access tokens$']}, optional: true},
      {ready: ['access tokens', 'new token'], ms: 15000},
      {open: {text: ['^new token$', '^create token$']}},
      {step: '이름 넣기', fill: {label: ['\\bname\\b', '이름'], value: '{name}'}},
      {human: '권한(scope)과 만료일은 직접 골라 주세요. 다 했어요를 누르시면 키트가 만들기를 눌러요. Pick the scopes and expiry yourself, then press Done.', applyOnly: true},
      {step: '만들기 앞에서 멈춤', final: {text: ['^create$', '^create token$']}},
      {ready: ['polar_oat_'], ms: 15000},
      {step: '토큰을 .env 에 넣기', keys: true},
    ],
    guide: ['Settings > Developers > Access Tokens > New Token', '이름: {name}', 'Create, 그다음 토큰을 POLAR_ACCESS_TOKEN 으로 .env 에, POLAR_SERVER=sandbox'],
    human: ['Polar 로그인', '조직(Organization) 만들기', '권한과 만료일 고르기']},

  'paddle-key': {provider: 'paddle', area: 'payments', kind: 'change', signinHosts: ['sandbox-login.paddle.com'], consoleHosts: ['sandbox-vendors.paddle.com'], args: {name: 'name'},
    title: 'Paddle 샌드박스 API 키 만들기', en: 'Create a Paddle sandbox API key',
    start: 'https://sandbox-vendors.paddle.com/authentication-v2', doc: 'https://developer.paddle.com/api-reference/about/api-keys',
    keys: [{env: 'PADDLE_API_KEY', re: 'pdl_sdbx_apikey_[A-Za-z0-9_]{20,}', label: [], avoid: []}],
    steps: [
      {step: 'API 키 화면', go: '{start}'},
      {ready: ['api keys', 'new api key'], ms: 20000},
      {open: {text: ['^new api key$', '^\\+ ?new api key$']}},
      {step: '이름 넣기', fill: {label: ['\\bname\\b', '이름'], value: '{name}'}},
      {human: '권한과 만료일은 직접 골라 주세요. 다 했어요를 누르시면 키트가 저장을 눌러요. Pick the permissions and expiry yourself, then press Done.', applyOnly: true},
      {step: '저장 앞에서 멈춤', final: {text: ['^save$', '^create$']}},
      {ready: ['pdl_sdbx_'], ms: 15000},
      {step: '키를 .env 에 넣기', keys: true},
    ],
    guide: ['Developer tools > Authentication > API keys > New API key', '이름: {name}', 'Save, 그다음 키를 PADDLE_API_KEY 로 .env 에'],
    human: ['Paddle 샌드박스 로그인', '권한과 만료일 고르기']},

  'stripe-keys': {provider: 'stripe', area: 'payments', kind: 'read', signinHosts: ['dashboard.stripe.com/login'], consoleHosts: ['dashboard.stripe.com/test'],
    title: 'Stripe 테스트 키 읽기', en: 'Read the Stripe test secret key',
    start: 'https://dashboard.stripe.com/test/apikeys', doc: 'https://docs.stripe.com/keys',
    keys: [{env: 'STRIPE_SECRET_KEY', re: 'sk_test_[A-Za-z0-9]{20,}', label: [], avoid: []}],
    steps: [
      {step: '테스트 API 키 화면', go: '{start}'},
      {ready: ['api keys', 'secret key'], ms: 20000},
      {reveal: ['reveal test key', '^reveal$'], optional: true},
      {step: '키를 .env 에 넣기', keys: true},
    ],
    guide: ['Developers > API keys (Test mode): Secret key 를 STRIPE_SECRET_KEY 로 .env 에'],
    human: ['Stripe 로그인', '키를 보려고 비밀번호를 다시 물으면 그것도 직접']},

  'portone-keys': {provider: 'portone', area: 'payments', kind: 'read', signinHosts: ['admin.portone.io/auth'], consoleHosts: ['admin.portone.io'],
    title: '포트원 상점 아이디와 테스트 채널 키 읽기', en: 'Read the PortOne store ID and test channel key',
    start: 'https://admin.portone.io/integration-v2/manage/channel', doc: 'https://developers.portone.io/opi/ko/integration/ready/readme?v=v2',
    keys: [
      {env: 'PORTONE_STORE_ID', re: 'store-[0-9a-f-]{36}', label: [], avoid: []},
      {env: 'PORTONE_CHANNEL_KEY', re: 'channel-key-[0-9a-f-]{36}', label: ['테스트', 'test'], avoid: ['실연동', 'live', '운영']},
    ],
    steps: [
      {step: '채널 관리 열기', go: '{start}'},
      {ready: ['채널', 'channel', 'store-'], ms: 20000},
      {step: '키를 .env 에 넣기', keys: true},
    ],
    guide: ['결제 연동 > 연동 정보 > 채널 관리: 테스트 채널의 채널 키는 PORTONE_CHANNEL_KEY, 상점 아이디는 PORTONE_STORE_ID', 'V2 API Secret 은 직접 발급해서 PORTONE_API_SECRET 로, 테스트 채널임을 확인하셨으면 PORTONE_TEST=1'],
    human: ['포트원 로그인', '테스트 채널 추가 (PG 선택)', 'V2 API Secret 발급', 'PORTONE_TEST=1 은 직접']},

  'cloudflare-token': {provider: 'cloudflare', area: 'domain', kind: 'change', to: 'ops', signinHosts: ['dash.cloudflare.com/login'], consoleHosts: ['dash.cloudflare.com/profile'], args: {domain: 'domain'},
    title: 'Cloudflare DNS 편집 토큰 만들기', en: 'Create a Cloudflare API token that can edit DNS of one zone',
    start: 'https://dash.cloudflare.com/profile/api-tokens', doc: 'https://developers.cloudflare.com/fundamentals/api/get-started/create-token/',
    keys: [{env: 'CLOUDFLARE_API_TOKEN', re: '[A-Za-z0-9_-]{40}', label: [], avoid: []}],
    steps: [
      {step: 'API 토큰 화면', go: '{start}'},
      {ready: ['api tokens', 'create token'], ms: 20000},
      {open: {text: ['^create token$']}},
      {step: 'DNS 편집 템플릿', open: {text: ['^use template$']}, near: ['edit zone dns']},
      {pick: {label: ['zone resources', 'specific zone', 'select'], value: '{domain}'}, optional: true},
      {open: {text: ['^continue to summary$']}},
      {step: '토큰 만들기 앞에서 멈춤', final: {text: ['^create token$']}},
      {ready: ['copy', 'token'], ms: 15000},
      {step: '토큰을 저장', keys: true},
    ],
    guide: ['My Profile > API Tokens > Create Token > Edit zone DNS (Use template)', 'Zone Resources: Include, Specific zone, {domain}', 'Continue to summary, Create Token, 그다음 토큰을 .connect-ai-dev/ops.env 의 CLOUDFLARE_API_TOKEN 에'],
    human: ['Cloudflare 로그인']},

  'resend-key': {provider: 'resend', area: 'domain', kind: 'change', signinHosts: ['resend.com/login'], consoleHosts: ['resend.com/api-keys'], args: {name: 'name'},
    title: 'Resend 보내기 전용 API 키 만들기', en: 'Create a Resend sending-only API key',
    start: 'https://resend.com/api-keys', doc: 'https://resend.com/docs/dashboard/api-keys/introduction',
    keys: [{env: 'RESEND_API_KEY', re: 're_[A-Za-z0-9_]{20,}', label: [], avoid: []}],
    steps: [
      {step: 'API 키 화면', go: '{start}'},
      {ready: ['api keys', 'create api key'], ms: 20000},
      {open: {text: ['^create api key$', '^\\+ ?create api key$']}},
      {step: '이름 넣기', fill: {label: ['\\bname\\b', '이름'], value: '{name}'}},
      {pick: {label: ['permission'], value: 'Sending access'}, optional: true},
      {step: '추가 앞에서 멈춤', final: {text: ['^add$', '^create$']}},
      {ready: ['re_'], ms: 15000},
      {step: '키를 .env 에 넣기', keys: true},
    ],
    guide: ['API Keys > Create API Key', '이름: {name}, Permission: Sending access', 'Add, 그다음 키를 RESEND_API_KEY 로 .env 에'],
    human: ['Resend 로그인']},
};
for (const [id, r] of Object.entries(RECIPES)) { r.id = id; r.checked = CHECKED; }

// which recipe a `connect <provider> <what>` means
export const CONNECT = {
  toss: {keys: 'toss-keys', webhook: 'toss-webhook'},
  kakao: {keys: 'kakao-keys', redirect: 'kakao-redirect', on: 'kakao-login-on', app: 'kakao-app'},
  naver: {app: 'naver-app', keys: 'naver-keys', callback: 'naver-callback'},
  google: {client: 'google-client', redirect: 'google-redirect'},
  paypal: {keys: 'paypal-keys', app: 'paypal-app'},
  polar: {token: 'polar-token'},
  paddle: {key: 'paddle-key'},
  stripe: {keys: 'stripe-keys'},
  portone: {keys: 'portone-keys'},
  cloudflare: {token: 'cloudflare-token'},
  resend: {key: 'resend-key'},
};

// the first thing to run for a provider: `connect <provider> <what>` (null: no console step, the keys are pasted by hand)
export const FIRST = {toss: 'keys', kakao: 'keys', naver: 'app', google: 'client', paypal: 'keys', polar: 'token', paddle: 'key', stripe: 'keys', portone: 'keys', cloudflare: 'token', resend: 'key'};
export const connectHint = (id) => (FIRST[id] ? `connect ${id} ${FIRST[id]}` : null);

// ---------------------------------------------------------------- argument checks (again in dev-step)
const CHECK = {
  url: (v) => { try { const u = new URL(v); return /^https?:$/.test(u.protocol) && !u.username && !u.password && v.length <= 2048 && !/[\s<>"'`]/.test(v); } catch { return false; } },
  https: (v) => CHECK.url(v) && v.startsWith('https://'),
  name: (v) => /^[\p{L}\p{N}][\p{L}\p{N} ._-]{0,39}$/u.test(v),
  appid: (v) => /^\d{3,12}$/.test(v),
  naverid: (v) => /^[A-Za-z0-9_]{16,24}$/.test(v),
  gcp: (v) => /^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(v),
  gclient: (v) => /^[0-9]{6,}-[a-z0-9]{20,}\.apps\.googleusercontent\.com$/.test(v),
  domain: (v) => /^(?=.{3,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(v),
};
export function checkArgs(id, args = {}) {
  const r = RECIPES[id];
  if (!r) throw new Error(`No console recipe "${String(id).slice(0, 40)}". Known: ${Object.keys(RECIPES).join(', ')}`);
  const out = {};
  for (const k of Object.keys(args)) if (!(r.args || {})[k] && !['dry'].includes(k)) throw new Error(`${id} does not take --${String(k).slice(0, 30)}`);
  for (const [k, t] of Object.entries(r.args || {})) {
    const opt = t.endsWith('?'), type = t.replace(/\?$/, '');
    const v = args[k];
    if (v === undefined || v === null || v === '' || v === true) { if (!opt) throw new Error(`${id} needs --${k}`); continue; }
    if (typeof v !== 'string' || !CHECK[type](v)) throw new Error(`${id}: --${k} is not a valid ${type === 'https' ? 'https address' : type}`);
    out[k] = v;
  }
  return out;
}
const toFlags = (args) => Object.entries(args).flatMap(([k, v]) => ['--' + k, v]);

// ---------------------------------------------------------------- the page side
// Readers run inside the page (document, location.href, arg) and in the tests on recorded pages. They mark what they find
// with data-caidev, so every click and fill is on exactly that element.
export const READERS = {
  state: function (doc, url, a) {
    let h = '', p = '';
    try { const u = new URL(url); h = u.hostname; p = u.pathname + u.hash; } catch (e) {}
    const text = String((doc.body && (doc.body.innerText || doc.body.textContent)) || '').replace(/\s+/g, ' ').trim();
    const at = h + p;
    const onConsole = (a.consoleHosts || []).some((x) => at.indexOf(x) === 0);
    const loginPath = /(^|\/)(login|signin|sign-in|sign_in|nidlogin\.login|auth\/signin)(\/|$|\.|\?)/i.test(p) || /\/openid-connect\/auth/i.test(p) || /^(accounts|login|sandbox-login)\./i.test(h);
    const listed = (a.signinHosts || []).some((x) => at.indexOf(x) === 0);
    const pw = !!doc.querySelector('input[type="password"]');
    const userBox = !!doc.querySelector('input[type="email"], input[autocomplete="username"], input[autocomplete="email"], input[name="username"], input[id="username"], input[name*="login" i], input[name="id"], input[name*="email" i], input[id*="email" i]');
    const signIn = listed || loginPath || (!onConsole && pw && userBox);
    const blocked = text.length < 4000 && /hacker detected|verify you are human|checking your browser|just a moment|unusual traffic|access denied|attention required|are you a robot|captcha|보안 확인|잠시만 기다리십시오|차단되었습니다|사람인지 확인|자동입력 방지/i.test(text + ' ' + (doc.title || ''));
    return {signIn: !!signIn, blocked, empty: text.length < 30, host: h, path: p.slice(0, 120), title: String(doc.title || '').slice(0, 120)};
  },
  // kind: field | button | check | pick | option. text: what its label or text says. near: a word its section must have.
  find: function (doc, url, a) {
    const res = (a.text || []).map((s) => new RegExp(s, 'i'));
    const avoid = (a.avoid || []).map((s) => new RegExp(s, 'i'));
    const near = (a.near || []).map((s) => new RegExp(s, 'i'));
    const clean = (s) => String(s || '').replace(/\s+/g, ' ').trim();
    const layout = (() => { try { return doc.documentElement.getBoundingClientRect().width > 0; } catch (e) { return false; } })();
    const shown = (el) => {
      if (!el || (el.closest && el.closest('[hidden], [aria-hidden="true"], template'))) return false;
      if (!layout) return !/display:\s*none|visibility:\s*hidden/i.test(el.getAttribute('style') || '');
      try { const cs = doc.defaultView.getComputedStyle(el); if (cs.display === 'none' || cs.visibility === 'hidden') return false; } catch (e) {}
      try { return el.getClientRects().length > 0; } catch (e) { return true; }
    };
    const own = (el) => clean([].slice.call(el.childNodes).filter((n) => n.nodeType === 3).map((n) => n.textContent).join(' '));
    const labelOf = (el) => {
      const parts = [];
      const id = el.getAttribute('id');
      if (id) { try { const l = doc.querySelector('label[for="' + id.replace(/["\\]/g, '') + '"]'); if (l) parts.push(l.textContent); } catch (e) {} }
      const wl = el.closest && el.closest('label'); if (wl) parts.push(wl.textContent);
      ['aria-label', 'placeholder', 'name', 'title', 'id'].forEach((k) => { const v = el.getAttribute(k); if (v) parts.push(v); });
      const lb = el.getAttribute('aria-labelledby'); if (lb) lb.split(/\s+/).forEach((x) => { const t = doc.getElementById(x); if (t) parts.push(t.textContent); });
      let p = el.parentElement;
      for (let i = 0; i < 3 && p; i++, p = p.parentElement) { const t = clean(p.textContent); if (t && t.length < 120) { parts.push(t); break; } }
      return clean(parts.join(' | '));
    };
    const textOf = (el) => clean(el.textContent) || clean(el.getAttribute('aria-label')) || clean(el.getAttribute('value')) || clean(el.getAttribute('title'));
    const sel = {
      field: 'input:not([type=hidden]):not([type=submit]):not([type=button]):not([type=checkbox]):not([type=radio]):not([type=file]), textarea, [contenteditable="true"]',
      button: 'button, [role=button], a, input[type=submit], input[type=button], [role=tab], [role=menuitem], [role=link]',
      check: 'input[type=checkbox], [role=checkbox], [role=switch], input[type=radio], [role=radio]',
      pick: 'select, [role=combobox], [aria-haspopup=listbox]',
      option: '[role=option], option, li, mat-option, [role=menuitemradio]',
    }[a.kind];
    const nearOk = (el) => { if (!near.length) return true; let p = el.parentElement; for (let i = 0; i < 8 && p; i++, p = p.parentElement) if (near.some((r) => r.test(clean(p.textContent).slice(0, 400)))) return true; return false; };
    let best = null, all = 0;
    doc.querySelectorAll(sel).forEach((el) => {
      if (!shown(el) || !nearOk(el)) return;
      const label = a.kind === 'field' || a.kind === 'check' || a.kind === 'pick' ? labelOf(el) : textOf(el);
      if (!res.some((r) => r.test(label)) || avoid.some((r) => r.test(label))) return;
      if (a.kind === 'field' && a.empty && (el.value || el.getAttribute('value'))) return;
      all++;
      const score = label.length;
      if (!best || score < best.score) best = {el, label, score};
    });
    if (!best) return {found: false};
    doc.querySelectorAll('[data-caidev="' + a.mark + '"]').forEach((x) => x.removeAttribute('data-caidev'));
    const el = best.el;
    el.setAttribute('data-caidev', a.mark);
    const type = String(el.getAttribute('type') || '').toLowerCase();
    const ac = String(el.getAttribute('autocomplete') || '').toLowerCase();
    const label = best.label;
    const sensitive = type === 'password' || /one-time-code|cc-|current-password|new-password/.test(ac) ||
      /password|passwd|비밀번호|\botp\b|one-time|인증번호|verification code|card number|카드 ?번호|\bcvc\b|\bcvv\b|계좌|account number|routing|iban|사업자 ?등록 ?번호|business registration|주민|resident|\bssn\b|passport|여권|생년월일|birth/i.test(label);
    const terms = /동의|agree|terms|약관|consent|policy|정책|privacy|개인정보 수집/i.test(label);
    const live = /\blive\b|라이브|실연동|운영 ?모드|production|go live/i.test(label);
    const disabled = el.disabled === true || el.getAttribute('disabled') !== null || el.getAttribute('aria-disabled') === 'true';
    const checked = el.checked === true || el.getAttribute('aria-checked') === 'true' || el.getAttribute('checked') !== null;
    const submit = type === 'submit' || (el.tagName === 'BUTTON' && (el.getAttribute('type') || 'submit') === 'submit' && !!(el.closest && el.closest('form')));
    return {found: true, count: all, tag: el.tagName.toLowerCase(), type, label: label.slice(0, 60), sensitive, terms, live, disabled, checked, submit};
  },
  has: function (doc, url, text) {
    const t = String(text || '').toLowerCase();
    if (!t) return {has: false};
    const body = String((doc.body && (doc.body.innerText || doc.body.textContent)) || '').toLowerCase();
    if (body.indexOf(t) >= 0) return {has: true};
    let v = false;
    doc.querySelectorAll('input, textarea').forEach((el) => { if (String(el.value || el.getAttribute('value') || '').toLowerCase() === t) v = true; });
    return {has: v};
  },
  // the links of the person's apps (ids only), for recipes that work on one app
  apps: function (doc, url, a) {
    const re = new RegExp(a.link);
    const seen = {};
    doc.querySelectorAll('a[href]').forEach((el) => { const m = re.exec(el.getAttribute('href') || ''); if (m && !seen[m[1]]) seen[m[1]] = String(el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 40); });
    return {apps: Object.keys(seen).map((id) => ({id, name: seen[id]}))};
  },
  // key-shaped values on the page: whole matches only, next to their label, away from the others. Values go back to the
  // browser's Node process only, which writes them to .env.
  keys: function (doc, url, specs) {
    const clean = (s) => String(s || '').replace(/\s+/g, ' ').trim();
    const cands = [];
    doc.querySelectorAll('input, textarea').forEach((el) => { const v = clean(el.value || el.getAttribute('value')); if (v) cands.push({el, v}); });
    doc.querySelectorAll('body *').forEach((el) => {
      if (/^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE)$/.test(el.tagName)) return;
      const t = clean([].slice.call(el.childNodes).filter((n) => n.nodeType === 3).map((n) => n.textContent).join(''));
      if (t && t.length < 400) cands.push({el, v: t});
    });
    return specs.map((s) => {
      const re = new RegExp('^(?:' + s.re + ')$');
      const label = (s.label || []).map((x) => new RegExp(x, 'i'));
      const avoid = (s.avoid || []).map((x) => new RegExp(x, 'i'));
      let hits = cands.filter((c) => re.test(c.v));
      if (label.length) {
        hits = hits.map((c) => {
          let p = c.el;
          for (let d = 0; d < 7 && p; d++, p = p.parentElement) {
            const t = clean(p.textContent).replace(c.v, ' ');
            if (label.some((r) => r.test(t))) return avoid.some((r) => r.test(t)) ? null : {v: c.v, d};
          }
          return null;
        }).filter(Boolean);
        const min = Math.min.apply(null, hits.map((x) => x.d).concat([99]));
        hits = hits.filter((x) => x.d === min);
      }
      const vals = hits.map((x) => x.v).filter((v, i, arr) => arr.indexOf(v) === i);
      return {env: s.env, value: vals.length === 1 ? vals[0] : null, found: vals.length, ambiguous: vals.length > 1};
    });
  },
  // blur every key-shaped value before a picture (and leave it blurred)
  blur: function (doc, url, patterns) {
    const res = (patterns || []).map((s) => new RegExp('(?:' + s + ')'));
    let n = 0;
    const hit = (v) => res.some((r) => r.test(v));
    doc.querySelectorAll('input, textarea').forEach((el) => { if (hit(String(el.value || el.getAttribute('value') || ''))) { el.style.filter = 'blur(8px)'; n++; } });
    doc.querySelectorAll('body *').forEach((el) => {
      const t = [].slice.call(el.childNodes).filter((x) => x.nodeType === 3).map((x) => x.textContent).join('');
      if (t && hit(t)) { el.style.filter = 'blur(8px)'; n++; }
    });
    return {blurred: n};
  },
};
export const readersSource = () => '{' + Object.entries(READERS).map(([k, f]) => `${JSON.stringify(k)}: ${f.toString()}`).join(',\n') + '}';

// Generic patterns that are blurred in every picture, on top of the recipe's own keys
const BLUR_ALWAYS = ['(?:sk|rk|pk)_(?:test|live)_[A-Za-z0-9]{8,}', '(?:test|live)_g?(?:ck|sk)_[A-Za-z0-9_]{8,}', 'polar_oat_[A-Za-z0-9_-]{8,}', 'pdl_(?:sdbx|live)_[A-Za-z0-9_]{8,}', 'GOCSPX-[A-Za-z0-9_-]{8,}', 'whsec_[A-Za-z0-9+/=]{8,}', 're_[A-Za-z0-9_]{20,}'];

// The interpreter: runs inside the browser's Node process (in the script wrap() writes). It returns the result object.
// tools: {task, page, P, say, read, askHuman, step, mark}
async function recipeRun(tools) {
  const {page, P, say, read, askHuman, step, mark} = tools;
  const rx = P.recipe;
  const args = P.args || {};
  const fillV = (s) => String(s == null ? '' : s).replace(/\{q:(\w+)\}/g, (m, k) => (args[k] ? '?' + k + '=' + encodeURIComponent(args[k]) : '')).replace(/\{(\w+)\}/g, (m, k) => (k === 'start' ? fillV(rx.start) : args[k] != null ? args[k] : m));
  const guide = () => (rx.guide || []).map(fillV);
  const sleep = (ms) => page.waitForTimeout(ms);
  const settle = async () => { try { await page.waitForLoadState(); } catch (e) {} };
  // some consoles never finish loading (seen live on the Stripe dashboard): read the page as it is, then the gate decides
  const go = async (u) => {
    try { await page.goto(u, {timeout: 60000}); } catch (e) { if (!/timeout/i.test(String(e && e.message || e))) throw e; say('the page did not finish loading in time; reading it as it is'); }
    await settle();
  };
  let shot = null, n = 0, envOut = [];
  const blurAll = async () => { try { await read('blur', P.blur); } catch (e) {} };
  const picture = async (name) => {
    if (!P.pic) return;
    await blurAll();
    const f = name ? P.pic.replace(/\.png$/, '-' + name + '.png') : P.pic;
    try { await page.screenshot({path: f}); shot = f; } catch (e) {}
  };
  const state = () => read('state', {signinHosts: rx.signinHosts || [], consoleHosts: rx.consoleHosts || []});
  const out = (o) => ({...o, recipe: rx.id, env: envOut, shot: o.shot || shot});
  const waitText = async (list, ms) => {
    const tries = Math.max(1, Math.round((ms || 15000) / 500));
    for (let i = 0; i < tries; i++) {
      let s = '';
      try { s = String(await page.evaluate('(function(){var b=document.body;return b?String(b.innerText||b.textContent||""):""})()') || ''); } catch (e) {
        // the page moved on while it was read (a redirect): read it again on the next round
        if (!/context was destroyed|because of a navigation|Cannot find context|frame was detached/i.test(String(e && e.message || e))) throw e;
      }
      if (list.some((t) => new RegExp(t, 'i').test(s))) return true;
      if (i < tries - 1) await sleep(500);
    }
    return false;
  };
  // the person's turn because the page is not what the recipe knows: the exact values, then wait
  const byHand = async (why) => {
    await picture('differs');
    say('page differs: ' + why);
    const back = await askHuman(DIFFERS_LINE + ' ' + guide().join(' / '));
    if (!back) return out({status: 'waiting', why, guide: guide(), keepOpen: true});
    if (rx.verify) {
      let ok = (await read('has', fillV(rx.verify))).has;
      if (!ok) { try { await page.reload(); await settle(); ok = (await read('has', fillV(rx.verify))).has; } catch (e) {} }
      await picture('after');
      return out({status: ok ? 'done-by-you' : 'handed-back', why});
    }
    if (rx.keys && rx.keys.length) await readKeys(true);
    return out({status: 'handed-back', why});
  };
  // sign-in, bot checks and pages that are still drawing
  const gate = async (url) => {
    for (let round = 0; round < 3; round++) {
      let s = await state();
      // a sign-in address is known from the URL before the page is drawn: wait for it either way, so the picture shows it
      for (let i = 0; i < 24 && s.empty && !s.blocked; i++) { await sleep(500); s = await state(); }
      if (!s.signIn && !s.blocked) return null;
      await picture(s.blocked ? 'check' : 'sign-in');
      say(s.blocked ? 'the site is checking for automation: your turn' : 'signed out: your turn to sign in');
      const back = await askHuman(s.blocked ? BLOCKED_LINE : SIGN_IN_LINE);
      if (!back) return out({status: s.blocked ? 'waiting-check' : 'waiting-sign-in', keepOpen: true});
      await go(url);
    }
    return out({status: 'waiting-sign-in', keepOpen: true});
  };
  const readKeys = async (again) => {
    const got = await read('keys', P.keySpecs);
    const entries = {}, miss = [];
    for (const g of got) { if (g.value) entries[g.env] = g.value; else miss.push(g); }
    if (miss.length && !again) {
      // the values may be hidden behind a button only the person should press (or a password prompt)
      const back = await askHuman(KEYS_LINE);
      if (back) return readKeys(true);
    }
    for (const [k, v] of Object.entries(P.fixedEnv || {})) if (Object.keys(entries).length) entries[k] = v;
    let w = [];
    if (Object.keys(entries).length) { const m = await import(P.envLib); w = m.putEnv(P.envFile, entries); }
    for (const g of got) g.value = null;
    for (const k of Object.keys(entries)) entries[k] = null;
    envOut = envOut.concat(w.map((x) => ({name: x.name, mask: x.mask, status: x.status, why: x.why})), miss.map((g) => ({name: g.env, status: 'missing', why: g.ambiguous ? 'more than one on the page; nothing guessed' : 'not on the page'})));
    return miss;
  };
  const LIVE = /\blive\b|라이브|실연동|운영 ?모드|production|go live/i;
  try {
    for (const st of rx.steps) {
      if (st.step) await step(st.step);
      if (st.go) { const u = fillV(st.go); await go(u); const g = await gate(u); if (g) return g; continue; }
      if (st.apps) {
        const list = (await read('apps', {link: st.apps.link})).apps || [];
        if (!args.app) {
          if (!list.length) return out({status: 'no-app', apps: []});
          if (list.length > 1) return out({status: 'pick-app', apps: list});
          args.app = list[0].id;
        } else if (list.length && !list.some((x) => x.id === args.app)) return out({status: 'pick-app', apps: list, why: 'that app is not in this account'});
        const u = fillV(st.apps.go); await go(u); const g = await gate(u); if (g) return g;
        continue;
      }
      if (st.ready) { if (await waitText(st.ready, st.ms || 15000)) continue; if (st.optional) continue; return byHand('the page does not show ' + st.ready[0]); }
      if (st.already) { if ((await read('has', fillV(st.already))).has) { await picture('already'); return out({status: 'already'}); } continue; }
      if (st.wait) { await sleep(st.wait); continue; }
      if (st.human) {
        if (st.onlyIfMissingKeys && !envOut.some((x) => x.status === 'missing')) continue;
        if (st.applyOnly && !P.apply) continue;
        // a step that is the person's only on some pages: when one of these texts shows and none of the unless texts
        if (st.when && (!(await waitText(st.when, 1000)) || (st.unless && (await waitText(st.unless, 1000))))) continue;
        await picture('yours');
        const back = await askHuman(fillV(st.human));
        if (!back) return out({status: 'waiting', why: 'your step', keepOpen: true});
        // after a step of theirs that moved the page (a consent screen, the first-time terms), start the page again
        if (st.again) { const u = fillV(rx.start); await go(u); const g = await gate(u); if (g) return g; if (st.ready2 && !(await waitText(st.ready2, 20000))) return byHand('the page does not show ' + st.ready2[0]); }
        continue;
      }
      if (st.keys) { const miss = await readKeys(false); if (miss.length && !st.optional && miss.length === P.keySpecs.length) return byHand('the keys are not on the page'); continue; }
      if (st.reveal) {
        const m = 'r' + (++n);
        const f = await read('find', {kind: 'button', text: st.reveal, mark: m});
        if (f.found && !f.live && !f.submit) { await page.click('[data-caidev="' + m + '"]', {label: '키 보기'}); await sleep(600); }
        continue;
      }
      const kind = st.fill ? 'field' : st.check ? 'check' : st.pick ? 'pick' : st.final && st.final.kind === 'switch' ? 'check' : 'button';
      const spec = st.fill || st.check || st.pick || st.open || st.final;
      const m = 'c' + (++n);
      const q = {kind, text: spec.text || spec.label, avoid: spec.avoid, near: st.near || spec.near, mark: m, empty: spec.empty};
      let f = await read('find', q);
      for (let i = 0; !f.found && i < 8; i++) { await sleep(500); f = await read('find', q); }
      if (!f.found) { if (st.optional) continue; return byHand('no ' + (spec.text || spec.label)[0] + ' on the page'); }
      const el = '[data-caidev="' + m + '"]';
      if (f.live) return byHand('that control is about live mode, which is yours');
      if (st.fill) {
        if (f.sensitive) return byHand('a field only you fill (' + f.label + ')');
        await page.fill(el, fillV(spec.value), {label: f.label.slice(0, 20) + ' 넣는 중'});
        continue;
      }
      if (st.check) { if (f.terms) return byHand('terms and consent are yours'); if (!f.checked) await page.click(el, {label: f.label.slice(0, 20) + ' 고르는 중'}); continue; }
      if (st.pick) {
        const v = fillV(spec.value);
        if (f.tag === 'select') { await page.selectOption(el, v); continue; }
        await page.click(el, {label: '목록 여는 중'}); await sleep(500);
        const o = await read('find', {kind: 'option', text: v.split('|').map((x) => '^' + x.replace(/[.*+?^${}()[\]\\]/g, '\\$&') + '$'), mark: m + 'o'});
        if (!o.found) { if (st.optional) continue; return byHand('no ' + v + ' in the list'); }
        await page.click('[data-caidev="' + m + 'o"]', {label: v.split('|')[0] + ' 고르는 중'});
        continue;
      }
      if (st.open) {
        if (f.submit) return byHand('that button would send a form');
        await page.click(el, {label: f.label.slice(0, 20) + ' 여는 중'}); await settle(); await sleep(500);
        continue;
      }
      if (st.final) {
        if (st.final.kind === 'switch' && f.checked) { await picture('already'); return out({status: 'already'}); }
        await picture();
        if (!P.apply) return out({status: P.dry ? 'dry' : 'ready', stoppedBefore: f.label});
        if (f.disabled) return byHand('the button is not active yet: something on the form is missing');
        mark(f.label);
        await page.click(el, {label: f.label.slice(0, 20) + ' 누르는 중'}); await settle(); await sleep(1500);
        continue;
      }
    }
    if (rx.verify && P.apply) {
      let ok = false;
      for (let i = 0; i < 12 && !ok; i++) { ok = (await read('has', fillV(rx.verify))).has; if (!ok) await sleep(700); }
      await picture('after');
      return out({status: ok ? 'done' : 'unverified'});
    }
    await picture(rx.kind === 'read' ? 'read' : 'after');
    return out({status: rx.kind === 'read' ? 'read' : P.apply ? 'done' : 'ready'});
  } catch (e) { await blurAll(); throw e; }
}

// the body that goes into wrap(): the interpreter and one call
function body() {
  return `const SIGN_IN_LINE = P.lines.signIn, BLOCKED_LINE = P.lines.blocked, KEYS_LINE = P.lines.keys, DIFFERS_LINE = P.lines.differs;
const recipeRun = ${recipeRun.toString()};
done(await recipeRun({task, page, P, say, read, askHuman, step, mark: (v) => { clicked = v; }}));`;
}

const PROVIDER_NAME = {toss: '토스페이먼츠', kakao: '카카오', naver: '네이버', google: 'Google', paypal: 'PayPal', polar: 'Polar', paddle: 'Paddle', stripe: 'Stripe', portone: '포트원', cloudflare: 'Cloudflare', resend: 'Resend'};
export const envFileFor = (dir, r) => path.join(path.resolve(dir), r.to === 'ops' ? path.join('.connect-ai-dev', 'ops.env') : '.env');

// the script for one run. apply: press the final button (only inside approve). dry: rehearsal (stop before it).
export function recipeScript(id, args, {dir = process.cwd(), apply = false, dry = false, pic = null, humanWaitMs, which} = {}) {
  const r = RECIPES[id];
  const a = checkArgs(id, args);
  const keySpecs = (r.keys || []).map((k) => ({env: k.env, re: k.re, label: k.label || [], avoid: k.avoid || []}));
  const params = {
    space: ego.spaceName(r.title, which), recipe: {...r, args: undefined, human: undefined, note: undefined}, args: a, apply: !!apply && !dry, dry: !!dry,
    pic, envFile: envFileFor(dir, r), envLib: pathToFileURL(path.join(KIT, 'lib', 'envfile.mjs')).href, keySpecs, fixedEnv: r.fixedEnv || {},
    blur: [...keySpecs.map((k) => k.re), ...BLUR_ALWAYS], humanWaitMs,
    lines: {signIn: SIGN_IN(PROVIDER_NAME[r.provider] || r.provider), blocked: BLOCKED, keys: KEYS_HIDDEN, differs: DIFFERS},
  };
  const plan = r.steps.filter((s) => s.step).map((s) => s.step);
  return ego.wrap(body(), params, readersSource(), {plan, browser: which});
}

// swappable for the tests (tests/fake-browser.mjs runs the same script on recorded and model pages)
export const browserRun = {run: (script, {log} = {}) => ego.run(script, {log, timeoutMs: 45 * 60000})};

const shotsDir = (dir) => { const d = path.join(path.resolve(dir), '.connect-ai-dev', 'shots'); fs.mkdirSync(d, {recursive: true}); return d; };
const picFor = (dir, id, what) => path.join(shotsDir(dir), `${id}-${what}-${new Date().toISOString().replace(/[-:]/g, '').slice(0, 15)}.png`);

export async function runRecipe(dir, id, args = {}, {apply = false, dry = false, log = () => {}, humanWaitMs} = {}) {
  const pic = picFor(dir, id, apply ? 'apply' : dry ? 'rehearse' : 'look');
  const script = recipeScript(id, args, {dir, apply, dry, pic, humanWaitMs});
  const r = await browserRun.run(script, {log});
  if (r.status === 'error') throw new Error(r.error + (r.clicked ? '' : ''));
  return r;
}

// read recipes run now (they change nothing in the console; the keys go to .env)
export async function readRecipe(dir, id, args = {}, o = {}) {
  if (RECIPES[id]?.kind !== 'read') throw new Error(`${id} changes the console, so it goes through a plan: connect ... (then approve)`);
  return runRecipe(dir, id, args, {...o, apply: false});
}

// change recipes: look first (fill, picture, stop before the button), then one plan; the button is pressed only by approve
export async function planRecipe(dir, id, args = {}, {look = true, log = () => {}, humanWaitMs} = {}) {
  const r = RECIPES[id];
  if (!r) throw new Error(`No console recipe ${id}`);
  if (r.kind !== 'change') throw new Error(`${id} only reads; run it directly`);
  const a = checkArgs(id, args);
  let seen = null;
  if (look) {
    seen = await runRecipe(dir, id, a, {apply: false, log, humanWaitMs});
    if (seen.status !== 'ready') return {status: seen.status, seen};
  }
  const lines = [
    `${r.en}. ${r.title}.`,
    ...Object.entries(a).map(([k, v]) => `types ${k}: ${v}`),
    seen?.stoppedBefore ? `stops at "${seen.stoppedBefore}" now; approve presses it, nothing before that changes the console` : 'approve fills the form, takes a picture and presses the final button',
    ...(r.keys || []).length ? [`then reads ${r.keys.map((k) => k.env).join(', ')} into ${r.to === 'ops' ? '.connect-ai-dev/ops.env' : '.env'} (values never shown)`] : [],
    ...(r.human || []).length ? [`yours: ${r.human.join(', ')}`] : [],
    `source: ${r.doc} (read ${CHECKED})`,
  ];
  const files = seen?.shot && fs.existsSync(seen.shot) ? {'form.png': fs.readFileSync(seen.shot)} : {};
  const plan = makePlan(dir, {kind: 'console', title: `${r.title}: ${PROVIDER_NAME[r.provider] || r.provider} console`, where: `${new URL(r.start.replace(/\{[^}]*\}/g, 'x')).host} in your browser (${ego.label()})`, lines, commands: [['dev-step', 'console', id, ...toFlags(a)]], files});
  return {status: 'planned', plan, seen};
}

// dev-step console <id> --flags: one approved run (or a rehearsal with --dry)
export async function runRecipeStep(id, a, {dir = process.cwd(), log = () => {}, dry = false} = {}) {
  const {dry: d, ...args} = a;
  return runRecipe(dir, id, args, {apply: !(dry || d), dry: !!(dry || d), log});
}

// what a result means, in one line (no values in any of them)
export function sayResult(r) {
  return {
    read: 'read; keys are in .env', done: 'done and checked on the page', ready: `ready: stopped before "${r.stoppedBefore}"`, dry: `rehearsal: stopped before "${r.stoppedBefore}"; nothing changed`,
    already: 'already there; nothing changed', unverified: 'the button was pressed, but the page does not show it yet. Look at the console before you run it again',
    'done-by-you': 'you did it by hand; the page shows it', 'handed-back': 'you handed it back', waiting: 'the page is with you (the gold banner); run the same command again when you are done',
    'waiting-sign-in': 'not signed in yet: sign in yourself in the browser, then run the same command again', 'waiting-check': 'the site check was not finished: do it in the browser, then run again',
    'no-app': 'no app in this account yet', 'pick-app': 'more than one app: pick one with --app <id>',
  }[r.status] || r.status;
}

export function printRecipe(r, log = console.log) {
  log(`  console  ${sayResult(r)}`);
  for (const e of r.env || []) log(`  .env     ${e.name.padEnd(24)} ${e.mask || ''}  ${e.status}${e.why ? ': ' + e.why : ''}`);
  for (const a of r.apps || []) log(`  app      ${a.id}  ${a.name || ''}`);
  if (r.why) log(`  why      ${r.why}`);
  for (const g of r.guide || []) log(`  by hand  ${g}`);
  if (r.shot) log(`  picture  ${r.shot}  (keys blurred)`);
}

// the list for `connect` with no provider
export function catalog() {
  return Object.values(RECIPES).map((r) => ({id: r.id, provider: r.provider, area: r.area, kind: r.kind, title: r.title, en: r.en, start: r.start, doc: r.doc, human: r.human || [], env: (r.keys || []).map((k) => k.env)}));
}
