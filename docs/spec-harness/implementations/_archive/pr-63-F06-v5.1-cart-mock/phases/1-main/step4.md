# Step 4 — product-detail-add

> **헤더 문자열을 바꾸지 마라.** `## Acceptance Criteria`는 검증 스크립트가 정확히 이 문자열로 찾고,
> 코드블록은 ` ```bash ` 또는 ` ```sh `만 인정한다. 어긋나면 AC가 0개로 읽혀 검증이 실패로 처리된다.

## 목표

상품 상세에서 장바구니에 담는다. 담기의 결과를 상황마다 보이고, 품절로 보이는 상품이거나 앞 요청이 남아 있는 동안에는 담기를 막는다.

## 관련 문서

> 구현 전에 **읽을** 문서. 확인할 대상은 아래 `## 검증 대상`에 적는다.

- `docs/spec-harness/implementations/F06-v5.1-cart-mock/common-handling-checks.md` — 먼저 읽는다. 공통 처리를 따를 때마다 여기 적는다
- `docs/spec-harness/implementations/F06-v5.1-cart-mock/screens.md` — '상품 상세의 담기', '화면별 상태', '계약 오류 → 화면 반응'
- `docs/spec-harness/implementations/F06-v5.1-cart-mock/data-layer.md` — '응답 분류'(정본), '요청 규칙 지키기', '캐시 · 오프라인', 'mock'의 로그인 확인
- `docs/spec-harness/implementations/F06-v5.1-cart-mock/spec.md` — '정상 흐름', P-FR-005~007, P-FR-009, P-FR-010, '공통 처리로 정한 상황', Edge Cases
- `docs/spec-harness/implementations/F06-v5.1-cart-mock/plan.md` — '구조 결정', '계약이 바뀌면 고칠 곳'
- `docs/spec-harness/implementations/F06-v5.1-cart-mock/verification.md`와 `docs/spec-harness/implementations/F06-v5.1-cart-mock/upstream/scenarios.md` — 아래 검증 대상 시나리오 전문
- `src/hooks/useCart.ts`, `src/components/cart/`, `src/pages/cart/CartPage.tsx` — 앞 step이 만든 hook과 화면
- `src/hooks/useProducts.ts`, `src/hooks/useProducts.test.ts` — 상품 상세 조회
- `src/pages/products/ProductDetailPage.tsx`, `src/pages/products/ProductDetailPage.test.tsx` — 고른 수량, 로그인으로 보내고 돌아오는 방식
- `src/components/payment/ActionNoticeAlert.tsx`, `src/components/ui/Button.tsx`
- `docs/conventions/common-handling.md` — 유형 표와 '코드를 쓰다 만난 예외'
- `docs/conventions/code-structure.md` — 레이어, 상태 관리, '데모 단계'
- `docs/conventions/spec-constitution.md` — 서버 상태값 해석, 금전 안전, 비밀 값

## 검증 대상

> 이 step이 확인하는 시나리오. 괄호에 그 시나리오가 나온 요구사항·완료 기준을 적는다.

- F06-SCN-016 담기의 응답 뒤 헤더의 수 (F06-FR-009, F06-SC-004)
- F06-SCN-017 로그인하지 않은 담기가 `UNAUTHORIZED`로 끝난다 (F06-FR-010)
- F06-SCN-018 로그인하지 않고 담기를 누름 (F06-FR-010)
- F06-SCN-019 고를 수 있는 수량 (F06-FR-012, F06-SC-005)
- F06-SCN-021 담기의 결과를 모르면 다시 조회한 장바구니가 보이고 담기가 다시 나가지 않는다 (F06-FR-001)
- F06-SCN-025 담기의 `INVALID_REQUEST` (F06-FR-001)
- F06-SCN-026 담기가 범위 밖이라는 거부를 받으면 범위와 지금 장바구니 수량이 보인다. 앞서 받은 장바구니가 있어도 다시 조회가 실패하면 범위만 보인다 (F06-FR-001, F06-SC-005)
- F06-SCN-027 품절·판매하지 않는 상품 (F06-FR-002, F06-SC-005)
- F06-SCN-028 가득 찬 장바구니 (F06-FR-003, F06-SC-005)
- P-SCN-003 장바구니에서 수량 변경의 응답을 기다리는 동안과 응답 뒤 다시 조회를 기다리는 동안 모두, 상품 상세로 가면 담기가 막혀 있다 (P-FR-005)
- P-SCN-004 담기보다 먼저 나간 조회의 늦은 답이 다시 조회가 끝나기 전에 와도 헤더의 수는 응답의 수이고, 그 다시 조회가 실패해도 남는다. 결제 뒤 다시 로그인하는 부분은 `cart-order-flow` step이 확인한다 (P-FR-006)
- P-SCN-005 장바구니 조회가 계속 실패해도 다른 화면을 쓸 수 있고, 담기가 성공하면 응답의 수가 보인다 (P-FR-006)
- P-SCN-007 품절로 보이는 상품과 줄어든 재고. 5개를 고른 뒤 재고가 3이 되어 3으로 줄면 −를 눌러 2가 되고, 재고가 다시 늘어도 5로 돌아가지 않는다 (P-FR-007)
- P-SCN-010 담기가 계약에 없는 응답을 받음 (P-FR-009)
- P-SCN-013 담기를 연달아 누르거나 담는 동안 다른 상품의 상세로 감. 담았다는 안내가 보인 뒤에도 다시 조회가 끝나기 전에는 막혀 있다 (P-FR-010)
- P-SCN-017 응답 전에 떠나거나 로그아웃하거나 다른 상품으로 옮김. 담기 결과가 보이는 채로 로그아웃하면 결과가 사라짐 (P-FR-010)
- P-SCN-021 담기 성공 안내와 링크, 로그인 뒤 복귀 (F06-FR-001, F06-FR-010)
- P-SCN-023 담기의 응답이 장바구니 화면의 새 조회보다 먼저 옴 (P-FR-005)
- P-SCN-020 빌드·lint·전체 테스트

