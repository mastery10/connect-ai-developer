// Legal page frames for a service: 이용약관, 개인정보처리방침, 환불정책 and the business facts for the footer.
// Only the structure the law asks for, each section with the article it comes from (law.go.kr). Every fact about the
// business (name, numbers, address, contacts, retention, who processes data) is a visible blank that the person fills.
// Nothing here is legal advice, and nothing is filled in for them.
import fs from 'node:fs';
import path from 'node:path';
import {PAGES, findBlanks, readBusiness} from '../templates/service/lib/legal-pages.mjs';

export const MARKETS = ['korea', 'world', 'both'];
export const PADDLE_DOMAIN = 'https://www.paddle.com/help/start/account-verification/what-is-domain-verification';

const LAW = {
  eca: ['전자상거래법', 'Korean E-Commerce Act (전자상거래법)', '전자상거래등에서의소비자보호에관한법률'],
  ecaDecree: ['전자상거래법 시행령', 'Enforcement Decree of the E-Commerce Act', '전자상거래등에서의소비자보호에관한법률시행령'],
  pipa: ['개인정보 보호법', 'Korean Personal Information Protection Act (개인정보 보호법)', '개인정보보호법'],
  pipaDecree: ['개인정보 보호법 시행령', 'Enforcement Decree of the Personal Information Protection Act', '개인정보보호법시행령'],
};
const lawUrl = (k, art) => `https://www.law.go.kr/법령/${LAW[k][2]}/${art}`;
// [전자상거래법 제13조 제2항](https://www.law.go.kr/법령/.../제13조)
const cite = (k, art, para = '') => `[${LAW[k][0]} ${art}${para ? ' ' + para : ''}](${lawUrl(k, art)})`;
const citeEn = (k, art, para = '') => {
  const a = art.replace(/^제(\d+)조(?:의(\d+))?$/, (x, n, s) => `Article ${n}${s ? '-' + s : ''}`);
  const p = para.replace(/^제(\d+)항$/, 'paragraph $1');
  return `[${LAW[k][1]} ${a}${p ? ', ' + p : ''}](${lawUrl(k, art)})`;
};
const paddle = `[Paddle domain verification](${PADDLE_DOMAIN})`;

// the business facts: English keys, Korean labels, the article that asks for each, and an empty value
export const BUSINESS_FIELDS = [
  ['company_name', '상호', 'Legal business name', cite('eca', '제10조', '제1항')],
  ['representative', '대표자 성명', 'Representative', cite('eca', '제10조', '제1항')],
  ['business_number', '사업자등록번호', 'Business registration number', cite('eca', '제10조', '제1항')],
  ['mail_order_number', '통신판매업 신고번호', 'Mail-order business report number', cite('eca', '제13조', '제1항')],
  ['mail_order_office', '신고기관', 'Reported to', cite('eca', '제13조', '제1항')],
  ['address', '영업소 주소', 'Business address', cite('eca', '제10조', '제1항')],
  ['phone', '전화번호', 'Phone', cite('eca', '제10조', '제1항')],
  ['email', '전자우편주소', 'Email', cite('eca', '제10조', '제1항')],
  ['hosting', '호스팅서비스 제공자', 'Hosting provider', `${cite('eca', '제10조', '제1항')} 및 같은 법 시행령`],
  ['privacy_officer_name', '개인정보 보호책임자 성명', 'Privacy officer', cite('pipa', '제30조', '제1항')],
  ['privacy_officer_contact', '개인정보 보호책임자 연락처', 'Privacy officer contact', cite('pipa', '제30조', '제1항')],
];

const DRAFT_KO = '> 초안 틀이에요. 법률 자문이 아니에요. 사업자가 내용을 직접 확인하고 빈칸을 모두 채운 뒤 이 줄을 지워 주세요. 필요하면 변호사 같은 전문가에게 확인해 주세요.';
const DRAFT_EN = '> A draft frame, not legal advice. The business checks every line, fills every blank, then deletes this line. Ask a lawyer where you need one.';
const B = (label) => `[[채워 주세요: ${label}]]`;
const E = (label) => `[[Fill in: ${label}]]`;
const lines = (...a) => a.flat().filter((x) => x !== null && x !== false && x !== undefined).join('\n') + '\n';

