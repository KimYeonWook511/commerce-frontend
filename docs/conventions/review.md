# 리뷰 컨벤션

PR 리뷰는 PR을 올리기 전(pre-PR)과 올린 뒤(post-PR) 두 단계로 나눈다. 단계마다 맡는 일이 다르다.

| | pre-PR 리뷰 | post-PR 리뷰 |
| --- | --- | --- |
| 언제 | PR을 올리기 직전에 한 번 | PR을 열 때와 새 커밋을 push할 때마다 |
| 누가 | 로컬 Claude Code의 `pre-pr-review` skill(`/code-review` 포함) | Codex, 그리고 로컬 Claude Code의 `risk-score` skill |
| 목적 | 내 PR의 신뢰도를 높이는 1차 정제. 명백한 실수, 빠뜨린 검사, 컨벤션 위반을 잡는다 | 팀이 보는 정제된 1차 리뷰. 사람이 더 무거운 분석에 집중하게 하고, 사람이 얼마나 자세히 볼지 risk score로 알린다 |

---

## pre-PR 리뷰

PR을 올리기 직전에 develop 대비 전체 diff를 한 번 리뷰한다. spec-harness 플러그인으로 만든 PR도 포함해 develop 대상 PR이 모두 대상이다. spec-harness 작업은 Root Sync(루트 문서·ADR을 고치는 단계)가 루트 문서·ADR을 커밋한 뒤, PR을 열기 전에 한다. main 대상인 release·hotfix PR은 하지 않는다. release PR은 develop에서 이미 리뷰한 변경이고, hotfix는 장애 대응을 늦추지 않으려는 것이다. 커밋마다 하지 않는다. PR을 올린 뒤 지적을 고쳐 다시 push한 커밋은 post-PR 리뷰가 본다.

이 저장소의 `pre-pr-review` skill이 아래 순서를 실행한다.

1. PR 템플릿의 "테스트" 항목대로 빌드와 lint를 돌린다.
2. 바뀐 문서가 있으면 이 저장소의 `doc-review` skill로 검사한다.
3. `/code-review`로 diff를 리뷰한다. 기본 강도는 `medium`이고, [spec-constitution.md](spec-constitution.md)의 위험영역(결제·인증·서버 상태값 해석·비밀 값)을 바꾸면 `high`로 한다. 아래 점수 기준 보안·위험영역 축의 첫 네 줄에 걸리면 바꾼 것으로 본다. ultra는 쓰지 않는다. 대조 기준은 Codex와 같은 `AGENTS.md`의 Review guidelines다.
4. 지적마다 처리를 정한다(아래 "지적 처리").
5. 리뷰한 커밋을 기록한다(아래 "기록과 확인").

### 지적 처리

지적마다 셋 중 하나로 정한다.

| 결정 | 할 일 |
| --- | --- |
| 고침 | 지적별로 따로 커밋하고 빌드·lint를 다시 돌린다 |
| 안 고침 | 이유를 PR 본문 "참고"에 적는다. 기록된 설계대로라서 안 고치면 그 기록(구현 spec·내부 spec·ADR·issue)을 링크한다 |
| issue | 이 PR 범위 밖이면 issue를 만들고 번호를 PR 본문 "참고"에 적는다 |

고친 뒤 `/code-review`를 다시 돌리지 않는다. 고치다가 설계가 바뀌었으면(예: 토큰 재발급 순서나 결제 요청 흐름을 바꿨으면) 리뷰부터 다시 하고 "리뷰한 커밋"을 새 커밋으로 바꾼다.

### 기록과 확인

리뷰가 끝나면 리뷰한 커밋을 worktree의 git 폴더(`git rev-parse --git-path pre-pr-review`)에 남긴다. 저장소에는 올라가지 않는다.

- Claude Code가 develop 대상으로 `gh pr create`를 실행하면 hook(`.claude/hooks/require-pre-pr-review.py`)이 이 기록을 본다. 기록이 없거나 기록된 커밋이 이 브랜치에만 있는 커밋이 아니면 막는다. 리뷰 뒤 지적을 고친 커밋이 더 붙은 것은 막지 않는다.
- 이 hook은 Claude Code로 만드는 PR만 막는다. GitHub 화면이나 터미널에서 직접 만든 PR은 막지 못한다. 여럿이 개발하게 되면 리뷰를 CI로 옮긴다. PR을 draft로 열면 AI 리뷰가 돌고, 지적을 고친 뒤 ready로 바꾸게 하고, 그 리뷰를 필수 체크로 둔다.
- 기록은 스스로 남기는 것이라 리뷰를 꼼꼼히 했는지까지는 증명하지 못한다. 막는 것은 리뷰를 잊고 건너뛰는 것이다.

