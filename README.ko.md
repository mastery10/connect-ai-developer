<p align="center"><img src="docs/banner.jpg" width="100%" alt="DEV, CONNECT AI LAB"></p>

<p align="center">
  <b>CONNECT AI LAB</b> · 모두를 위한 AI 교육<br>
  <a href="https://www.youtube.com/@CONNECT-AI-LAB">YouTube</a> · <a href="https://www.aicitybuilders.com/vibecoding">강의: 비주얼 바이브코딩</a> · <a href="README.md">English</a>
</p>

# connect-ai-developer

**AI 개발 직원이에요. 한 문장 주면 가입, 로그인, 가격 페이지, DB, 결제까지 붙은 서비스를 만들어요. 결제는 테스트 모드로만 돌고, 깃허브에 올리거나 배포하는 건 여러분들이 "좋아" 하실 때만 해요.**

```bash
npx github:wonseokjung/connect-ai-developer install-skill
```

Claude Code, Codex, Antigravity, Cursor 채팅창에 이 한 줄 붙여 넣고 설치해 달라고 하세요. 그다음에 새 채팅에서 이렇게 말해 보시면 돼요. "토스 테스트 결제 붙은 작은 서비스 하나 만들어 줘." 키트는 Node.js 20 이상만 있으면 돌아가요. npm 패키지도 필요 없어요. 결제사 테스트 키, GitHub, 배포 계정은 쓸 때 여러분들 걸로 연결하시면 돼요.

<p align="center"><img src="docs/shots/service.jpg" width="100%" alt="만들어진 서비스의 가격 페이지와 내 계정 화면"></p>
<p align="center"><sub>데모로 만든 서비스예요. 왼쪽이 가격 페이지, 오른쪽이 주문 내역. 금액이 안 맞는 결제는 결제 완료로 안 넘어가요.</sub></p>

## 이런 걸 해요

| | |
|---|---|
| **서비스 뼈대** | 첫 화면, 가격, 가입, 로그인, 내 계정까지 들어 있는 서비스를 바로 만들어요. 설치할 것 없이 `npm start` 하면 열려요 |
| **결제** | 토스페이먼츠, Polar, PayPal, Stripe, Lemon Squeezy. 전부 테스트 모드예요. 키 없이도 돌려 볼 수 있게 mock 결제도 같이 들어 있거든요 |
| **결제 안전장치** | 가격은 서버가 정해요. 웹훅 서명 확인하고, 같은 이벤트는 한 번만 처리하고, 금액이 다르면 결제 완료로 안 바꿔요. 실결제 키를 넣으면 서버가 아예 안 켜져요. 테스트 키가 아직 없으면 이 컴퓨터에서는 mock 결제로 열리고, 어떤 키를 넣으면 되는지 한 줄로 알려 줘요 |
| **DB** | 파일 하나, SQLite, Firestore(에뮬레이터), Supabase. 기본은 다 막아 두고 시작해요. SQLite 는 Node 22.13 이상이 필요해요. 그 전 버전이면 파일에 저장하고 그렇다고 알려 줘요 |
| **점검** | 올리기 전에 한 번 점검해요. 실결제 키, Git에 들어간 .env, 열려 있는 DB 규칙, 페이지에 박힌 비밀 키, push 하면 바로 배포되는 설정 |
| **깃허브** | 비공개 저장소 만들기, 푸시, 초안 PR, 이슈, 릴리스, 병합 |
| **배포** | Cloud Run, Vercel, Azure Static Web Apps, Firestore 규칙. 프리뷰부터요 |
| **결제사 비교** | 수수료를 각 회사 공식 요금 페이지 링크랑 같이 보여 줘요. 원화 카드는 토스, 해외 디지털 상품은 Polar부터 보시면 돼요 |

## 올리기 전에 꼭 물어봐요

푸시, 저장소 만들기, PR, 릴리스, 병합, 배포는 바로 안 해요. 먼저 계획을 보여 드려요. 어디로 가는지, 어떤 커밋인지, 무슨 명령이 돌아가는지요. 여러분들이 좋다고 하시면 그때 돌아가요.

계획 보여 드린 다음에 파일이 하나라도 바뀌거나 30분이 지나면 그 계획은 무효예요. 다시 보여 드리고 다시 물어봐요.

## 절대 안 하는 것

- 실결제. 테스트 키만 써요. 실결제로 넘어가는 건 여러분들이 직접 하시는 거예요.
- 로그인, 회원가입, 키 입력. 키는 여러분들이 `.env` 에 직접 붙여 넣어요. 채팅에도 코드에도 안 남겨요.
- 강제 푸시, 보호 규칙 건너뛰는 병합, 저장소 삭제.
- 커밋이랑 PR에 AI 이름 붙이기. 여러분들 이름으로, 여러분들 말로 남아요.

## 먼저 한번 해 보세요

```bash
npx github:wonseokjung/connect-ai-developer demo
```