## 구현 지시

> 인터페이스와 핵심 제약 위주로 적고 내부 구현은 고정하지 않는다.

1. 위 검증 대상을 테스트로 먼저 옮긴다. hook은 `src/hooks/useCart.test.ts`와 `src/hooks/useProducts.test.ts`, 화면은 `src/pages/products/ProductDetailPage.test.tsx`, 앱 라우터가 필요한 것은 `src/router/index.test.tsx`에 둔다. 테스트는 대상 파일 옆 `*.test.ts(x)`에 두고 `src/test/render.tsx`의 도우미로 그린다. 앱 테스트는 `src/router/index.test.tsx`의 방식(앱의 `routes`, `StrictMode`, 새 QueryClient)을 쓴다. 시간은 fake timer로 흘리고, 요청은 mock 함수가 불린 횟수와 인자로 확인한다.
2. `src/hooks/useCart.ts`에 담기를 더한다. 앞 step의 응답 뒤 순서와 남은 요청 규칙을 그대로 쓴다. 담기의 결과는 다시 조회를 기다리지 않고 알리되, 다시 조회가 끝날 때까지 남은 요청으로 본다. 로그인하지 않은 호출은 mock을 부르지 않고 `UNAUTHORIZED`로 거절한다. 오프라인이어도 미루지 않으며, 오프라인에서 보낸 뒤 연결이 돌아와도 mock이 다시 불리지 않는지 테스트한다.
3. `src/hooks/useProducts.ts`의 상품 상세 조회 결과에 품절로 보이는지를 더한다. 지금 상품 mock에서는 판매 상태가 `SOLD_OUT`이거나 재고 수량이 0인 것이고, 재고 정보가 없으면 0으로 본다.
4. `src/components/cart/`에 상품 상세의 담기를 만들고 `ProductDetailPage.tsx`에서 주문하기와 나란히 둔다. 결과 안내, 화면 이동, toast는 지금 회원과 상품이 담기를 보낸 때와 같고 이 화면이 남아 있을 때만 한다. 로그아웃하거나 회원이나 상품이 바뀌면 보인 결과도 지운다.
5. 수량이 범위 밖이라는 거부의 안내에는 다시 조회가 끝난 뒤 지금 장바구니 수량을 덧붙인다. 조회가 실패하면 덧붙이지 않는다.
6. `ProductDetailPage.tsx`의 고른 수량을 다시 조회한 재고 수량으로 줄이되 1보다 작아지지 않게 한다. 그 뒤로는 줄인 값이 고른 수량이므로 −, +, 담기, 주문하기가 그 값을 쓰고, 재고가 다시 늘어도 되돌리지 않는다. 주문하기의 그 밖의 동작은 바꾸지 않는다.

## 주의사항

- 하지 마라: 화면에서 `product.status`나 재고 수량으로 품절을 판단하기. 이유: 계약의 상품 상세에는 판매 상태가 없어, 상품 API를 연결할 때 `useProducts.ts` 한 곳만 고치게 한다.
- 하지 마라: 담기를 저절로 다시 보내기. 이유: 다시 온 담기는 새 담기로 처리되어 수량이 두 번 더해진다(`upstream/contract.md` '요청 규칙').
- 하지 마라: 주문하기를 품절이라고 막기. 이유: 상품 구현 spec이 맡는다(`spec.md` '다른 구현 spec이 맡는 것').
- 하지 마라: 담았는지 모른다는 안내를 방문 기록에 싣기. 이유: 장바구니를 새로고침할 때마다 다시 보인다(`screens.md`).
- 하지 마라: 화면 component(테스트 파일 제외)에서 `src/mocks/`를 가져오기. 이유: 서버를 연결할 때 hook 안만 바꾸기로 했다(`code-structure.md` '데모 단계').
- 하지 마라: 테스트 이름·주석에 spec 내부 ID(`P-FR-…`, `P-SCN-…`, `F01-…`, `F06-…`, `F07-…`)를 쓰기. 이유: spec은 작업 뒤 `_archive`로 옮겨져 코드에서 뜻을 잃는다.
- 하지 마라: `plan.md` '구조 결정'에 없는 파일(테스트 파일, `src/test/`의 도우미, `common-handling-checks.md` 제외)을 고치기. 꼭 고쳐야 하면 `blocked`로 멈춘다. 이유: 설계에서 검사하지 않은 변경이다.
- 하지 마라: 설계에 없는 예외를 임의로 처리하기. 이유: `common-handling.md` '코드를 쓰다 만난 예외' 표가 처리와 멈출 조건을 정한다. 공통 처리를 따른 것만 `common-handling-checks.md`에 적는다.

## Acceptance Criteria

```bash
npm run build
npm run lint
npm test
```