---

## post-PR 리뷰

### Codex 리뷰

- Codex는 PR을 열 때 자동으로 리뷰한다. 그 뒤 push한 커밋은 PR에 `@codex review` 댓글을 달아야 리뷰한다. 지적을 고쳐 push한 뒤 이 저장소의 `pr-review-resolve` skill이 단다.
- 리뷰 기준은 `AGENTS.md`다. Codex는 지적마다 P0~P3 등급을 붙이고, 등급 기준도 `AGENTS.md`에 있다.
- 리뷰가 끝났는지는 Codex 요약 댓글("Codex Review Summary")의 상태와 커밋으로 확인한다.
- 지적은 이 저장소의 `pr-review-resolve` skill로 처리한다.

### risk score

PR의 변경이 얼마나 위험한지 0~100점으로 매겨 PR 댓글로 보여 준다. 사람이 PR을 얼마나 자세히 볼지 정하는 데 쓴다.

- 이 저장소의 `risk-score` skill이 평가한다. Claude Code가 새 subagent에게 맡겨, PR을 만든 대화의 맥락 없이 diff와 저장소 파일만 보고 매긴다. 작성자의 설명에 점수가 끌리지 않게 하려는 것이다.
- PR을 만든 직후와 열린 PR에 새 커밋을 push한 직후에 평가한다. 이 두 때에 Claude Code hook(`.claude/hooks/remind-risk-score.py`)이 평가하라고 알린다.
- PR의 head 커밋을 평가한다. 평가하는 사이 새 커밋이 push됐으면 댓글을 쓰지 않고 다시 평가한다.
- PR 댓글 하나에 합계와 단계, 축별 점수 표, 단계별 할 일, 평가 요약을 적는다. 다시 평가하면 그 댓글을 고친다.
- 단계와 같은 이름의 라벨(`risk:low`·`risk:medium`·`risk:high`·`risk:critical`) 하나를 PR에 붙이고, 다시 평가해 단계가 바뀌면 바꿔 붙인다. 댓글은 Codex 요약 댓글 아래에 달리므로, 사람은 PR 맨 위와 목록에 보이는 라벨로 단계를 먼저 본다. PR 목록에서 `label:risk:high`처럼 거를 수 있다.

#### 점수 기준 (100점)

표의 한 줄이 점수를 매기는 단위다. 축마다 걸린 줄의 점수를 더하고, 합이 축의 최대 점수를 넘으면 최대 점수로 둔다. 경로가 아니라 실제로 바뀐 동작으로 판단한다. 예를 들어 `src/store/authStore.ts`에서 import만 정리했으면 인증 변경이 아니고, `src/components/`의 공용 컴포넌트를 고쳐 결제 버튼이 두 번 눌리게 되면 결제 변경이다.

**1. 🔐 보안·위험영역 (최대 30점)**. 보안은 한 번 뚫리면 되돌릴 수 없어 가장 무겁다. [spec-constitution.md](spec-constitution.md)의 위험영역을 함께 보고, 결제가 두 번 나가거나 잘못된 금액이 나가는 사고도 보안 사고만큼 무겁게 본다.

| 바뀐 것 | 점수 |
| --- | --- |
| 인증·인가 (`src/store/authStore.ts`, `src/api/auth.ts`·`src/api/session.ts`·`src/api/client.ts`의 토큰·재발급 처리, `src/router/guards/`) | +15 |
| 결제·환불·금액 (결제 SDK 연동, 결제·환불 요청, 금액을 화면에 보이거나 서버에 보내는 코드) | +15 |
| 서버 상태값 해석 (주문·결제·환불 상태와 오류 코드를 화면 동작에 대응시키는 코드) | +10 |
| 비밀 값·공개 환경 변수 (`.env*`, `VITE_` 변수 추가·변경. `VITE_` 값은 번들에 그대로 들어간다) | +10 |
| CI 권한 (`.github/workflows/`의 `permissions`·`secrets.*`, 저장소 쓰기 권한으로 PR을 다루는 `pull_request_target`) | +10 |
| 사용자 입력을 그대로 그리거나 이동에 쓰는 곳 (`dangerouslySetInnerHTML`, URL 파라미터로 정하는 이동 경로) | +5 |
| 의존성 추가·버전 변경 (`package.json`의 `dependencies`·`devDependencies`) | +5 |

**2. 📏 변경 규모 (최대 20점)**. 5파일 100줄이면 낮게, 30파일 2,000줄이면 만점에 가깝게 둔다. 큰 PR은 사람이 봐야 한다. 파일 수와 줄 수는 `.claude/skills/risk-score/scope.py`가 아래처럼 세고, 댓글에 종류별로 보여 준다.