function termsKo({sells, service}) {
  return lines(DRAFT_KO, '', '# 이용약관', '', `이 약관은 ${service}의 이용 조건을 정해요. 운영: {{company_name}}`, '',
    '## 사업자 정보', `근거: ${cite('eca', '제10조', '제1항')}, ${cite('eca', '제13조', '제1항')}`, '',
    '- 상호: {{company_name}}', '- 대표자 성명: {{representative}}', '- 영업소 주소: {{address}}', '- 전화번호: {{phone}}', '- 전자우편주소: {{email}}',
    '- 사업자등록번호: {{business_number}}', '- 통신판매업 신고번호: {{mail_order_number}} (신고기관: {{mail_order_office}})', '- 호스팅서비스 제공자: {{hosting}}', '',
    '## 약관의 게시와 변경', `근거: ${cite('eca', '제10조', '제1항')}`, '',
    '이 약관은 서비스 화면 아래 링크에서 언제든 볼 수 있어요.', '',
    `- 약관을 바꿀 때 알리는 방법과 시기: ${B('약관 변경 때 알리는 방법과 시기')}`, `- 시행일: ${B('시행일')}`, '',
    '## 거래 조건', `근거: ${cite('eca', '제13조', '제2항')}`, '',
    `- 파는 것의 이름, 종류, 내용: ${B('파는 것의 이름과 내용')}`, `- 가격과 그 밖에 내는 돈: ${B('가격과 추가 비용')}`, `- 공급 방법과 시기: ${B('공급 방법과 시기')}`,
    '- 청약철회, 교환, 반품, 환불: [환불정책](/refund-policy)에서 정해요.', '',
    sells === 'subscription' && ['## 정기결제', `근거: ${cite('eca', '제13조')}, ${cite('ecaDecree', '제20조의2')}`, '',
      '정기결제 대금이 오르거나 무료에서 유료로 바뀔 때는 30일 전까지 알려야 해요. 자세한 기준은 [환불정책](/refund-policy)에 있어요.', ''],
    '## 개인정보', `근거: ${cite('pipa', '제30조', '제1항')}`, '', '개인정보 처리에 관한 내용은 [개인정보처리방침](/privacy)에 있어요.', '',
    '## 문의', `근거: ${cite('eca', '제10조', '제1항')}`, '', '- 전화번호: {{phone}}', '- 전자우편주소: {{email}}');
}

function refundKo({sells, service}) {
  const digital = sells === 'digital' || sells === 'subscription';
  return lines(DRAFT_KO, '', '# 환불정책', '', `${service}의 청약철회와 환불 기준이에요.`, '',
    '## 청약철회 기간과 방법', `근거: ${cite('eca', '제17조')}`, '',
    '- 계약 내용에 관한 서면을 받은 날부터 7일 안에 청약철회를 할 수 있어요. 그 서면을 받은 때보다 공급이 늦으면, 공급받거나 공급이 시작된 날부터 7일이에요. 더 긴 기간을 정할 수도 있어요.',
    `- 이 서비스의 청약철회 기간: ${B('청약철회 기간 (7일 또는 더 길게)')}`, `- 신청 방법: ${B('신청 방법 (예: 내 계정의 환불 요청, 이메일)')}`, '',
    digital && ['## 디지털콘텐츠', `근거: ${cite('eca', '제17조')}`, '',
      '- 디지털콘텐츠는 제공이 시작된 뒤에는 청약철회가 제한될 수 있어요. 여러 부분으로 나뉜 콘텐츠라면 아직 제공되지 않은 부분은 예외예요.',
      '- 이 제한을 적용하려면 그 사실을 소비자가 쉽게 알 수 있게 표시하고, 시험 사용 수단(맛보기, 미리 보기 같은 것)을 제공해야 해요.',
      `- 제공이 시작되는 때: ${B('제공이 시작되는 때')}`, `- 시험 사용 방법: ${B('맛보기나 미리 보기 방법')}`, ''],
    sells === 'physical' && ['## 교환과 반품', `근거: ${cite('eca', '제13조', '제2항')}`, '',
      `- 반품 받을 주소: ${B('반품 주소')}`, `- 반품 배송비: ${B('반품 배송비와 내는 사람')}`, `- 교환 조건: ${B('교환 조건')}`, ''],
    sells === 'service' && ['## 예약과 취소', `근거: ${cite('eca', '제13조', '제2항')}`, '', `- 취소 시점별 환불 기준: ${B('예약 취소 시점별 환불 기준')}`, ''],
    sells === 'subscription' && ['## 정기결제', `근거: ${cite('eca', '제13조')}, ${cite('ecaDecree', '제20조의2')}`, '',
      '- 정기결제 대금이 오르거나 무료에서 유료로 바뀔 때는 30일 전까지 알려야 해요.',
      `- 알리는 방법: ${B('알림 방법')}`, `- 해지 방법과 남은 기간의 환불 기준: ${B('해지 방법과 남은 기간 환불 기준')}`, ''],
    '## 환불 기한과 방법', `근거: ${cite('eca', '제18조')}`, '',
    '- 청약철회가 되면 법에서 정한 날(재화등을 돌려받은 날 등)부터 3영업일 안에 이미 받은 대금을 돌려줘야 해요.',
    `- 환불 방법: ${B('환불 방법 (결제 취소, 계좌 환불 등)')}`, `- 결제 수단에 반영되기까지 안내할 기간: ${B('안내할 기간')}`, '',
    '## 문의', `근거: ${cite('eca', '제13조', '제1항')}`, '', '- 전자우편주소: {{email}}', '- 전화번호: {{phone}}');
}

