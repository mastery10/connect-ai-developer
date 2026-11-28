<p align="center"><img src="docs/banner.jpg" width="100%" alt="DEV, CONNECT AI LAB"></p>

<p align="center">
  <b>CONNECT AI LAB</b> · 모두를 위한 AI 교육<br>
  <a href="https://www.youtube.com/@CONNECT-AI-LAB">YouTube</a> · <a href="https://www.aicitybuilders.com/vibecoding">강의: 비주얼 바이브코딩</a> · <a href="README.md">English</a>
</p>

# connect-ai-developer

**개발 AI 자동화 에이전트예요. 한 문장 주면 가입, 로그인, 가격 페이지, DB, 결제까지 붙은 서비스를 만들어요. 결제사, 저장공간, 배포할 곳은 공식 페이지에서 읽은 내용을 읽은 날짜랑 같이 카드로 보여 드려요. 고르는 건 여러분들이에요. 고르면 연결하고, 깃허브에 비공개나 공개로 올리고, 배포하고, 매주 점검까지 해요. 결제는 테스트 모드로만 돌고, 올리거나 배포하는 건 여러분들이 "좋아" 하실 때만 해요.**

```bash
npx github:wonseokjung/connect-ai-developer install-skill
```

Claude Code, Codex, Antigravity, Cursor 채팅창에 이 한 줄 붙여 넣고 설치해 달라고 하세요. 그다음에 새 채팅에서 이렇게 말해 보시면 돼요. "토스 테스트 결제 붙은 작은 서비스 하나 만들어 줘." Node.js 20 이상만 있으면 돼요. 기본 서비스는 따로 설치할 게 없어요. 클라우드 DB나 파일 저장소를 고르면 그거에 필요한 것만 버전 맞춰서 넣어 드려요. 결제사 테스트 키, GitHub, 배포 계정은 쓸 때 여러분들 걸로 연결하시면 돼요.

<p align="center"><img src="docs/shots/service.jpg" width="100%" alt="만들어진 서비스의 가격 페이지와 내 계정 화면"></p>
<p align="center"><sub>데모로 만든 서비스예요. 왼쪽이 가격 페이지, 오른쪽이 주문 내역. 금액이 안 맞는 결제는 결제 완료로 안 넘어가요.</sub></p>

## 이런 걸 해요

