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

## 폴더 구조

```
src/
├── api/          # axios 인스턴스 + API 함수 — 플랫폼 독립
├── hooks/        # 커스텀 훅 (TanStack Query 래핑) — 플랫폼 독립
├── store/        # Zustand 스토어 — 플랫폼 독립
├── types/        # TypeScript 타입 정의
├── components/   # 공통 UI 컴포넌트 (웹 전용)
├── pages/        # 페이지 컴포넌트 (웹 전용)
└── router/       # 라우트 정의 + 가드 (웹 전용)
```

## React Native 확장 고려사항

나중에 React Native로 모바일 앱을 추가할 가능성이 있다.
`src/api/`, `src/hooks/`, `src/store/`는 React Native에서 재사용할 예정이므로 아래 규칙을 반드시 지킨다.

- 웹 전용 API(`window`, `document`, `localStorage` 등)를 직접 참조하지 않는다.
- `localStorage`는 `authStore.ts`에서만 접근하고, 나중에 교체할 수 있도록 한 곳에서 관리한다.
- `components/`, `pages/`, `router/`는 웹 전용이므로 제약 없다.

## 언어 규칙

- 모든 설명과 답변은 한국어로 작성한다.
- 클래스, 함수, 변수 등 코드 식별자는 영어로 작성한다.

## 환경변수

| 변수 | 개발 | 프로덕션 |
|---|---|---|
| `VITE_API_BASE_URL` | `http://localhost:8080` | `https://api.kyw511.ddns.net` |

## 커밋 컨벤션

워크스페이스 루트의 `CLAUDE.md` 규칙을 따른다.

```
<type>: <subject>
```

- subject는 `~한다` 형태의 한국어 동사형
- `Co-Authored-By` 줄 붙이지 않음

허용 타입: `feat`, `fix`, `refactor`, `test`, `docs`, `chore`

## 브랜치 규칙

워크스페이스 루트의 `CLAUDE.md` 규칙을 따른다.

```bash
git worktree add worktrees/<type>-<name> -b <type>/<name> develop
```
