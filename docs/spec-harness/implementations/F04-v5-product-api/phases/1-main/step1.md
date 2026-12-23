# Step 1 — product-api

> **헤더 문자열을 바꾸지 마라.** `## Acceptance Criteria`는 검증 스크립트가 정확히 이 문자열로 찾고,
> 코드블록은 ` ```bash ` 또는 ` ```sh `만 인정한다. 어긋나면 AC가 0개로 읽혀 검증이 실패로 처리된다.

## 목표

상품 목록과 상세를 서버 계약대로 요청하고, 응답을 검사하고, 실패를 분류하는 API 함수를 만든다. 화면은 아직 mock 상품 그대로다.

## 관련 문서

> 구현 전에 **읽을** 문서. 확인할 대상은 아래 `## 검증 대상`에 적는다.

- `docs/spec-harness/implementations/F04-v5-product-api/common-handling-checks.md` — **먼저 읽는다.** 공통 처리를 따를 때마다 여기 적는다
- `docs/conventions/common-handling.md` — '유형', '코드를 쓰다 만난 예외'
- `docs/conventions/code-structure.md` — 상태 관리, API 호출, 데모 단계, 플랫폼 독립 레이어, 테스트
- `docs/spec-harness/implementations/F04-v5-product-api/verification.md` — 아래 검증 대상의 시나리오 전문과 확인 방법
- `docs/spec-harness/implementations/F04-v5-product-api/spec.md` — P-FR-004, P-FR-005, P-FR-008, '공통 처리로 정한 상황'
- `docs/spec-harness/implementations/F04-v5-product-api/data-layer.md` — 'API 클라이언트', '응답 검사', '실패 분류', '요청 규칙 지키기'
- `docs/spec-harness/implementations/F04-v5-product-api/upstream/contract.md`, `docs/spec-harness/implementations/F04-v5-product-api/upstream/openapi.yaml` — `GET /products`, `GET /products/{productId}`, 오류
- `src/api/products.ts`, `src/api/client.ts`, `src/api/errors.ts`, `src/mocks/products.ts`
- `src/api/auth.ts`, `src/api/auth.test.ts`, `src/api/cart.ts` — 이 저장소에서 응답을 검사하고 실패를 분류하는 방식
- `src/test/authServer.ts` — 보낸 요청을 보고 답을 정하는 가짜 서버. 상품 요청에도 쓴다

## 검증 대상

> 이 step이 확인하는 시나리오. 괄호에 그 시나리오가 나온 요구사항·완료 기준을 적는다.

- F04-SCN-001 목록을 토큰 없이 요청하고 계약의 항목을 받는다 (F04-FR-001, F04-SC-001)
- F04-SCN-003, F04-SCN-004 적은 검색어를 앞뒤 공백과 `%`·`_`·`&`·`+` 같은 기호까지 그대로 인코딩해 보낸다 (F04-FR-002, F04-SC-001)
- F04-SCN-009 상품 개수를 보내지 않는다 (F04-FR-004)
- F04-SCN-010 상세를 토큰 없이 요청하고 계약의 항목을 받는다 (F04-FR-005)
- P-SCN-006 api: 10초 동안 응답이 없으면 `failed`가 된다 (P-FR-008, P-FR-010)
- P-SCN-007 api: 로그인한 채로도 상품 요청에 `Authorization`과 쿠키를 싣지 않는다 (P-FR-004)
- P-SCN-008 api: 응답 검사 조건을 하나라도 어긴 응답과 계약에 없는 `code`가 `other`가 된다 (P-FR-005, P-FR-010)

## 구현 지시

> 인터페이스와 핵심 제약 위주로 적고 내부 구현은 고정하지 않는다.