function privacyKo({service}) {
  const p = cite('pipa', '제30조', '제1항');
  return lines(DRAFT_KO,
    '<!-- 개인정보보호위원회의 개인정보 처리방침 작성지침도 함께 확인해 주세요: https://www.pipc.go.kr',
    '국외로 개인정보를 옮기면(해외 결제사, 해외 호스팅 같은 곳) 그 내용도 적어야 할 수 있어요. 작성지침에서 확인해 주세요. -->', '',
    '# 개인정보처리방침', `근거: ${cite('pipa', '제30조', '제1항')}`, '', `{{company_name}}은(는) ${service}에서 처리하는 개인정보를 아래와 같이 다뤄요.`, '', `시행일: ${B('시행일')}`, '',
    '## 처리 목적', `근거: ${p}`, '', `- ${B('개인정보를 처리하는 목적')}`, '',
    '## 처리하는 개인정보 항목', `근거: ${cite('pipaDecree', '제31조')}`, '',
    '<!-- 이 서비스 코드가 저장하는 것: 이메일, 비밀번호 해시, 로그인 세션, 주문과 환불 기록, 올린 파일, 연결한 소셜 로그인의 회원 번호. 실제로 쓰는 것만 적어 주세요. -->',
    `- ${B('처리하는 항목')}`, '',
    '## 처리 및 보유 기간', `근거: ${p}`, '', `- ${B('항목별 보유 기간과 그 근거')}`, '',
    '## 파기 절차와 방법', `근거: ${p}`, '', `- ${B('파기 절차와 방법')}`, '',
    '## 제3자 제공', `근거: ${p}`, '', `- ${B('제3자에게 주는 경우 받는 곳, 목적, 항목, 보유 기간 (없으면 없다고)')}`, '',
    '## 처리 위탁', `근거: ${p}`, '',
    '<!-- 결제사, 호스팅, 메일 발송, 저장소처럼 이 서비스에 붙인 곳이 여기에 해당하는지 확인해 주세요. 실제로 맡긴 곳만 적어 주세요. -->',
    `- ${B('맡긴 곳과 맡긴 일 (없으면 없다고)')}`, '',
    '## 정보주체의 권리와 행사 방법', `근거: ${p}`, '', `- ${B('열람, 정정, 삭제, 처리정지를 요구하는 방법')}`, '',
    '## 자동 수집 장치 (쿠키)', `근거: ${p}`, '',
    '<!-- 이 서비스 코드는 로그인 유지(sid), 가입과 로그인 양식 확인(pre), 소셜 로그인 확인(oa_state)에 쿠키를 써요. -->',
    `- ${B('쿠키를 쓰는 목적과 거부하는 방법')}`, '',
    '## 안전성 확보 조치', `근거: ${cite('pipaDecree', '제31조')}`, '', `- ${B('안전성 확보 조치')}`, '',
    '## 개인정보 보호책임자', `근거: ${p}`, '', '- 성명: {{privacy_officer_name}}', '- 연락처: {{privacy_officer_contact}}');
}

const OWNER_EN = ['<!-- Paddle reviews your domain before you can sell: the Terms, the Refund Policy and the Privacy Policy must be reachable from the',
  `site menu, and the terms must name your legal business name. ${PADDLE_DOMAIN}`,
  'Polar does not list such pages as a seller requirement. The Korean law links apply when you are a Korean business;',
  'your buyers\' own countries can have rules too. -->'];

