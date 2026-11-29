# Domains: search, prices, buy (the person pays), DNS, mail

## Search and prices

- `DEV domain search <name>` (`--tlds com,io,kr`): free or taken from the registry itself (RDAP, the official list from IANA), with prices from Porkbun's public pricing API. Free in the registry can still be refused at checkout (reserved or premium names).
- `DEV domain prices <name.tld>` (`--registrars porkbun,namecheap,gabia`): opens each registrar's public search page in the person's browser and reads the price as shown, with the date. A site that blocks the automated browser (a bot check) is recorded as blocked, never worked around; show its link instead.
- `DEV domain registrars`: the facts per registrar with sources (Cloudflare sells at cost and keeps its own nameservers; Porkbun has a DNS API; Namecheap's API needs conditions; Gabia sells .kr and .co.kr with VAT and has no public DNS API).

## Buy

`DEV domain buy <name.tld> --at porkbun|cloudflare|namecheap|gabia` opens the registrar's page in the person's browser, puts the name in the search box, takes a picture, and STOPS with the gold banner: "결제는 직접 해 주세요". The kit never presses add to cart, never signs in, never enters a card. The person reviews the name and the price and pays.

## DNS

`DEV domain dns <name.tld> --preset github-pages|vercel|cloudrun|firebase|custom` makes ONE plan: the records, where they go, and a check.

- Cloudflare (`CLOUDFLARE_API_TOKEN`, made with `DEV connect cloudflare token --domain <d>`) or Porkbun (`PORKBUN_API_KEY`, `PORKBUN_SECRET_API_KEY`): records through the API after the yes.
- Any other registrar (Gabia and most Korean ones): `dns-manual`. The plan shows the exact records; on approve the browser opens the registrar's DNS page and hands it over with the records listed. The person adds them.
- Then `dns-verify` (the last step of the plan, or `DEV domain verify <name.tld> --preset ...` any time) asks two public resolvers (Google and Cloudflare DNS over HTTPS). New records can take minutes to hours: `not-yet` is normal, run it again later.
- Presets carry their source: GitHub Pages addresses from GitHub's docs; Vercel, Cloud Run and Firebase show per-project values, so the kit asks for them (`--value`, `--host`) instead of guessing.

The Cloudflare DNS token goes into `.connect-ai-dev/ops.env` (not the service `.env`, so a deploy never carries it); Porkbun keys can go there too, by hand. The Resend key goes into `.env`, for the code that will send the mail (the starter does not send mail yet). `.connect-ai-dev/` stays out of git, and `check` stops if it is not.

## Mail from the domain

`DEV domain email <name.tld>` makes a plan: add the domain in Resend (`RESEND_API_KEY` from `DEV connect resend key`, a sending-only key), then its DNS records (same providers as above), then verify.
