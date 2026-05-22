# Gemini Code Assist Style Guide

## 언어

- 리뷰 요약, 리뷰 코멘트, 수정 제안 설명은 한국어로 작성합니다.
- 코드 식별자, 파일 경로, 명령어, 패키지명은 원문 영어를 유지합니다.

## PR 리뷰 기준

- 기존 프로젝트 컨벤션과 문서화된 규칙(`docs/commit-conventions.md`, `docs/pr-conventions.md`, `docs/branch-conventions.md`, `CLAUDE.md`)을 우선합니다.
- React, TypeScript, Vite, TanStack Query, Zustand, Axios, Tailwind CSS, React Router 기반 frontend 프로젝트임을 전제로 리뷰합니다.
- 서버 상태는 TanStack Query, 클라이언트 상태는 Zustand로 관리하는지 확인합니다.
- 컴포넌트가 `apiClient`를 직접 호출하지 않고 `src/api/`를 통해 호출하는지 확인합니다.
- `src/api/`, `src/hooks/`, `src/store/`가 플랫폼 독립 레이어를 유지하는지 (`window`, `document` 직접 참조 금지) 확인합니다.
- `localStorage`는 `src/store/authStore.ts`에서만 접근하는지 확인합니다.
- 불필요한 추상화와 과한 설계를 권장하지 않습니다.
- 테스트 누락, 예외 처리 누락, 보안 위험, 동작 회귀 가능성을 우선적으로 지적합니다.

## PR 제목

- PR 제목은 `<type>: <변경 요약>` 형식을 따릅니다.
- 허용 타입은 `feat`, `fix`, `refactor`, `test`, `docs`, `chore`입니다.
- PR의 주된 변경 목적을 기준으로 타입을 선택합니다.
- 설정, 도구, 자동화, 하네스, AI 도구 설정, 운영성 변경이 주 목적이면 `chore`를 사용합니다.
- 테스트 코드가 함께 포함되어도 주된 목적이 설정 검증이면 `chore`를 사용합니다.
- 변경 요약은 명사형으로 작성합니다.
- 변경 요약은 `추가`, `수정`, `보강`, `분리`, `정리`, `개선` 같은 짧은 제목형으로 작성합니다.
- PR 제목에는 커밋 메시지 규칙의 `~한다` 형태를 사용하지 않습니다.
- PR 제목은 마침표로 끝내지 않습니다.

예:

- `feat: 상품 조회 페이지 구현`
- `fix: 토큰 만료 시 무한 리다이렉트 수정`
- `refactor: API 클라이언트 인터셉터 구조 개선`
- `test: authStore 토큰 파싱 테스트 추가`
- `docs: architecture.md 보강`
- `chore: ESLint 설정 import 정렬 규칙 추가`

## 커밋 메시지

- 커밋 메시지는 `<type>: <subject>` 형식을 따릅니다.
- 허용 타입은 `feat`, `fix`, `refactor`, `test`, `docs`, `chore`입니다.
- `subject`는 `~한다` 형태의 한국어 현재형 문장으로 작성합니다.
- `subject`는 마침표로 끝내지 않습니다.
- 하나의 커밋은 하나의 논리적 변경만 담아야 합니다.
- `Update <file>`처럼 파일명만 설명하는 메시지는 사용하지 않습니다.
- 변경 의도가 드러나도록 작성합니다.
- 본문(body)은 기본적으로 작성하지 않습니다. 상세한 맥락은 Pull Request 본문에 작성합니다.

예:

- `feat: 상품 조회 페이지를 구현한다`
- `fix: 토큰 만료 시 무한 리다이렉트를 수정한다`
- `refactor: API 클라이언트 인터셉터를 분리한다`
- `test: authStore 토큰 파싱 테스트를 추가한다`
- `docs: architecture.md를 보강한다`
- `chore: Gemini 코드 리뷰 설정을 추가한다`

## Gemini suggestion 커밋 메시지

- Gemini Code Assist가 리뷰 코멘트에서 suggestion을 제안할 때도 이 저장소의 커밋 메시지 규칙을 따릅니다.
- 리뷰 코멘트에 실제 코드 수정 제안이 있으면 마지막에 추천 커밋 메시지를 함께 작성합니다.
- 추천 커밋 메시지는 `추천 커밋 메시지: <type>: <subject>` 형식으로 작성합니다.
- suggestion 적용으로 생성되는 커밋 메시지 또는 커밋 제목은 `<type>: <subject>` 형식을 따르도록 안내합니다.
- suggestion 커밋의 `subject`도 `~한다` 형태의 한국어 현재형 문장으로 작성합니다.
- suggestion 커밋 메시지를 `Apply suggestion`, `Update <file>`, `Fix issue`처럼 일반적인 기본 문구로 작성하지 않습니다.
- 추천 커밋 메시지는 `docs/commit-conventions.md`와 동일한 규칙을 따릅니다.
- Gemini가 `docs/commit-conventions.md`를 항상 읽는다고 가정하지 말고, 이 문서의 커밋 메시지 핵심 규칙을 우선 적용합니다.

예:

- `추천 커밋 메시지: fix: 토큰 만료 시 인터셉터 무한 루프를 수정한다`
- `추천 커밋 메시지: test: authStore localStorage 복원 테스트를 추가한다`
- `추천 커밋 메시지: chore: ESLint import 정렬 규칙을 추가한다`

## 테스트

- 기본 빌드 검증 명령은 `npm run build`입니다.
- 기본 lint 검증 명령은 `npm run lint`입니다.
- 단위 테스트 도구가 추가되면(`vitest` 등) 관련 변경 시 `npm test` 실행 필요성을 언급합니다.
- 빌드 또는 lint 실패 가능성이 있는 변경이면 해당 명령 실행 필요성을 언급합니다.
