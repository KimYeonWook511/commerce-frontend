# Step 1 — admin-product-api

> **헤더 문자열을 바꾸지 마라.** `## Acceptance Criteria`는 검증 스크립트가 정확히 이 문자열로 찾고,
> 코드블록은 ` ```bash ` 또는 ` ```sh `만 인정한다. 어긋나면 AC가 0개로 읽혀 검증이 실패로 처리된다.

## 목표

관리자 상품의 목록·상세·등록·수정·삭제를 서버 계약대로 요청하고, 응답을 검사하고, 실패를 분류하는 API 함수를 만든다. 화면은 바뀌지 않는다.

## 관련 문서

> 구현 전에 **읽을** 문서. 확인할 대상은 아래 `## 검증 대상`에 적는다. `<S>`는 `docs/spec-harness/implementations/F04-v5-admin-products`다.

- `<S>/common-handling-checks.md` — **먼저 읽는다.** 공통 처리를 따를 때마다 여기 적는다
- `docs/conventions/common-handling.md` — '유형', '코드를 쓰다 만난 예외'
- `docs/conventions/code-structure.md` — 상태 관리, API 호출, 플랫폼 독립 레이어, 테스트
- `<S>/verification.md` — 아래 검증 대상의 시나리오 전문과 확인 방법
- `<S>/spec.md` — P-FR-004, P-FR-005, P-FR-010, '공통 처리로 정한 상황'
- `<S>/data-layer.md` — 'API 클라이언트'(응답 검사, 실패 분류 포함), '요청 규칙 지키기'
- `<S>/upstream/contract.md`, `<S>/upstream/openapi.yaml` — `/admin/products`, `/admin/products/{productId}`, 오류
- `src/api/memberRequest.ts`, `src/api/client.ts`, `src/api/errors.ts`, `src/api/products.ts` — 다시 쓰거나 넓힐 코드
- `src/api/cart.ts`, `src/api/cart.test.ts` — 회원 요청의 응답을 검사하고 변경 실패를 분류하는 방식
- `src/test/authServer.ts`, `src/test/member.ts` — 보낸 요청을 보는 가짜 서버와 로그인

## 검증 대상

> 이 step이 확인하는 시나리오. 괄호에 그 시나리오가 나온 요구사항·완료 기준을 적는다.

- F04-SCN-024 api: 판매 상태 셋의 상품이 든 목록에서 계약의 항목을 받는다 (F04-FR-011, F04-SC-003)
- F04-SCN-009 상품 개수를 보내지 않는다 (F04-FR-004)
- F04-SCN-018, F04-SCN-020 api: 등록과 수정의 본문에 받은 값만 싣는다 (F04-FR-008, F04-FR-009)
- F04-SCN-034 api: 10초 동안 응답이 없거나 `INTERNAL_ERROR`를 받은 등록이 `unknown`이 된다 (F04-FR-008)
- P-SCN-013 api: 다섯 요청 모두 로그인 필요 응답을 받으면 로그인을 이어 간 뒤 같은 내용으로 한 번만 다시 보낸다 (P-FR-004)
- P-SCN-014 api: 응답 검사 조건을 어긴 응답과 계약에 없는 `code`를 가르고, 오류에 토큰과 받은 값이 없다 (P-FR-005, P-FR-011)

## 구현 지시

> 인터페이스와 핵심 제약 위주로 적고 내부 구현은 고정하지 않는다.

