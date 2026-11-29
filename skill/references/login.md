# Social login: Kakao, Naver, Google

`DEV login add kakao,naver,google` (any of them) adds the `.env` lines and prints the callback address to register in each console: `<PUBLIC_URL or http://127.0.0.1:3000>/auth/<id>/callback`. A provider's button shows on the sign-in page once both of its keys are in `.env`. `LOGINS=` keeps only the ones named.

## Keys, console by console

| Provider | Console steps (`DEV connect ...`) | `.env` |
|---|---|---|
| Kakao | `kakao app` (only the name is filled; company name, policy consent and Save are theirs), `kakao keys`, `kakao redirect`, `kakao on` | `KAKAO_CLIENT_ID` (the REST API key), `KAKAO_CLIENT_SECRET` |
| Naver | `naver app` (first time: developer terms and phone check are theirs; they pick what to share), `naver keys`, `naver callback` | `NAVER_CLIENT_ID`, `NAVER_CLIENT_SECRET` |
| Google | `google client` (first time: the OAuth consent screen, app name and support e-mail, is theirs), `google redirect` | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` |

Read recipes put the keys into `.env` directly. Change recipes (redirect, callback, turning login on, a new client) stop before Save and become a plan. See connect.md.

## What the code does

- `lib/oauth.mjs` in the service: state and PKCE (Google) on every sign-in, the state checked on return, the token exchange on the server, then the provider's profile read once.
- An account is found by the provider's own user id (`identities` table, migration `0003_identities.sql`), never by e-mail. An e-mail is kept only when the provider says it is verified (Naver never says so). A verified e-mail that already has an account is never joined on its own: the owner signs in the old way first and connects the provider on 내 계정 (`/dashboard`).
- Only the profile fields asked for are kept (Google: `openid email profile`).

## Before going public

Each provider reviews apps before strangers can sign in: Kakao (비즈 앱 for e-mail), Naver (검수 요청 before 서비스 공개), Google (publishing status and verification for external users). These are the person's steps; the kit prints the link.