function termsEn({sells, service}) {
  return lines(DRAFT_EN, ...OWNER_EN, '', '# Terms of Service', '', `These terms cover the use of ${service}, operated by {{company_name}}.`, '',
    '## Who we are', `Basis: ${paddle}, ${citeEn('eca', '제10조', '제1항')}`, '',
    '- Legal business name: {{company_name}}', '- Representative: {{representative}}', '- Address: {{address}}', '- Email: {{email}}', '- Phone: {{phone}}',
    '- Business registration number: {{business_number}}', '- Mail-order business report number: {{mail_order_number}} ({{mail_order_office}})', '',
    '## What you buy', `Basis: ${citeEn('eca', '제13조', '제2항')}`, '',
    `- What it is: ${E('what you sell')}`, `- Price and other charges: ${E('price and any extra charges')}`, `- How and when you get it: ${E('delivery')}`,
    '- Cancellations and refunds: see the [Refund Policy](/refund-policy?lang=en).', '',
    sells === 'subscription' && ['## Subscriptions', `Basis: ${citeEn('eca', '제13조')}, ${citeEn('ecaDecree', '제20조의2')}`, '',
      'For buyers in Korea, a price increase, or a free period turning paid, is announced at least 30 days ahead. See the [Refund Policy](/refund-policy?lang=en).', ''],
    '## Privacy', `Basis: ${paddle}, ${citeEn('pipa', '제30조', '제1항')}`, '', 'See the [Privacy Policy](/privacy?lang=en).', '',
    '## Changes to these terms', `Basis: ${citeEn('eca', '제10조', '제1항')}`, '',
    `- How and when we tell you: ${E('how and when you announce changes')}`, `- Effective date: ${E('effective date')}`, '',
    '## Contact', `Basis: ${citeEn('eca', '제10조', '제1항')}`, '', '- Email: {{email}}');
}

function refundEn({sells, service}) {
  const digital = sells === 'digital' || sells === 'subscription';
  return lines(DRAFT_EN, ...OWNER_EN, '', '# Refund Policy', '', `How cancellations and refunds work for ${service}.`, '',
    '## How to ask', `Basis: ${paddle}, ${citeEn('eca', '제17조')}`, '',
    '- For buyers in Korea: a purchase can be withdrawn within 7 days of receiving the contract details (or of delivery, if that is later). A longer period can be offered.',
    `- Your refund window: ${E('refund window')}`, `- How to ask: ${E('how to ask (for example the refund request in your account, or email)')}`, '- Email: {{email}}', '',
    digital && ['## Digital content', `Basis: ${citeEn('eca', '제17조')}`, '',
      '- For buyers in Korea: once digital content has started, withdrawal can be limited, only if this is shown clearly and a trial or preview is offered.',
      `- When access starts: ${E('when access starts')}`, `- Trial or preview: ${E('trial or preview')}`, ''],
    sells === 'physical' && ['## Returns', `Basis: ${citeEn('eca', '제13조', '제2항')}`, '', `- Return address: ${E('return address')}`, `- Return shipping: ${E('return shipping cost and who pays')}`, ''],
    sells === 'service' && ['## Bookings', `Basis: ${citeEn('eca', '제13조', '제2항')}`, '', `- Cancellation and refund by timing: ${E('refund by cancellation time')}`, ''],
    sells === 'subscription' && ['## Subscriptions', `Basis: ${citeEn('eca', '제13조')}, ${citeEn('ecaDecree', '제20조의2')}`, '',
      '- For buyers in Korea: a price increase, or a free period turning paid, is announced at least 30 days ahead.',
      `- How to cancel, and the rest of the period: ${E('how to cancel and refunds for the rest of the period')}`, ''],
    '## When the money comes back', `Basis: ${citeEn('eca', '제18조')}`, '',
    '- For buyers in Korea: within 3 business days from the day the law sets (such as the day the goods come back).',
    `- How: ${E('how the money is returned and how long the card or bank takes')}`);
}

function privacyEn({service}) {
  const p = citeEn('pipa', '제30조', '제1항');
  return lines(DRAFT_EN, ...OWNER_EN, '', '# Privacy Policy', `Basis: ${paddle}, ${p}`, '', `How {{company_name}} handles personal information in ${service}.`, '', `Effective date: ${E('effective date')}`, '',
    '## Why we process it', `Basis: ${paddle}, ${p}`, '', `- ${E('purposes')}`, '',
    '## What we process', `Basis: ${citeEn('pipaDecree', '제31조')}`, '',
    '<!-- What this service code stores: email, password hash, sign-in sessions, order and refund records, uploaded files, the member id of a connected social login. List only what you really use. -->',
    `- ${E('the items you process')}`, '',
    '## How long we keep it', `Basis: ${p}`, '', `- ${E('retention period per item and why')}`, '',
    '## How we delete it', `Basis: ${p}`, '', `- ${E('how and when it is deleted')}`, '',
    '## Who else gets it', `Basis: ${p}`, '', `- ${E('third parties and processors you really use (or none)')}`, '',
    '## Your rights', `Basis: ${p}`, '', `- ${E('how to see, correct, delete or stop processing')}`, '',
    '## Cookies', `Basis: ${p}`, '', `- ${E('what cookies are for and how to refuse them')}`, '',
    '## How we protect it', `Basis: ${citeEn('pipaDecree', '제31조')}`, '', `- ${E('security measures')}`, '',
    '## Privacy officer', `Basis: ${p}`, '', '- Name: {{privacy_officer_name}}', '- Contact: {{privacy_officer_contact}}');
}