1. 위 검증 대상을 `src/api/products.test.ts`에 테스트로 먼저 옮긴다. '응답 검사' 표의 값마다 어긋난 응답을 하나 이상 넣고, '응답 검사'에서 보지 않는다고 한 값(51자 이름, 상한을 넘는 가격, `https`가 아닌 사진 주소, 재고가 0인데 `soldOut`이 `false`)은 받은 대로 돌려주는 것도 확인한다. '실패 분류' 표의 줄마다 테스트를 둔다. 본문이 없는 404와 401은 `code`가 없으므로 `failed`다.
2. `src/api/products.ts`에 계약의 목록 상품·목록·상세 타입과 `getProducts({ keyword, sort, page })`, `getProduct(productId)`를 만든다. `keyword`·`sort`·`page`는 모두 있을 수도 없을 수도 있는 문자열이고, 없으면 싣지 않는다. 10초 제한은 이 두 요청에만 건다.
3. 실패는 모두 `ProductQueryError`로 바꿔 던진다. `failure`는 `data-layer.md`의 네 종류를 구분하는 union 타입이다. 상태 코드가 아니라 `code`로 가른다. 원래 axios 오류를 `cause`로 달지 않는다.
4. 지금의 `Product` 타입은 mock 상품의 것이므로 `src/mocks/products.ts`로 옮긴다. `src/hooks/useProducts.ts`는 이 step에서 그 타입을 쓰고, 화면은 mock의 타입을 가져오지 않는다. `OrderSheetPage.tsx`의 합계 함수처럼 화면이 타입을 적어야 하면 화면이 쓰는 필드만 적는다. 타입 옮기기는 빌드가 통과할 만큼만 하고 화면의 동작은 바꾸지 않는다.
5. 설계에 없는 예외를 만나면 `docs/conventions/common-handling.md`의 '코드를 쓰다 만난 예외' 표 순서대로 처리한다. `blocked`로 멈출지는 그 표가 정하고, 공통 처리를 따른 것만 그때마다 `common-handling-checks.md`에 적는다.

## 주의사항

- 하지 마라: 받은 `code`나 응답 값을 오류 메시지에 넣기. 이유: hook이 이 오류를 console에 남기는데, 계약 밖 응답에는 무엇이 들었는지 모른다.
- 하지 마라: `apiClient`의 기본값에 제한 시간을 두기. 이유: `requestAsMember`로 보내는 다른 기능의 요청에도 걸린다.
- 하지 마라: 웹에서 검색어를 다듬거나 길이·정렬·페이지를 검사하기. 이유: 서버가 거부하고 그 이유를 화면이 보인다.
- 하지 마라: 기존 화면 테스트의 단언을 바꾸기. 이유: 이 step은 화면의 동작을 바꾸지 않는다.
- 하지 마라: `src/`의 새 테스트에 `category`나 '카테고리'를 쓰기. 이유: 마지막 step이 `src/` 전체에서 이 말이 없어졌는지 검색한다.
- 하지 마라: `src/api/`, `src/hooks/`, `src/store/`, `src/mocks/`에서 `window`·`document`·`navigator`를 쓰기. 이유: 이 폴더들은 React Native에서 다시 쓴다.
- 하지 마라: 테스트 이름·주석에 spec·ADR 내부 ID(`F04-…`, `P-FR-…`, `P-SCN-…`)를 쓰기. 이유: spec은 작업 뒤 `_archive`로 옮겨져 코드에서 뜻을 잃는다.
- 하지 마라: `docs/spec-harness/implementations/F04-v5-product-api/upstream/`을 고치기. 이유: 가져온 기능 spec은 읽기만 한다.
- 하지 마라: `docs/architecture.md`, `docs/conventions/`, `docs/adr/`를 고치기. 이유: 루트 문서는 모든 step이 끝난 뒤 한 번에 고친다.
- 하지 마라: 개발 서버나 백엔드 서버를 띄우거나 실제 서버로 요청을 보내기. 이유: 사용자의 로컬 데이터가 바뀐다. 브라우저 확인은 메인 에이전트가 한다.

## Acceptance Criteria

```bash
npm test -- src/api/products.test.ts
npm test
npm run build
npm run lint
test -f src/api/products.test.ts
# expect: 1
grep -rnE "from '.*/mocks/" src/pages src/components --include='*.tsx' --include='*.ts' --exclude='*.test.tsx' --exclude='*.test.ts'
git diff --quiet "$(git merge-base develop HEAD)" -- src/mocks/cart.ts src/mocks/orders.ts src/mocks/payments.ts
# expect: 1
grep -rnE '\b(window|document|navigator)\b' src/api src/hooks src/store src/mocks --include='*.ts' --exclude='*.test.ts'
# expect: 1
grep -rnE 'F04-|P-FR-|P-SCN-' src
```
