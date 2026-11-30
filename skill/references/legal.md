# Terms, privacy, refunds: `DEV legal`

`DEV legal --market korea|world|both` (`--sells digital|subscription|physical|service`) writes `legal/` in the service:

- `business.json`: every business fact the pages and the footer need (상호, 대표자, 사업자등록번호, 통신판매업 신고번호, address, contact, privacy officer ...), each with the law that asks for it. Every value starts empty.
- `terms.ko.md`, `privacy.ko.md`, `refund.ko.md` (and `.en.md` for world or both): frames with the article of law cited for each section. Blanks look like `[[...]]`.
- A file that already exists is kept as it is.

The service shows them at `/terms`, `/privacy`, `/refund-policy`, and the business facts in the footer of every page.

`DEV legal check` lists every blank, file by file, with the section and the article. `DEV check` adds a LOOK when the site has an https `PUBLIC_URL` and business facts are still blank.

## Rules

- **Never invent a business fact.** Not a name, number, address or phone. Ask the person, and they type it into `legal/business.json` themselves.
- These are frames, not legal advice. Say so in one line, and suggest a lawyer or the provider's own guide for anything unusual.
- Paddle and some other providers check the site before approving an account (domain verification: pricing, terms, refund policy visible). The pages exist for that; filling them is the person's work.

## Refunds in the service

- A buyer asks on 내 계정 (`/dashboard`, 환불 요청, a reason is optional). The order shows the request.
- An admin (an e-mail in `ADMIN_EMAILS`) refunds on `/admin`: full or partial, never more than what was paid minus what was already refunded. The refund goes through the provider's refund API in test mode; the same refund always carries the same key (the idempotency key where the provider takes one), so a retry after a lost answer does not refund twice. Where the kit has no refund call (Lemon Squeezy, a partial Paddle refund) it is marked `manual`: the admin refunds in the provider's dashboard and the order records it. A refund the provider is still processing stays `pending`; the kit does not listen for refund webhooks yet, so check the provider's dashboard.
- The refund policy page says the rules; the code does not decide who gets a refund.
