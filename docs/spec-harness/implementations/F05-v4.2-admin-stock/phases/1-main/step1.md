# Step 1 — admin-stock-api

> **헤더 문자열을 바꾸지 마라.** `## Acceptance Criteria`는 검증 스크립트가 정확히 이 문자열로 찾고,
> 코드블록은 ` ```bash ` 또는 ` ```sh `만 인정한다. 어긋나면 AC가 0개로 읽혀 검증이 실패로 처리된다.

## 목표

관리자 재고의 조회, 이력 조회, 늘리기·줄이기를 서버 계약대로 요청하고, 응답을 검사하고, 실패를 분류하는 API 함수를 만든다. 화면은 바뀌지 않는다.

## 관련 문서

> 구현 전에 **읽을** 문서. 확인할 대상은 아래 `## 검증 대상`에 적는다. `<S>`는 `docs/spec-harness/implementations/F05-v4.2-admin-stock`다.

- `<S>/common-handling-checks.md` — **먼저 읽는다.** 공통 처리를 따를 때마다 여기 적는다
- `docs/conventions/common-handling.md` — '유형', '코드를 쓰다 만난 예외'
- `docs/conventions/code-structure.md` — 상태 관리, API 호출, 플랫폼 독립 레이어, 관리자 코드, 테스트
- `<S>/verification.md` — 아래 검증 대상의 시나리오 전문과 확인 방법
- `<S>/spec.md` — P-FR-006, P-FR-007, '공통 처리로 정한 상황'
- `<S>/data-layer.md` — 'API 클라이언트'(응답 검사, 실패 분류 포함)
- `<S>/upstream/contract.md`, `<S>/upstream/openapi.yaml` — `/admin/products/{productId}/stock`으로 시작하는 네 요청과 오류
- `src/api/admin/products.ts`와 그 테스트 — 관리자 요청의 응답 검사, 오류 class, 실패 분류 방식
- `src/api/memberRequest.ts`, `src/api/client.ts`, `src/api/errors.ts` — 다시 쓸 코드
- `src/test/authServer.ts`, `src/test/member.ts` — 보낸 요청을 보는 가짜 서버와 로그인

## 검증 대상

> 이 step이 확인하는 시나리오. 괄호에 그 시나리오가 나온 요구사항·완료 기준을 적는다.

- F05-SCN-001 api: 재고의 계약 항목을 받는다 (F05-FR-001, F05-SC-001)
- F05-SCN-005 api: 메모가 없으면 본문에 싣지 않는다 (F05-FR-004)
- F05-SCN-008, F05-SCN-009 api: 운영자 사유와 주문 사유의 이력 줄을 받고, 한 페이지의 개수를 보내지 않는다 (F05-FR-006, F05-FR-007, F05-SC-002)
- F05-SCN-015 api: 10초 동안 응답이 없거나 `INTERNAL_ERROR`를 받은 변경이 `unknown`이 된다 (F05-FR-011, F05-SC-003)
- F05-SCN-020, F05-SCN-022 api: 거부된 값의 이유와 세 거부(재고 부족, 상한 초과, 키 충돌)를 가른다 (F05-FR-004, F05-FR-011)
- P-SCN-005 api: 네 요청 모두 로그인 필요 응답을 받으면 로그인을 이어 간 뒤 같은 내용과 같은 재고 멱등 키로 한 번만 다시 보낸다 (P-FR-006)
- P-SCN-006 api: 응답 검사 조건을 어긴 응답과 계약에 없는 `code`를 가르고, 오류에 토큰과 받은 값이 없다 (P-FR-007)

## 구현 지시

> 인터페이스와 핵심 제약 위주로 적고 내부 구현은 고정하지 않는다.