| | |
|---|---|
| **고르는 건 여러분들, 연결은 에이전트가** | `setup` 이 네 가지만 물어봐요. 뭘 파는지, 누구한테 파는지, 예산, 어디서 돌릴지요. 그다음에 결제, 기록(DB), 파일 카드를 보여 드려요. 카드마다 공식 페이지에서 읽은 사실이랑 그 링크, 읽은 날짜가 붙어 있어요. 결제는 여러 개 같이 골라도 돼요 |
| **결제** | 토스페이먼츠, Polar, Paddle, PayPal, Stripe, Lemon Squeezy(신규 가입 막힘, 2027-03-31 종료). 전부 테스트 모드예요. 키 없이도 연습해 볼 수 있게 가짜 결제(mock)도 같이 넣어 뒀거든요 |
| **저장공간** | 기록(DB) 22곳, 파일 8곳이에요. 같은 표준끼리 묶어 놨거든요. 그래서 같은 표준 안에서 옮길 땐 `.env` 한 줄만 바꾸면 돼요. Postgres 쪽은 이 컴퓨터 안의 PGlite, 내 서버, Supabase, Neon, Cloud SQL, RDS. MySQL, SQLite, Turso 도 있고요. 문서형, 키값형은 Firestore, MongoDB / Atlas, Redis / Upstash, Cosmos DB, Azure Table, Cloudflare KV. 파일은 내 컴퓨터, Cloudflare R2, Backblaze B2, S3, Supabase Storage, Firebase Storage, Google Cloud Storage, Azure Blob 이에요. [unstorage](https://github.com/unjs/unstorage), [db0](https://github.com/unjs/db0), [FlyDrive](https://github.com/flydrive-js/core), [PGlite](https://github.com/electric-sql/pglite) 같은 오픈소스로 만들었어요. Firestore 랑 Firebase Storage 는 아직 에뮬레이터에서만 돌아요 |
| **처음부터 막아 둬요** | Firestore 랑 Storage 규칙은 기본이 다 막힘이에요. Postgres 표에는 RLS(표마다 접근 제한)를 켜고, 파일 버킷은 비공개예요. `.env` 템플릿에는 키 이름만 있어요. 가격은 서버가 정하고, 결제사가 보내는 알림(웹훅)은 서명을 확인해요. 금액이 다르면 결제 완료로 안 바꾸고, 실결제 키 넣으면 서버가 아예 안 켜져요 |
| **깃허브** | `github create --private`(공개는 `--public`). README, `.gitignore`, 자동 테스트(CI, Node 20/22/24), 패키지 업데이트 알림(Dependabot), 주간 점검, 원하면 코드 보안 검사(CodeQL)까지 넣어요. `.env` 는 빼고 커밋한 다음에, 저장소 만들기랑 올리기(푸시)를 계획 하나로 보여 드려요. 브랜치 보호도 따로 계획으로 보여 드리고요 |
| **gh 없이 깃허브** | 깃허브 CLI(gh) 없어도 돼요. 여러분들이 이미 로그인해 둔 브라우저([ELDO](https://eldobrowser.com), 없으면 [Ego Lite](https://lite.ego.app))로 해요. `github create --private --via cab` 하면 github.com/new 에 이름, 설명, 비공개까지 채워 놓고 채운 화면을 먼저 보여 드려요. Create 버튼은 좋다고 하셔야 눌러요. 그다음에 `git push` 하는데, 로그인은 브라우저에서 직접 하시는 거라(Git Credential Manager) 키트는 토큰을 아예 못 봐요. `github web` 하면 저장소 정보, 공개 여부, 브랜치 규칙, 워크플로마다 마지막 실행이 통과인지 실패인지 링크까지, 이슈, PR, Dependabot, Pages 를 읽어 와요. `care` 도 이걸 써요. main 보호, Pages 켜고 끄기, 소개 글은 계획으로 보여 드려요. 시크릿은 이름만 채워 드리고 값은 직접 붙여 넣으세요. 공개로 바꾸는 건 깃허브가 직접 확인을 받아요 |
| **배포** | 13곳이에요. Cloud Run, Vercel, Netlify, Cloudflare Pages, Firebase Hosting, Azure Static Web Apps, Azure App Service, AWS Amplify, Fly.io, Railway, Render, 내 서버의 Coolify, Dokku. `deploy` 하면 이 프로젝트에 맞는 3곳을 보여 드려요. 무료 한도, 서울 리전 있는지, 비밀 키는 어떻게 넣는지, 되돌리는 법까지요. Dockerfile 이랑 GitHub Actions 배포 파일도 써 줘요. 이 배포 파일을 올려 두면 그다음부터는 main 에 올릴 때마다 테스트 통과한 것만 배포돼요. 처음엔 미리보기(프리뷰)부터 하고, 되돌릴 때도 계획을 먼저 보여 드려요 |
| **매주 점검** | `care` 하면 최신 코드 받고(pull), 설치하고, 테스트 돌리고, `npm audit`, 점검, 실패한 Actions, 열린 이슈, 배포된 사이트 `/health` 까지 봐요. 보고서는 키랑 폴더 이름 가리고 남겨요. 고칠 게 있으면 `care fix` 로 새 브랜치에서 고치고 테스트 돌린 다음에, 올리기랑 초안 PR 을 계획으로 보여 드려요. 병합은 여러분들이 하시는 거예요 |

## 올리기 전에 꼭 물어봐요

푸시, 저장소 만들기, PR, 릴리스, 병합, 배포는 바로 안 해요. 먼저 계획을 보여 드려요. 어디로 가는지, 어떤 커밋인지, 무슨 명령이 돌아가는지요. 여러분들이 좋다고 하시면 그때 돌아가요.

계획 보여 드린 다음에 파일이 하나라도 바뀌거나 30분이 지나면 그 계획은 무효예요. 다시 보여 드리고 다시 물어봐요.

## 절대 안 하는 것

- 실결제. 테스트 키만 써요. 실결제로 넘어가는 건 여러분들이 직접 하시는 거예요.
- 여러분들 대신 결제사, 클라우드, 배포 사이트에 로그인하거나 가입하거나 키 입력하는 것. 키는 여러분들이 `.env` 에 직접 붙여 넣어요. 채팅에도 코드에도 안 남겨요. 브라우저에서도 깃허브 로그인, 2단계 인증 코드, 시크릿 값은 여러분들이 직접 해요.
- 기록을 덮어쓰는 강제 푸시, 보호 규칙 건너뛰는 병합, 저장소 삭제.
- 커밋이랑 PR에 AI 이름 붙이기. 여러분들 이름으로, 여러분들 말로 남아요.

## 주기적으로 돌리기 (내 에이전트, 내 컴퓨터)

`care` 는 혼자 돌려도 괜찮아요. 이 컴퓨터에서 받고, 설치하고, 테스트만 돌리고 보고서를 `.connect-ai-dev/care/` 에 남겨요. 푸시, 병합, 배포는 안 하거든요. 내 에이전트한테 매주 돌려 달라고 하시면 돼요. 예를 들면 Claude Code 예약 작업이나 cron(정해진 시간에 돌리는 예약) 한 줄로 `npx connect-ai-developer care --dir ~/my-service` 돌리고 보고서 가져오라고요. 이 에이전트가 알아서 예약을 걸지는 않아요. 깃허브에는 매주 도는 점검이 이미 들어가 있어요. `weekly-check` 가 매주 월요일에 점검 보고서를 이슈로 남겨요.

## 먼저 한번 해 보세요

```bash
npx github:wonseokjung/connect-ai-developer demo
```

이 컴퓨터 안에서만 돌아요. 계정도 키도 필요 없어요. 서비스 하나 만들고 테스트를 돌려요. 가입, 가짜 결제, 위조된 알림, 금액 틀린 알림, 같은 알림 두 번, 실결제 키까지요. 그다음에 일부러 실수 심어 둔 프로젝트를 점검해요. 마지막엔 배포 계획을 만들고 파일을 하나 바꿔요. 바뀐 걸 알아채고 그 계획을 막는 것까지 보여 줘요.

<!-- team:start -->
## CONNECT AI LAB의 AI 에이전트 팀 (14) · ELDO 브라우저

AI 에이전트를 오픈소스로 하나씩 만들고 있어요. 필요한 에이전트부터 데려가 쓰거나, [ELDO 브라우저](https://eldobrowser.com)와 [`wonseokjung/eldo`](https://github.com/wonseokjung/eldo)로 14종 전체를 한 번에 설치할 수 있어요 (`npx github:wonseokjung/eldo`).

<table>
<tr><td width="34%" valign="top"><b>ELDO 브라우저 · 통합 허브</b><br><a href="https://eldobrowser.com"><code>eldobrowser.com</code></a> · <a href="https://github.com/wonseokjung/eldo"><code>eldo</code></a></td><td valign="top">AI 에이전트가 일하는 무료 브라우저(macOS 공증 · Windows). 로그인은 한 번, 실행은 AI 에이전트가 맡고 결제와 인증은 대표님께 넘겨요.</td></tr>
<tr><td width="34%" valign="top"><b>AI 자율 회사 본사</b><br><a href="https://github.com/wonseokjung/connect-ai-autonomous-company"><code>connect-ai-autonomous-company</code></a></td><td valign="top">삶과 AI 에이전트, 오토메이션, ELDO 브라우저를 하나로 연결하는 로컬 AI 자율 회사 OS예요.</td></tr>
<tr><td width="34%" valign="top"><b>개발 AI 에이전트</b> · <b>지금 보는 에이전트</b><br><a href="https://github.com/wonseokjung/connect-ai-developer"><code>connect-ai-developer</code></a></td><td valign="top">한 문장 주면 가입, DB, 테스트 결제까지 붙은 서비스를 만들고 GitHub와 배포까지 연결해요.</td></tr>
<tr><td width="34%" valign="top"><b>세무회계 AI 에이전트</b><br><a href="https://github.com/wonseokjung/connect-ai-accountant"><code>connect-ai-accountant</code></a></td><td valign="top">홈택스, 카드, 통장, 메일 영수증을 모아 월 비용표와 세무사님께 드릴 폴더를 만들어요.</td></tr>
<tr><td width="34%" valign="top"><b>마케팅 AI 에이전트</b><br><a href="https://github.com/wonseokjung/connect-ai-marketer"><code>connect-ai-marketer</code></a></td><td valign="top">내 브라우저에서 24시간 댓글, 리스닝, 유튜브 업로드 마무리를 맡는 마케팅 AI 에이전트예요.</td></tr>
<tr><td width="34%" valign="top"><b>글쓰기 AI 에이전트</b><br><a href="https://github.com/wonseokjung/connect-ai-writer"><code>connect-ai-writer</code></a></td><td valign="top">영상이나 주제 하나로 리서치하고 플랫폼마다 내 말투로 글과 그림 초안을 써 줘요.</td></tr>
<tr><td width="34%" valign="top"><b>사업 분석 AI 에이전트</b><br><a href="https://github.com/wonseokjung/reversebusiness"><code>reversebusiness</code></a></td><td valign="top">사업 웹사이트 주소 하나 주면 수익 구조를 6칸으로 해부하고 내 버전을 기획해요.</td></tr>
<tr><td width="34%" valign="top"><b>이미지 AI 에이전트</b><br><a href="https://github.com/wonseokjung/connect-ai-image"><code>connect-ai-image</code></a></td><td valign="top">로컬 ComfyUI + FLUX 무료 우선, 브라우저 Gemini/ChatGPT로 플랫폼별 이미지 시리즈를 그려요.</td></tr>
<tr><td width="34%" valign="top"><b>발표 자료 AI 에이전트</b><br><a href="https://github.com/wonseokjung/connect-ai-slides-web"><code>connect-ai-slides-web</code></a></td><td valign="top">몇 줄 메모나 기존 PPT를 3D 모션 웹 슬라이드와 실제 파워포인트(.pptx) 파일로 만들어요.</td></tr>
<tr><td width="34%" valign="top"><b>Web 3D AI 에이전트</b><br><a href="https://github.com/wonseokjung/connect-ai-three"><code>connect-ai-three</code></a></td><td valign="top">말 한마디로 Three.js 인터랙티브 3D 웹페이지와 프레임 정확한 영상까지 같이 만들어요.</td></tr>
<tr><td width="34%" valign="top"><b>모션그래픽 AI 에이전트</b><br><a href="https://github.com/wonseokjung/connect-ai-motion"><code>connect-ai-motion</code></a></td><td valign="top">글 몇 줄 주면 촬영 없이 83종 씬으로 16:9와 9:16 모션그래픽 영상을 만들어 줘요.</td></tr>
<tr><td width="34%" valign="top"><b>영상 편집 AI 에이전트</b><br><a href="https://github.com/wonseokjung/connect-ai-video-motion"><code>connect-ai-video-motion</code></a></td><td valign="top">내 영상을 주면 얼굴과 손을 피해서 빈자리에 80종 모션그래픽을 알아서 넣어 줘요.</td></tr>
<tr><td width="34%" valign="top"><b>XR AI 에이전트</b><br><a href="https://github.com/wonseokjung/connect-ai-xr"><code>connect-ai-xr</code></a></td><td valign="top">한 문장 주면 메타 퀘스트에서 패스스루 AR과 VR로 열리는 WebXR 앱을 만들어 줘요.</td></tr>
<tr><td width="34%" valign="top"><b>상품 사진 AI 에이전트</b><br><a href="https://github.com/wonseokjung/connect-ai-product-photo"><code>connect-ai-product-photo</code></a></td><td valign="top">폰 상품 사진 폴더를 넣으면 원본 라벨은 선명하게 살린 플랫폼별 상품컷이 나와요.</td></tr>
<tr><td width="34%" valign="top"><b>번역 AI 에이전트</b><br><a href="https://github.com/wonseokjung/connect-ai-localizer"><code>connect-ai-localizer</code></a></td><td valign="top">한국어 글과 영상 자막을 내 말투 그대로 영어, 일본어, 스페인어 네이티브 글로 다시 써요.</td></tr>
</table>
<!-- team:end -->
---

명령은 `npx github:wonseokjung/connect-ai-developer help` 에 다 있어요. 에이전트가 따라 하는 순서는 [skill/SKILL.md](skill/SKILL.md) 에 있고요.

라이선스는 MIT + Commons Clause예요. 코드는 다 공개돼 있는데, 판매는 안 되는 라이선스거든요. 내 사업에 마음껏 쓰고 고치고 나눠도 돼요. 이 친구로 만든 서비스는 온전히 여러분들 거라서 그 서비스는 팔아도 돼요. 안 되는 건 하나예요. 이 도구 자체를 돈 받고 팔거나, 값어치가 전부 또는 거의 이 도구에서 나오는 유료 서비스를 만들어 파는 거요. 어떤 오픈소스 위에 만들었는지(unstorage, db0, FlyDrive, PGlite, GitHub CLI, Dependabot, 배포 회사마다 공식 CLI 와 Action, Coolify, Dokku 등), 라이선스랑 어떻게 쓰는지는 [NOTICE.md](NOTICE.md) 와 `npx connect-ai-developer stack` 에 있어요.

이런 도구를 내 AI 에이전트로 직접 만드는 법은 [비주얼 바이브코딩](https://www.aicitybuilders.com/vibecoding)에서 알려 드려요.

<table><tr>
<td width="140" valign="top"><img src="docs/brand/jay.jpg" width="128" alt="AI 멘토 제이"></td>
<td valign="top"><b>만든 사람: AI 멘토 제이</b> · CONNECT AI LAB<br>
앞으로도 AI 에이전트를 하나씩 오픈소스로 풀 거예요. 만드는 법은 유튜브랑 강의에서 다 보여 드려요.<br>
<a href="https://www.youtube.com/@CONNECT-AI-LAB">유튜브</a> · <a href="https://www.aicitybuilders.com/vibecoding">비주얼 바이브코딩</a> · <a href="https://github.com/wonseokjung">다른 오픈소스</a></td>
</tr></table>