이 컴퓨터 안에서만 돌아요. 계정도 키도 필요 없어요. 서비스 하나 만들고, 그 서비스 테스트(가입, 가짜 결제, 위조된 웹훅, 금액 틀린 웹훅, 같은 웹훅 두 번, 실결제 키)를 돌리고, 일부러 실수 심어 둔 프로젝트를 점검하고, 마지막으로 배포 계획을 만든 다음에 파일을 바꿔서 그 계획이 안 돌아가는 것까지 보여 줘요.

<!-- team:start -->
## CONNECT AI LAB의 AI 직원들

AI 직원을 하나씩 오픈소스로 만들고 있어요. 필요한 직원부터 데려가 쓰세요.

<table>
<tr><td width="34%" valign="top"><b>사업 해부 직원</b><br><a href="https://github.com/wonseokjung/reversebusiness"><code>reversebusiness</code></a></td><td valign="top">사업 웹사이트 주소 하나 주면 그 사업이 어떻게 돈 버는지 읽어 줘요.</td></tr>
<tr><td width="34%" valign="top"><b>영상 편집 직원</b><br><a href="https://github.com/wonseokjung/connect-ai-video-motion"><code>connect-ai-video-motion</code></a></td><td valign="top">내 영상을 주면 몸을 피해서 빈자리에 모션그래픽을 넣어 줘요.</td></tr>
<tr><td width="34%" valign="top"><b>모션그래픽 직원</b><br><a href="https://github.com/wonseokjung/connect-ai-motion"><code>connect-ai-motion</code></a></td><td valign="top">글 몇 줄 주면 모션그래픽 영상을 만들어 줘요. 찍은 영상은 없어도 돼요.</td></tr>
<tr><td width="34%" valign="top"><b>마케팅팀</b><br><a href="https://github.com/wonseokjung/connect-ai-marketer"><code>connect-ai-marketer</code></a></td><td valign="top">내 브라우저에서 24시간 댓글, 리스닝, 업로드를 맡아요.</td></tr>
<tr><td width="34%" valign="top"><b>글쓰기 직원</b><br><a href="https://github.com/wonseokjung/connect-ai-writer"><code>connect-ai-writer</code></a></td><td valign="top">영상 하나 주면 플랫폼마다 내 말투로 글을 쓰고 사진까지 같이 만들어 줘요.</td></tr>
<tr><td width="34%" valign="top"><b>XR 직원</b><br><a href="https://github.com/wonseokjung/connect-ai-xr"><code>connect-ai-xr</code></a></td><td valign="top">한 문장 주면 메타 퀘스트에서 열리는 XR 앱을 만들어 줘요. 컴퓨터랑 폰에서도 열려요.</td></tr>
<tr><td width="34%" valign="top"><b>총무·세무 직원</b><br><a href="https://github.com/wonseokjung/connect-ai-accountant"><code>connect-ai-accountant</code></a></td><td valign="top">영수증, 홈택스, 카드, 통장 넣으면 월 비용표랑 세무사님께 드릴 폴더가 나와요.</td></tr>
<tr><td width="34%" valign="top"><b>개발 직원</b> · <b>지금 보는 직원</b><br><a href="https://github.com/wonseokjung/connect-ai-developer"><code>connect-ai-developer</code></a></td><td valign="top">한 문장 주면 가입, DB, 테스트 결제까지 붙은 서비스를 만들어요. 올리고 배포하는 건 여러분들이 좋다고 할 때만요.</td></tr>
</table>
<!-- team:end -->
---

명령은 `npx github:wonseokjung/connect-ai-developer help` 에 다 있어요. 에이전트가 따라 하는 순서는 [skill/SKILL.md](skill/SKILL.md) 에 있고요.

라이선스는 MIT + Commons Clause예요. 코드는 다 공개돼 있는데, 판매는 안 되는 라이선스거든요. 내 사업에 마음껏 쓰고 고치고 나눠도 돼요. 이 친구로 만든 서비스는 온전히 여러분들 거라서 그 서비스는 팔아도 돼요. 안 되는 건 하나예요. 이 도구 자체를 돈 받고 팔거나, 값어치가 전부 또는 거의 이 도구에서 나오는 유료 서비스를 만들어 파는 거요. 같이 쓰는 오픈소스(GitHub CLI, Next.js, Better Auth, Firebase CLI, Supabase CLI, Vercel CLI, Stripe CLI)랑 어떻게 쓰는지는 [NOTICE.md](NOTICE.md) 에 있어요.

이런 도구를 내 AI 에이전트로 직접 만드는 법은 [비주얼 바이브코딩](https://www.aicitybuilders.com/vibecoding)에서 알려 드려요.

<table><tr>
<td width="140" valign="top"><img src="docs/brand/jay.jpg" width="128" alt="AI 멘토 제이"></td>
<td valign="top"><b>만든 사람: AI 멘토 제이</b> · CONNECT AI LAB<br>
앞으로도 AI 직원을 하나씩 오픈소스로 풀 거예요. 만드는 법은 유튜브랑 강의에서 다 보여 드려요.<br>
<a href="https://www.youtube.com/@CONNECT-AI-LAB">유튜브</a> · <a href="https://www.aicitybuilders.com/vibecoding">비주얼 바이브코딩</a> · <a href="https://github.com/wonseokjung">다른 오픈소스</a></td>
</tr></table>
