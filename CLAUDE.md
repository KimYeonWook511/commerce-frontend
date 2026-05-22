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

## 언어 규칙

- 모든 설명과 답변은 한국어로 작성한다.
- 클래스, 함수, 변수 등 코드 식별자는 영어로 작성한다.

## 구현 규칙

- 서버 상태(API 응답 데이터)는 TanStack Query로 관리한다. 컴포넌트에서 직접 `apiClient`를 호출하지 않는다.
- 클라이언트 상태(인증 등)는 Zustand로 관리한다.
- API 호출은 반드시 `src/api/`를 통해서만 한다.
- `src/api/`, `src/hooks/`, `src/store/`는 플랫폼 독립 레이어다. `window`, `document` 직접 참조를 금지한다.
- `localStorage`는 `src/store/authStore.ts`에서만 접근한다. 다른 파일에서 `localStorage`를 직접 참조하지 않는다.
- 기존 프로젝트 패턴과 폴더 구조를 따른다.
- 불필요한 추상화와 과한 설계를 피한다.

## 안전 규칙

- 근거 없이 기존 컨벤션을 무시하거나 사용하지 않는 코드를 추가하지 않는다.
- 불명확한 점은 임의로 판단하지 않고 구현 전에 사용자에게 먼저 확인한다.

## Git 규칙

- 커밋 메시지에 `Co-Authored-By` 줄을 붙이지 않는다.
- PR 머지 전략은 squash and merge를 기본으로 한다.
- force push가 필요한 상황이 생기면 사용자에게 먼저 알리고 명시적 승인을 받는다.

## 컨벤션 확인 규칙

- `git commit` 실행 전: 반드시 `docs/commit-conventions.md`를 읽고 타입, subject 문체(`~한다`), 본문 작성 여부, 형식을 확인한다.
- `gh pr create` 실행 전: 반드시 `docs/pr-conventions.md`를 읽고 타입, 제목 형식, draft 여부, 본문 구조를 확인한다.
- 브랜치 생성(`git worktree add`) 실행 전: 반드시 `docs/branch-conventions.md`를 읽고 타입, 형식, worktree 디렉토리명 규칙을 확인한다.
- 컨벤션을 위반한 채로 commit/PR/브랜치를 만들지 않는다. 위반이 의심되면 작성을 중단하고 컨벤션부터 다시 확인한다.

## Plan Mode

- 구현 전에 Plan Mode로 계획을 작성하고 `ExitPlanMode`로 사용자 승인을 받은 뒤 실행한다.
- 사용자가 승인하기 전에는 파일을 생성하거나 수정하지 않는다.
- `/harness` skill 사용 시 `workflow-checklist.json`의 `Execution Authorization`이 `completed`가 된 뒤에만 `execute.py`를 실행한다.

## 환경변수

| 변수 | 개발 | 프로덕션 |
|---|---|---|
| `VITE_API_BASE_URL` | `http://localhost:8080` | `https://api.kyw511.ddns.net` |

## React Native 확장 고려사항

나중에 React Native로 모바일 앱을 추가할 가능성이 있다.
`src/api/`, `src/hooks/`, `src/store/`는 React Native에서 재사용할 예정이므로 플랫폼 독립성을 유지한다.
자세한 내용은 `docs/ADR.md`의 ADR-002 참고.

## 참고 문서

- 아키텍처: `docs/architecture.md`
- 설계 결정: `docs/ADR.md`
- 브랜치 컨벤션: `docs/branch-conventions.md`
- 커밋 컨벤션: `docs/commit-conventions.md`
- PR 컨벤션: `docs/pr-conventions.md`