| 경로 | 세는 것 |
| --- | --- |
| `docs/spec-harness/` (구현 spec·내부 spec·`_archive`·`execution-history.json`) | 세지 않는다. 명세 단계에서 이미 검토한 작업 기록이다 |
| `package-lock.json` | 세지 않는다. 사람이 읽는 변경이 아니다 |
| 그 밖 (운영 코드, 설정, 문서, skill 등) | 바뀐 파일과 추가·삭제 줄을 모두 센다 |

| 바뀐 파일 수 | 점수 | 바뀐 줄 수 (추가 + 삭제) | 점수 |
| --- | --- | --- | --- |
| 5개 이하 | 0 | 100줄 이하 | 0 |
| 6~10개 | 3 | 101~300줄 | 3 |
| 11~20개 | 6 | 301~800줄 | 6 |
| 21~30개 | 8 | 801~2,000줄 | 8 |
| 30개 초과 | 10 | 2,000줄 초과 | 10 |

운영 코드가 여러 화면 영역(`src/pages/` 아래 폴더: `products`, `orders`, `admin` …)에 걸치면 영역 하나가 늘 때마다 +2.

**3. 💥 호환성 깨짐 (Breaking change, 최대 20점)**. 코드가 맞게 동작해도, 서버 API·이미 공유된 URL·사용자 브라우저에 남은 데이터와 맞지 않으면 망가지는 변경을 높게 둔다.

| 바뀐 것 | 점수 |
| --- | --- |
| API 계약을 쓰는 방식 (`src/api/`의 요청·응답 처리와 타입) | +8 |
| 라우트 경로 변경·삭제 (`src/router/`). 북마크, 공유된 링크, 결제 후 돌아오는 주소가 깨진다 | +6 |
| 환경 변수 추가·제거 (`VITE_*`, `.env.development`·`.env.production`) | +4 |
| 브라우저에 저장하는 데이터의 키·형식 변경 (`localStorage`). 이미 저장된 값을 못 읽어 로그인이 풀릴 수 있다 | +4 |

**4. ✅ 검증 부족 (최대 15점)**. 검증 없는 변경은 믿기 어렵다. 지금은 테스트 도구가 없어서, 테스트가 없다는 이유로는 위험영역과 플랫폼 독립 레이어(`src/api/`·`src/hooks/`·`src/store/`)의 동작을 바꿨을 때만 매긴다. 표의 첫 두 줄은 둘 중 하나만 매긴다.

| 상황 | 점수 |
| --- | --- |
| 위 범위에서 바뀐 동작을 검증하는 테스트가 없음 | +10 |
| 일부 동작만 테스트가 있음 (예: 성공 경로만 있고 실패·경계 경로가 없음) | +5 |
| 타입·lint 검사 약화 (`any` 추가, `@ts-ignore`·`@ts-expect-error`·`eslint-disable` 추가, `tsconfig*`·`eslint.config.js` 규칙 완화) | +5 |
| 기존 테스트 삭제나 검증 약화 (assert 삭제, `skip`) | +5 |

**5. 🚀 빌드·배포 설정 (최대 15점)**. 로컬에서는 잘 돌아도 운영 빌드나 서빙에서만 깨질 수 있어 따로 둔다.

| 바뀐 것 | 점수 |
| --- | --- |
| Vite 빌드 설정 (`vite.config.ts`의 `base`·출력 경로·플러그인·프록시) | +8 |
| 운영 서빙 설정 (Nginx 설정, `Dockerfile`, 배포 워크플로) | +8 |
| CI 워크플로의 빌드·검사 단계 (`.github/workflows/`) | +5 |
| 운영 환경 변수 값 (`.env.production`) | +5 |

#### 단계

| 점수 | 단계 | 할 일 |
| --- | --- | --- |
| 0~15 | 🟢 `risk:low` | Codex 리뷰만 본다 |
| 16~35 | 🟡 `risk:medium` | 사람이 diff를 한 번 훑는다 |
| 36~60 | 🟠 `risk:high` | 사람이 요약에 적힌 위험한 부분을 자세히 보고, Claude Code의 `/security-review`로 보안 리뷰를 한 번 더 한다 |
| 61~100 | 🔴 `risk:critical` | 사람이 근거가 된 설계 기록(ADR·구현 spec·내부 spec)을 PR 본문에 링크하고, 그 기록과 맞춰 보며 전부 본다 |

축 이름·최대 점수·단계 구간·라벨 이름을 바꾸면 `.claude/skills/risk-score/post_comment.py`를, 변경 규모를 세는 기준을 바꾸면 `scope.py`를 함께 고친다.
