# Step 4 — order-sheet-products

> **헤더 문자열을 바꾸지 마라.** `## Acceptance Criteria`는 검증 스크립트가 정확히 이 문자열로 찾고,
> 코드블록은 ` ```bash ` 또는 ` ```sh `만 인정한다. 어긋나면 AC가 0개로 읽혀 검증이 실패로 처리된다.

## 목표

주문서가 상품을 서버에서 받고, 상품 조회가 실패해도 진행 중인 주문·결제와 그 안내를 가리지 않는다. 쓰는 곳이 없어진 mock 상품 조회와 카테고리를 지운다.

## 관련 문서

> 구현 전에 **읽을** 문서. 확인할 대상은 아래 `## 검증 대상`에 적는다.

- `docs/spec-harness/implementations/F04-v5-product-api/common-handling-checks.md` — **먼저 읽는다.** 공통 처리를 따를 때마다 여기 적는다
- `docs/conventions/common-handling.md` — '유형', '코드를 쓰다 만난 예외'
- `docs/conventions/code-structure.md` — 상태 관리, API 호출, 데모 단계, 플랫폼 독립 레이어, 테스트
- `docs/spec-harness/implementations/F04-v5-product-api/verification.md` — 아래 검증 대상의 시나리오 전문과 확인 방법
- `docs/spec-harness/implementations/F04-v5-product-api/spec.md` — P-FR-001, P-FR-002, P-FR-007, '공통 처리로 정한 상황'과 그 아래 두 문단
- `docs/spec-harness/implementations/F04-v5-product-api/screens.md` — '주문서'의 차례 표와 그 아래 문단
- `docs/spec-harness/implementations/F04-v5-product-api/data-layer.md` — '실패 분류', 'hook'
- `docs/spec-harness/implementations/F04-v5-product-api/plan.md` — '구조 결정'의 `src/mocks/products.ts`와 `src/api/errors.ts` 줄
- `docs/conventions/spec-constitution.md` — 결제와 금액
- `src/hooks/useProducts.ts`, `src/api/products.ts`, `src/test/products.ts` — 앞 step이 만든 것
- `src/pages/orders/OrderSheetPage.tsx`, `src/pages/orders/OrderSheetPage.test.tsx`, `src/components/payment/usePaymentStarter.ts`, `src/components/payment/ActionNoticeAlert.tsx`
- `src/mocks/products.ts`, `src/mocks/orders.ts`, `src/mocks/cart.ts`와 그 테스트

## 검증 대상

> 이 step이 확인하는 시나리오. 괄호에 그 시나리오가 나온 요구사항·완료 기준을 적는다.

- P-SCN-006 주문서: 상품 조회가 `failed`면 3초 간격으로 3번 다시 부른 뒤 실패를 보인다. 오프라인이어도 같다 (P-FR-008, P-FR-010)
- P-SCN-008 주문서: 안내도 진행 중인 것도 없을 때 계약 밖 응답이면 다시 부르지 않고 오류 화면이 보이며 console에 남는다 (P-FR-005, P-FR-010)
- P-SCN-011 상세에서 주문하기를 누르면 주문서에 서버가 준 같은 상품의 이름과 가격이 보인다 (P-FR-001)
- P-SCN-012 주문·결제의 답을 기다리거나 결제창이 열려 있는 동안 상품 조회가 `failed`·`notFound`·`other` 가운데 무엇으로 실패해도 주문서와 결제창이 그대로이고 결제를 이어 갈 수 있다 (P-FR-010)
- P-SCN-013 주문서 쪽: 주문이나 결제의 안내가 떠 있을 때 상품 조회가 무엇으로 실패해도 안내와 링크가 "다시 불러오기"와 함께 보이고 결제하기는 보이지 않는다. 주문했는지 모른다는 안내였으면, 상품을 다시 불러와 합계가 그대로일 때는 같은 주문 멱등 키로, 바뀌었으면 새 키로 주문을 보낸다 (P-FR-010)
- P-SCN-014 진행 중인 주문의 안내가 떠 있거나 포기를 처리하는 동안 상품 조회가 계약 밖 응답을 받아도 이어서 하기와 새로 하기를 쓸 수 있다 (P-FR-010)
- 카테고리가 `src/`의 상품 코드와 헤더에 남지 않는다 (P-FR-007)

## 구현 지시

> 인터페이스와 핵심 제약 위주로 적고 내부 구현은 고정하지 않는다.

