# Plan: F06-v5.1-cart-mock

- 상태: 확정. F06-v5.1 계약에 맞춰 설계했다

## Summary

- 회원마다 나뉜 장바구니 mock을 만들고, 상품 상세의 담기, 헤더의 수, 장바구니 화면을 hook으로 mock에 연결한다.
- 장바구니에서 고른 상품은 지금 있는 주문서를 주문 경로 `CART`로 연다. 결제 mock이 결제 시도를 완료로 바꿀 때 그 주문의 상품을 장바구니에서 뺀다.

## 기술 맥락

- **스택**: 이 저장소의 규칙 문서를 따른다.
- **새 의존성**: 없음
- **성능·제약**: 해당 없음
- **규모·범위**: 장바구니 한 개에 상품 20개 안팎. 화면을 나눠 보이지 않는다.
- **미해결 기술 선택**: 없음

## 원칙 점검

- **위험영역 점검**: 결제(완료 때 장바구니에서 빼기, 주문서에 싣는 상품·수량)와 서버 상태값 해석에 닿는다. `spec.md`에 미확정 마커가 없다.
- **참조 규약 위반 여부**: 위반 없음.
  - `code-structure.md`: 화면은 hook으로만 장바구니를 받는다. mock은 `src/mocks/`에 두고 `src/api/`의 타입을 쓴다. 고른 상태는 화면의 state이고 store나 브라우저 저장소에 두지 않는다.
  - `spec-constitution.md`: 합계는 보이기만 하고 결제 금액으로 보내지 않는다. 본 금액은 지금처럼 주문서가 상품을 다시 조회해 정한다.
  - `common-handling.md`: 담기·수량 변경·삭제는 계약이 다시 보내도 된다고 정하지 않았으므로 다시 보내지 않고 조회로 확인한다. `common-handling.md` 유형 표의 처리와 다른 것은 수량 변경·삭제의 버튼을 다시 여는 것뿐이며, 이는 사용자가 정했다(`spec.md` Edge Cases).
- **시나리오 충족 점검**: `verification.md`의 시나리오를 mock 테스트, hook 테스트, 화면 테스트, 앱 테스트, 브라우저로 확인할 수 있다.

## 구조 결정

| 위치 | 바뀌는 것 |
| --- | --- |
| `src/api/cart.ts` | 새 파일. 요청·응답 타입, 요청별 계약 오류 `code`, `CartError`, 오류 분류, 응답 검사 |
| `src/api/errors.ts` | `MalformedResponseError`를 이리 옮겨 결제·주문·장바구니가 함께 쓴다. `src/api/payments.ts`와 `src/hooks/useOrders.ts`의 것은 지운다 |
| `src/mocks/products.ts` | 테스트용으로 상품을 더하는 함수를 둔다 |
| `src/mocks/cart.ts` | 새 파일. 회원별 장바구니, 조회·담기·수량 변경·삭제, 주문한 상품 빼기, 테스트용 되돌리기와 채우기 |
| `src/mocks/payments.ts` | 결제 시도를 완료로 바꾸는 곳에서 주문 경로가 `CART`면 장바구니 mock에서 뺀다 |
| `src/hooks/useCart.ts` | 새 파일. 장바구니 조회, 헤더의 수, 담기, 수량 변경·삭제 |
| `src/hooks/useProducts.ts` | 상품 상세의 조회 결과에 품절로 보이는지를 더한다 |
| `src/hooks/usePayments.ts` | 결제 상태가 완료가 되면 장바구니를 한 번 다시 조회한다 |
| `src/components/cart/` | 새 폴더. 장바구니 주소, 상품 상세의 담기, 장바구니의 상품 한 줄 |
| `src/pages/cart/CartPage.tsx` | 새 파일. 장바구니 화면 |
| `src/components/layout/Header.tsx` | 장바구니 버튼을 링크로 바꾸고 수를 보인다 |
| `src/pages/products/ProductDetailPage.tsx` | 담기를 더하고, 고른 수량이 다시 조회한 재고를 넘지 않게 한다 |
| `src/pages/orders/OrderSheetPage.tsx` | 장바구니에서 연 주문서의 상품 거부 안내에 장바구니 링크를 둔다 |
| `src/router/index.tsx` | `/cart`를 로그인 필요 경로에 더한다 |

의존 방향은 `mocks/payments.ts` → `mocks/cart.ts` → `mocks/orders.ts`·`mocks/products.ts`다. 주문·상품 mock은 장바구니 mock을 알지 못한다.

## 설계 문서 구성

- [x] `screens.md`: 화면 흐름, 화면별 상태, 오류별 반응
- [x] `data-layer.md`: 응답 분류, 요청 규칙, 다시 조회, mock
- [ ] `adr.md`: 기록할 새 결정이 없다. 다시 보내지 않는 것은 계약과 `common-handling.md`를, mock 장바구니를 메모리에 두는 것은 `code-structure.md`를 따른 것이다

## Phase 구성

통합 지점이 한 번이라 나누지 않는다.

- **`1-main`**: mock, hook, 화면, 테스트. 이 phase가 끝나면 "담기 → 장바구니 → 주문서 → 결제 완료 → 장바구니에서 빠짐이 앱 테스트와 브라우저로 검증되고, 지금 있는 테스트가 그대로 통과한다".

## 계약이 바뀌면 고칠 곳

| 바뀌는 것 | 고칠 곳 |
| --- | --- |
| 장바구니 API의 주소나 필드 | `src/api/cart.ts`, `src/mocks/cart.ts` |
| 상품 API를 연결할 때의 상품 상세 응답(계약은 판매 상태 대신 `soldOut`을 준다) | `src/hooks/useProducts.ts`에서 품절로 보이는지를 구하는 곳 |
| '살 수 있는지' 값이나 오류 코드 | `src/api/cart.ts`, `src/mocks/cart.ts`, `screens.md`의 표, 화면의 문구 |

## 복잡도·예외 기록

- 해당 없음
