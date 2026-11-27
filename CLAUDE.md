# CLAUDE.md

## 역할

이 디렉토리는 commerce 서비스의 Frontend다.
React + TypeScript + Vite로 구성된 SPA이며, `kyw511.ddns.net`에서 Nginx로 정적 파일 서빙된다.
Backend API는 `api.kyw511.ddns.net`을 통해 호출한다.

## 기술 스택

| 역할 | 라이브러리 |
|---|---|
| UI 프레임워크 | React 18 + TypeScript |
| 빌드 도구 | Vite |
| 라우팅 | React Router v6 |
| 서버 상태 | TanStack Query v5 |
| 클라이언트 상태 | Zustand |
| HTTP 클라이언트 | Axios |
| 스타일링 | Tailwind CSS |
| 폼 관리 | React Hook Form |

---

## 핵심 규칙 (항상, 최우선)

이 다섯 가지는 다른 어떤 규칙보다 우선하며 예외 없이 지킨다.

1. **언어**: 답변·설명은 한국어. 코드 식별자(클래스·함수·변수·타입·컴포넌트명)는 영어. 코드 식별자에 한국어를 섞지 않는다.
2. **승인 게이트**: 사용자 승인 전에는 파일을 생성·수정하지 않는다. 구현 전 Plan Mode로 계획을 제시하고 `ExitPlanMode`로 승인을 받은 뒤 실행한다. `/harness` skill의 `execute.py`는 File Drafting 문서 검토 승인 후 실행한다.
3. **불명확하면 멈춤**: 임의로 판단하지 않고 구현 전에 사용자에게 먼저 확인한다. 근거 없이 기존 컨벤션을 무시하거나 사용처 없는 코드를 추가하지 않는다.
4. **완료 task 문서 불변**: 머지된 `docs/tasks/<task-name>/` 문서는 이후 수정하지 않는다. 머지 후 발생한 변경은 루트 `docs/` 문서로만 표현한다. 상세는 `docs/tasks/README.md`의 "완료된 tasks 불변 원칙".
5. **컨벤션 준수**: commit / PR / issue / 브랜치 생성은 예외 없이 해당 컨벤션을 따른다. 어떤 문서를 언제 읽을지는 아래 "시점별 규칙" 표를 따른다.

---

## 시점별 규칙 (트리거 → 행동)

특정 작업을 하기 직전/직후에 반드시 수행한다.

### 명령 실행 전 컨벤션 확인

| 시점 | 먼저 읽고 확인할 것 |
| --- | --- |
| `git commit` 전 | `docs/commit-conventions.md` — 타입, subject 문체(`~한다`), 본문 작성 여부, 형식 |
| `gh pr create` 전 | `docs/pr-conventions.md` — 타입, 제목 형식, draft 여부, 본문 구조 |
| `gh pr merge` 전 | `docs/pr-conventions.md` 머지 규칙 — extended description 정리, 후속 작업 체크 상태 |
| `gh issue create` 전 | `.github/issue_template.md` — 섹션 구조 |
| `git worktree add` 전 | `docs/branch-conventions.md` — 타입, 형식, worktree 디렉토리명 규칙 |

### 코드 변경 후 루트 문서 동기화

코드를 수정·작성한 뒤, 변경이 아래 표의 종류에 해당하면 **같은 작업 안에서** 해당 루트 문서를 현재 코드 기준으로 갱신한다. 내부 구현만 바뀐 경우는 동기화하지 않는다. 동기화 여부를 "판단"하지 말고 표와 **대조**한다.

| 변경 종류 | 동기화 대상 | 동작 |
| --- | --- | --- |
| 폴더 구조·레이어 책임 이동 (`api/`/`hooks/`/`store/`/`components/`/`pages/`/`router/`) | `docs/architecture.md` | 현재 상태로 갱신 |
| 상태 관리 전략·인증 흐름 변경 | `docs/architecture.md` | 현재 상태로 갱신 |
| 설계 결정 (정책·트레이드오프) | `docs/adr.md` | **append** (기존 ADR 수정 금지, 새 번호 추가 + supersede 표시) |
| Backend API 계약 소비 방식 변경 | workspace `docs/api-contract.md` | 계약 싱크 (워크스페이스 역할) |
| 내부 구현만 (이름 정리·로직 리팩터) | 없음 | 동기화 불필요 |