1. 위 검증 대상을 `src/pages/orders/OrderSheetPage.test.tsx`, `src/hooks/useProducts.test.ts`, `src/router/index.test.tsx`에 테스트로 먼저 옮긴다. 상품은 `src/test/products.ts`의 도우미로 가짜 서버가 답하게 한다.
2. `useProductsByIds`를 `useProduct`와 같은 query로 서버에서 받게 하고, `otherError`와 `isFetching`을 더한다. 나머지 반환 모양과 받은 값을 두는 `refetch`는 그대로 둔다. query key를 `['product', productId]`로 되돌리고, 상세와 같은 cache를 쓴다는 단언을 되살린다.
3. `OrderSheetPage.tsx`가 `screens.md`의 '주문서' 차례 표를 위에서부터 따르게 한다. 차례 3의 '안내가 있음'은 화면에 실제로 보일 안내가 있다는 뜻이다. 결제창을 스스로 닫아 결제 쪽 안내가 비어 있으면 차례 4다.
4. 차례 1·2가 아닐 때 상품을 아직 받지 못해 조회하는 중이어도, 보일 주문·결제의 안내가 있으면 그 안내와 불러오는 중 표시를 함께 보이고 "다시 불러오기"는 보이지 않는다. 상품을 한 번도 받지 못한 채 실패한 뒤 다시 조회하면 query가 불러오는 중으로 돌아가므로, 처음 조회할 때와 다시 조회할 때를 가르지 않는다. 첫 조회의 응답이 아직 오지 않았는데 안내가 생기는 때와, 상품을 한 번도 받지 못한 채 "다시 불러오기"를 누른 때를 테스트로 확인한다.
5. 주문 멱등 키를 고르는 코드와 주문·결제·포기의 처리는 고치지 않는다.
6. `src/mocks/products.ts`에서 `getMockProducts`, `getMockProduct`, `onBeforeMockProductRead`와 카테고리를 지우고 `src/mocks/orders.ts`에서 `onBeforeMockProductRead`를 부르는 줄을 지운다. 이 함수들의 동작만 확인하던 테스트는 지우고, 나머지 테스트는 상품을 `findMockProduct`로 읽게 바꾼다. `findMockProduct`는 만료된 주문의 재고를 돌려놓지 않으므로, 그 처리에 기댄 테스트는 읽기 전에 `settleMockOrders()`를 부른다.
7. 쓰는 곳이 없어진 `src/api/errors.ts`의 `isNotFoundResponse`를 지운다.
8. 앱에서 주문서를 그리는 기존 테스트(`OrderSheetPage.test.tsx`, `PaymentPage.test.tsx`, `src/router/`)는 모두 상품을 주는 방법만 가짜 서버로 바꾸고 주문·결제의 단언은 그대로 둔다. 안내가 떠 있을 때 상품 조회가 실패하면 안내가 사라진다고 본 단언과, 본문 없는 4xx를 다시 부르지 않는다고 본 단언만 차례 표와 '실패 분류'에 맞춘다.
9. 설계에 없는 예외를 만나면 `docs/conventions/common-handling.md`의 '코드를 쓰다 만난 예외' 표 순서대로 처리한다. `blocked`로 멈출지는 그 표가 정하고, 공통 처리를 따른 것만 그때마다 `common-handling-checks.md`에 적는다.

## 주의사항

- 하지 마라: 상품 조회의 실패나 다시 불러오기 때문에 새 주문 멱등 키를 만들기. 이유: 결과를 모르는 주문을 새 키로 다시 보내면 두 번 주문될 수 있다.
- 하지 마라: 상품 조회가 실패한 채 결제하기를 보이기. 이유: 옛 가격으로 다시 누르게 된다.
- 하지 마라: `otherError`를 차례 표의 1~3보다 먼저 보고 오류 화면으로 넘기기. 이유: 결제창이나 이어서 하기, 주문했을 수 있다는 안내가 사라진다.
- 하지 마라: 주문서의 다시 불러오기에 받은 값을 비우는 `reload`를 쓰기. 이유: 다시 조회하는 동안 안내가 가려진다.
- 하지 마라: 서버 상품과 mock 상품을 이어 주는 코드를 만들기. 이유: 장바구니와 주문을 서버에 연결할 때까지 끊긴 채로 두기로 정했다.
- 하지 마라: mock 장바구니·주문·결제의 판정을 바꾸기. 이유: 이 step이 지우는 것은 구매자의 상품 조회뿐이다.
- 하지 마라: `src/api/`, `src/hooks/`, `src/store/`, `src/mocks/`에서 `window`·`document`·`navigator`를 쓰기. 이유: 이 폴더들은 React Native에서 다시 쓴다.
- 하지 마라: 테스트 이름·주석에 spec·ADR 내부 ID(`F04-…`, `P-FR-…`, `P-SCN-…`)를 쓰기. 이유: spec은 작업 뒤 `_archive`로 옮겨져 코드에서 뜻을 잃는다.
- 하지 마라: `docs/spec-harness/implementations/F04-v5-product-api/upstream/`을 고치기. 이유: 가져온 기능 spec은 읽기만 한다.
- 하지 마라: `docs/architecture.md`, `docs/conventions/`, `docs/adr/`를 고치기. 이유: 루트 문서는 모든 step이 끝난 뒤 한 번에 고친다.
- 하지 마라: 개발 서버나 백엔드 서버를 띄우거나 실제 서버로 요청을 보내기. 이유: 사용자의 로컬 데이터가 바뀐다. 브라우저 확인은 메인 에이전트가 한다.

## Acceptance Criteria

```bash
npm test -- src/pages/orders/OrderSheetPage.test.tsx src/hooks/useProducts.test.ts src/router src/mocks
npm test
npm run build
npm run lint
# expect: 1
grep -rnE "getMockProducts?\b|onBeforeMockProductRead|isNotFoundResponse" src
# expect: 1
grep -rniE "categor|카테고리" src --exclude=cart.test.ts
# expect: 1
grep -n "mocks/products" src/hooks/useProducts.ts
git diff --quiet "$(git merge-base develop HEAD)" -- src/mocks/cart.ts src/mocks/payments.ts
# expect: 1
grep -rnE "from '.*/mocks/" src/pages src/components --include='*.tsx' --include='*.ts' --exclude='*.test.tsx' --exclude='*.test.ts'
# expect: 1
grep -rnE '\b(window|document|navigator)\b' src/api src/hooks src/store src/mocks --include='*.ts' --exclude='*.test.ts'
# expect: 1
grep -rnE 'F04-|P-FR-|P-SCN-' src
```