1. 위 검증 대상을 `src/api/admin/stocks.test.ts`에 테스트로 먼저 옮긴다. '응답 검사' 표는 값마다 어긋난 응답의 테스트를, '실패 분류'의 두 표는 줄마다 테스트를 둔다. 늘리기가 받은 `STOCK_NOT_ENOUGH`와 줄이기가 받은 `STOCK_LIMIT_EXCEEDED`가 `unknown`이고 `outsideContract`가 `true`인 것도 확인한다.
2. `src/api/admin/stocks.ts`에 계약의 타입과 `data-layer.md`의 함수 셋을 만든다. 모두 `requestData`로 보내고 `resend: true`를 준다. `changeAdminStock`은 `isWanted`를 받아 넘기고, 재고 멱등 키를 `Idempotency-Key` 헤더에 싣는다.
3. `reason`의 타입은 늘리기와 줄이기마다 계약이 허락한 값만 받게 가른다.
4. `AdminStockError`, `classifyAdminStockQueryError(error)`, `classifyAdminStockChangeError(direction, error)`를 만든다. `rejected`의 `reasons`에는 `quantity`·`memo` 가운데 이유가 문자열인 것만 담는다.
5. 설계에 없는 예외를 만나면 `docs/conventions/common-handling.md`의 '코드를 쓰다 만난 예외' 표 순서대로 처리한다. `blocked`로 멈출지는 그 표가 정하고, 공통 처리를 따른 것만 그때마다 `common-handling-checks.md`에 적는다(P-FR-017).

## 주의사항

- 하지 마라: 받은 `code`나 응답 값을 오류 메시지에 넣기. 이유: hook이 이 오류를 console에 남기는데, 계약 밖 응답에는 무엇이 들었는지 모른다. 오류 객체를 펼쳐도 보이지 않게 한다.
- 하지 마라: HTTP 상태로 오류를 가르기. 이유: HTTP 상태로 가르면 서버 앞단이 준 404를 없는 상품으로 읽게 된다. `code`로 가른다.
- 하지 마라: 늘리기·줄이기 응답의 수량이 계산과 맞는지 따지기. 이유: 다시 온 요청의 응답 수량은 지금 재고 수량과 다를 수 있다.
- 하지 마라: 테스트 이름·주석에 spec·ADR 내부 ID(`F05-…`, `P-FR-…`, `P-SCN-…`)를 쓰기. 이유: spec은 작업 뒤 `_archive`로 옮겨져 코드에서 뜻을 잃는다.
- 하지 마라: `src/api/`, `src/hooks/`, `src/store/`에서 `window`·`document`·`navigator`를 쓰기. 이유: 이 폴더들은 React Native에서 다시 쓴다.
- 하지 마라: `<S>/upstream/`, `docs/architecture.md`, `docs/conventions/`, `docs/adr/`를 고치기. 이유: 가져온 기능 spec은 읽기만 하고, 루트 문서는 모든 step이 끝난 뒤 한 번에 고친다.
- 하지 마라: 관리자 상품의 목록·등록·수정·삭제 동작을 바꾸기. 이유: 이번 작업의 범위가 아니다. 이 동작을 보는 이미 있는 테스트의 기대값도 그대로 둔다.
- 하지 마라: 개발 서버나 백엔드 서버를 띄우거나 실제 서버로 요청을 보내기. 이유: 사용자의 로컬 데이터가 바뀐다. 브라우저 확인은 메인 에이전트가 한다.

## Acceptance Criteria

```bash
npm test -- src/api/admin
test -f src/api/admin/stocks.test.ts
npm test
npm run lint
npm run build
git diff --quiet "$(git merge-base develop HEAD)" -- docs/architecture.md docs/conventions docs/adr
# expect: 1
grep -rnE '\b(window|document|navigator)\b' src/api src/hooks src/store --include='*.ts' --exclude='*.test.ts'
# expect: 1
grep -rnE 'F05-|P-FR-|P-SCN-' src
# expect: 1
grep -rnE "(from |import\()'[^']*/admin(/|')" src --include='*.ts' --include='*.tsx' --exclude='*.test.ts' --exclude='*.test.tsx' --exclude-dir=admin --exclude-dir=test | grep -v '^src/router/index.tsx:'
```