// writes legal/ in a service folder. A file that is already there is kept as it is (it may hold the person's own work).
export function writeLegal(dir, {market = 'korea', sells = 'digital', service} = {}) {
  dir = path.resolve(dir);
  if (!MARKETS.includes(market)) throw new Error(`market: ${MARKETS.join(', ')}`);
  if (!['digital', 'subscription', 'physical', 'service'].includes(sells)) throw new Error('sells: digital, subscription, physical, service');
  // the service's own name is the person's pick already (APP_NAME), not a business fact
  const name = String(service || '').replace(/[[\]{}<>]/g, '').trim() || '이 서비스';
  const nameEn = String(service || '').replace(/[[\]{}<>]/g, '').trim() || 'this service';
  const d = path.join(dir, 'legal');
  fs.mkdirSync(d, {recursive: true});
  const business = {
    _read_me: 'Business facts for the footer and the legal pages. Fill every value yourself; nothing here is filled in for you. 사업자 정보는 직접 채워 주세요. 법률 자문이 아니에요.',
    market,
    fields: Object.fromEntries(BUSINESS_FIELDS.map(([k, ko, en, law]) => [k, {ko, en, law, value: ''}])),
  };
  const files = {'business.json': JSON.stringify(business, null, 2) + '\n', 'terms.ko.md': termsKo({sells, service: name}), 'refund.ko.md': refundKo({sells, service: name}), 'privacy.ko.md': privacyKo({service: name})};
  if (market !== 'korea') Object.assign(files, {'terms.en.md': termsEn({sells, service: nameEn}), 'refund.en.md': refundEn({sells, service: nameEn}), 'privacy.en.md': privacyEn({service: nameEn})});
  const written = [], kept = [];
  for (const [n, text] of Object.entries(files)) {
    const f = path.join(d, n);
    if (fs.existsSync(f)) { kept.push(`legal/${n}`); continue; }
    fs.writeFileSync(f, text);
    written.push(`legal/${n}`);
  }
  return {dir: d, market, sells, written, kept};
}

// what is in legal/ and what is still blank: every [[...]] in the pages with the article of its section, and each empty business fact
export function legalReport(dir) {
  dir = path.resolve(dir);
  const d = path.join(dir, 'legal');
  const out = {files: [], blanks: [], business: {filled: [], blank: []}};
  if (!fs.existsSync(d)) return out;
  const names = ['business.json', ...Object.values(PAGES).flatMap((p) => [`${p.file}.ko.md`, `${p.file}.en.md`])];
  for (const n of names) {
    const f = path.join(d, n);
    if (!fs.existsSync(f)) continue;
    out.files.push(`legal/${n}`);
    if (!n.endsWith('.md')) continue;
    // a section runs from one heading to the next; its law is the link text on its 근거: / Basis: line
    const text = fs.readFileSync(f, 'utf8').replace(/<!--[\s\S]*?-->/g, '');
    for (const sec of text.split(/^(?=#{1,3}\s)/m)) {
      const basis = /^(?:근거|Basis):\s*(.+)$/m.exec(sec);
      const law = basis ? [...basis[1].matchAll(/\[([^\]]+)\]\(/g)].map((m) => m[1]).join(', ') : '';
      for (const b of findBlanks(sec)) out.blanks.push({file: `legal/${n}`, field: b.field, law});
    }
  }
  const biz = readBusiness(dir);
  for (const [k, f] of Object.entries(biz?.fields || {})) {
    if (String(f.value ?? '').trim()) out.business.filled.push(k);
    else { out.business.blank.push(k); out.blanks.push({file: 'legal/business.json', field: f.ko || k, law: String(f.law || '').replace(/\]\([^)]*\)/g, '').replace(/\[/g, '')}); }
  }
  return out;
}