1. 위 검증 대상을 `src/api/admin/products.test.ts`에 테스트로 먼저 옮긴다. '응답 검사' 표의 값마다 어긋난 응답을, '실패 분류'의 두 표는 줄마다 테스트를 둔다. 같은 `code`라도 요청에 따라 분류가 다른 것(상세 조회와 삭제가 받은 `INVALID_REQUEST`, 목록과 등록이 받은 `PRODUCT_NOT_FOUND`)도 확인한다.
2. `src/api/memberRequest.ts`의 `toError`가 거절 응답의 `data`도 받게 한다. `code`만 받는 다른 기능의 코드와 테스트는 고치지 않는다.
3. `src/api/products.ts`에서 상품 하나의 검사와 검색어가 거부된 이유를 읽는 함수를 내보낸다. 동작은 바꾸지 않는다.
4. `src/api/admin/products.ts`에 계약의 타입과 `data-layer.md`의 함수 다섯을 만든다. 모두 `requestData`로 보내고 `resend: true`를 준다. 변경 셋은 `isWanted`를 받아 넘긴다. 상세와 수정의 응답은 `productId`가 요청한 번호와 같은지 본다.
5. `AdminProductError`는 `code`와, `INVALID_REQUEST`일 때의 `data`를 담는다. 분류 함수 `classifyAdminProductQueryError(request, error)`와 `classifyAdminProductChangeError(request, error)`는 어느 요청의 오류인지를 함께 받는다. `rejected`의 `reasons`에는 폼의 다섯 칸(`name`, `price`, `status`, `description`, `imageUrl`) 가운데 이유가 문자열인 것만 담는다.
6. 설계에 없는 예외를 만나면 `docs/conventions/common-handling.md`의 '코드를 쓰다 만난 예외' 표 순서대로 처리한다. `blocked`로 멈출지는 그 표가 정하고, 공통 처리를 따른 것만 그때마다 `common-handling-checks.md`에 적는다.

## 주의사항

- 하지 마라: 받은 `code`나 응답 값을 오류 메시지에 넣기. 이유: hook이 이 오류를 console에 남기는데, 계약 밖 응답에는 무엇이 들었는지 모른다. `AdminProductError`가 담은 `data`도 console에 펼쳐지지 않게 한다.
- 하지 마라: HTTP 상태로 오류를 가르기. 이유: 서버 앞단이 준 404를 없는 상품으로 읽는다. `code`로 가른다.
- 하지 마라: 등록 응답의 값이 보낸 값과 같은지 따지기. 이유: 서버가 앞뒤 공백을 떼는 등 값을 다듬는다.
- 하지 마라: 테스트 이름·주석에 spec·ADR 내부 ID(`F04-…`, `P-FR-…`, `P-SCN-…`)를 쓰기. 이유: spec은 작업 뒤 `_archive`로 옮겨져 코드에서 뜻을 잃는다.
- 하지 마라: `src/api/`, `src/hooks/`, `src/store/`에서 `window`·`document`·`navigator`를 쓰기. 이유: 이 폴더들은 React Native에서 다시 쓴다.
- 하지 마라: `src/pages/admin/AdminStocksPage.tsx`, `<S>/upstream/`, `docs/architecture.md`, `docs/conventions/`, `docs/adr/`를 고치기. 이유: 재고 화면은 다른 작업이 맡고, 가져온 기능 spec은 읽기만 하며, 루트 문서는 모든 step이 끝난 뒤 한 번에 고친다.
- 하지 마라: 개발 서버나 백엔드 서버를 띄우거나 실제 서버로 요청을 보내기. 이유: 사용자의 로컬 데이터가 바뀐다. 브라우저 확인은 메인 에이전트가 한다.

## Acceptance Criteria

```bash
npm test -- src/api/admin/products.test.ts src/api/products.test.ts
test -f src/api/admin/products.test.ts
npm test
npm run lint
npm run build
git diff --quiet "$(git merge-base develop HEAD)" -- src/pages/admin/AdminStocksPage.tsx docs/architecture.md docs/conventions docs/adr
# expect: 1
grep -rnE '\b(window|document|navigator)\b' src/api src/hooks src/store --include='*.ts' --exclude='*.test.ts'
# expect: 1
grep -rnE 'F04-|P-FR-|P-SCN-' src
# expect: 1
grep -rnE "(from |import\()'[^']*/admin(/|')" src --include='*.ts' --include='*.tsx' --exclude='*.test.ts' --exclude='*.test.tsx' --exclude-dir=admin --exclude-dir=test | grep -v '^src/router/index.tsx:'
```
