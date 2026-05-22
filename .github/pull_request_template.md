<!--
PR 제목은 `<type>: <변경 요약>` 형식으로 작성합니다.
변경 요약은 명사형으로 작성하고, 마침표로 끝내지 않습니다.

예:
- feat: 상품 조회 페이지 구현
- fix: 토큰 만료 시 무한 리다이렉트 수정
- refactor: API 클라이언트 인터셉터 구조 개선
- test: authStore 토큰 파싱 테스트 추가
- docs: architecture.md 보강
- chore: ESLint 설정 import 정렬 규칙 추가

허용 타입:
feat, fix, refactor, test, docs, chore

타입 선택 기준:
- PR의 주된 변경 목적을 기준으로 선택합니다.
- 기능 구현이 주 목적이면 docs/ 수정이 함께 있어도 feat를 사용합니다.
- 버그 수정이 주 목적이면 fix를 사용합니다.
- 코드 리팩토링(기능 변경 없는 구조 개선)은 refactor를 사용합니다.
- 테스트 코드 추가 및 수정은 test를 사용합니다.
- 설명 문서만 수정하면 docs를 사용합니다.
- 설정, 자동화, 하네스, AI 도구 설정(skill, agent, hook, slash command), 운영성 변경이 주 목적이면 chore를 사용합니다.
-->

## 요약

-

## 변경 사항

-

## 관련 이슈

<!--
이 PR이 해결하는 기존 이슈를 명시합니다.
- 완전 해결: `Closes #N` (머지 시 자동 close)
- 부분 해결: `Refs #N` (수동 close 필요)
- 여러 개일 경우 각 줄에 별도로 적습니다.

예:
- Closes #14
- Refs #20

없으면 "없음".
-->

-

## 후속 작업

<!--
이 PR 작업 중 발견했으나 본 PR 범위에 포함하지 않은 항목을 적습니다.
머지 전까지 각 항목을 별도 issue로 등록하고 번호를 채운 뒤 체크합니다.

예:
- [x] auth refresh interceptor 통합 테스트 추가 → #25
- [x] product list pagination 분리 → #26

없으면 "없음".
-->

-

## 문서/하네스 변경

- [ ] 해당 없음
- [ ] 태스크 문서(`docs/tasks/**`)를 함께 수정했습니다.
- [ ] 루트 기준 문서(`docs/architecture.md`, `docs/ADR.md`, `docs/branch-conventions.md`, `docs/commit-conventions.md`, `docs/pr-conventions.md` 등)를 함께 수정했습니다.
- [ ] Claude Code 하네스, hook, skill, slash command 문서(`.claude/**`)를 함께 수정했습니다.

## 테스트

- [ ] 로컬에서 `npm run dev` 실행 후 화면 확인
- [ ] 빌드 오류 없음 (`npm run build`)
- [ ] Lint 통과 (`npm run lint`)
- [ ] 실행하지 않았습니다.
  - 사유:

## 참고

<!--
ADR, 외부 문서, 설계 결정 배경 등 리뷰어가 알면 좋은 추가 정보를 작성합니다.
관련 이슈는 위 `## 관련 이슈` 섹션, 후속 작업은 `## 후속 작업` 섹션에 적습니다.
-->

-