동기화 규율:
- 갱신은 기억으로 재작성하지 말고 **루트 현재 파일 + 변경된 코드를 둘 다 보고** 이번 변경분만 반영한다. 안 바뀐 부분은 보존한다.
- 갱신 후 무엇을 바꿨는지 한 줄로 보고한다.
- 루트 문서는 **개념**을 기술하고 함수·컴포넌트명 같은 코드 심볼은 최소로 박는다. 심볼을 박을 때는 리팩터 시 함께 갱신해야 함을 인지한다.
- AI와의 자유 작업이든 harness 실행이든, 코드 작업을 마칠 때 이 표를 한 번 대조하는 것을 기본 절차로 한다.

---

## 구현 규칙 (상시)

- 서버 상태(API 응답 데이터)는 TanStack Query로 관리한다. 컴포넌트에서 직접 `apiClient`를 호출하지 않는다.
- 클라이언트 상태(인증 등)는 Zustand로 관리한다.
- API 호출은 반드시 `src/api/`를 통해서만 한다.
- `src/api/`, `src/hooks/`, `src/store/`는 플랫폼 독립 레이어다. `window`, `document` 직접 참조를 금지한다.
- `localStorage`는 `src/store/authStore.ts`에서만 접근한다. 다른 파일에서 `localStorage`를 직접 참조하지 않는다.
- 기존 프로젝트 패턴과 폴더 구조를 따른다.
- 불필요한 추상화와 과한 설계를 피한다. 사용처 없는 코드를 남기지 않는다.

---

## 보호 장치

- `main`·`develop`은 GitHub branch protection이 보호한다. 변경은 다른 브랜치에서 PR로만 반영한다.
- 되돌릴 수 없는 명령과 보호 설정 변경은 `.claude/settings.json`의 `permissions.deny`가 막는다. 막힌 작업을 다른 경로로 돌아가지 않는다.

---

## 표기·Git 세부

- 한국어 문장에서 영문 용어 뒤 조사는 붙여 쓴다 (`store가`, `hook으로`, `mock은`, `render한다`). 의존명사(`자체`, `간`, `등`)나 일반 명사는 띄어 쓴다 (`mock 응답`, `component 간`).
- 커밋 메시지에 `Co-Authored-By` 줄을 붙이지 않는다.
- PR 머지 전략은 squash and merge를 기본으로 한다.
- **PR 머지는 기본적으로 사용자가 직접 한다. 사용자가 명시적으로 머지를 지시하지 않는 한 agent는 PR을 직접 머지하지 않는다** (상세는 `docs/pr-conventions.md` 머지 규칙).
- force push가 필요하면 사용자에게 알리고 사용자가 직접 실행한다.

---

## 환경변수

| 변수 | 개발 | 프로덕션 |
|---|---|---|
| `VITE_API_BASE_URL` | `http://localhost:8080` | `https://api.kyw511.ddns.net` |

---

## React Native 확장 고려사항

나중에 React Native로 모바일 앱을 추가할 가능성이 있다.
`src/api/`, `src/hooks/`, `src/store/`는 React Native에서 재사용할 예정이므로 플랫폼 독립성을 유지한다.
자세한 내용은 `docs/adr.md`의 ADR-002 참고.

---

## 참고 문서

핵심 설계
- 아키텍처: `docs/architecture.md`
- 설계 결정: `docs/adr.md`

컨벤션
- 브랜치: `docs/branch-conventions.md`
- 커밋: `docs/commit-conventions.md`
- PR: `docs/pr-conventions.md`

task·하네스 운영
- task별 문서 운영 가이드: `docs/tasks/README.md`
- Claude Code skill 문서: `.claude/skills/*`
