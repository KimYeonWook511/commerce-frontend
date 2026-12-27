# Plan: F06-v6-cart-api

- 상태: 확정

## Summary

- 장바구니의 조회·담기·수량 변경·삭제를 `requestAsMember`로 서버에 보낸다. 응답 검사, 화면, 헤더의 수를 바꾸는 규칙은 이미 있는 것을 그대로 쓴다.
- 로그인 필요 응답의 임시 처리(오류 화면)를 지우고 로그인 화면으로 보낸다.
- `src/mocks/`를 지우고, 테스트는 가짜 서버로 나간 요청을 본다.

## 기술 맥락

- **스택**: 이 저장소의 규칙 문서를 따른다.
- **새 의존성**: 없음
- **성능·제약**: 해당 없음
- **규모·범위**: 해당 없음
- **미해결 기술 선택**: 없음

## 원칙 점검

- **위험영역 점검**: 로그인이 끊긴 요청과 서버 오류 코드의 해석에 닿는다. `spec.md`에 미확정 표시가 없다.
- **참조 규약 위반 여부**
  - `code-structure.md`: 화면은 hook으로만 장바구니를 다룬다. 로그인이 필요한 요청은 `requestAsMember`로 보내고, 다시 보내도 되는 근거를 `data-layer.md`에 적는다.
  - `spec-constitution.md`: 합계는 화면에 보이기만 하고, 주문에 싣는 금액은 지금 주문서의 방식 그대로다. 이 작업은 결제 요청을 바꾸지 않는다.
  - `common-handling.md`: 적지 않은 예외는 공통 처리를 따르고 `common-handling-checks.md`에 적는다. 유형과 다르게 하는 곳은 둘이다. 결과를 모르는 수량 변경·삭제의 버튼을 다시 열고, 로그인을 확인하지 못한 조회를 다시 부르지 않는다. 이유는 `spec.md`의 Clarifications에 있다.
- **트랜잭션 경계 점검**: 해당 없음
- **시나리오 충족 점검**: `verification.md`에 적은 방법으로 시나리오를 확인할 수 있다.

## 구조 결정

| 위치 | 생기거나 바뀌는 것 |
| --- | --- |
| `src/api/cart.ts` | `getCart`·`addCartItem`·`changeCartItemQuantity`·`removeCartItems`를 더한다. 로그인 필요 응답은 `memberRequest.ts`가 `LoginError`로 바꾸므로 계약 오류 목록과 실패 분류에서 `UNAUTHORIZED`를 뺀다. `CartError`의 메시지에 `code`를 넣지 않는다 |
| `src/hooks/useCart.ts` | mock 대신 위 함수를 부른다. 요청에는 회원 번호를 싣고 query key는 지금처럼 이메일을 쓴다 |
| `src/components/cart/useCartAddition.ts` | 로그인이 끝나 담지 못했으면 로그인 화면으로 보낸다. 지금은 회원이 없어지면 담기를 더는 추적하지 않아 이 결과를 받지 못한다. 결과를 버리는 조건을 `screens.md`의 '담기의 결과를 보이는 조건'대로 바꾼다. 오류를 던지던 임시 처리를 지운다 |
| `src/pages/cart/CartPage.tsx` | 로그인 필요 응답에 오류를 던지던 임시 처리를 지운다 |
| `src/components/cart/AddToCartButton.tsx` | 더블클릭의 두 번째 클릭을 삭제 버튼처럼 `firstClickOnly`로 버린다 |
| `src/mocks/` | 폴더를 지운다 |
| `src/test/` | 장바구니에 답하는 가짜 서버를 더한다. 여러 테스트가 쓰는 상품 데이터를 여기로 옮긴다 |

가짜 서버는 회원마다 장바구니를 기억해 조회·담기·수량 변경·삭제에 답한다. 답에 싣는 가격·줄 금액·살 수 있는지·재고 수량은 상품 데이터의 지금 값으로 채운다. 요청을 거부할지는 판정하지 않고, 거부와 응답 없음은 테스트가 정한다. 거부 판정이 맞는지는 서버 쪽에서 확인한다. 웹 테스트가 흉내 낸 판정을 확인해도 의미가 없다.

Root Sync에서 고칠 루트 문서는 아래다.

- `docs/architecture.md`: 폴더 구조의 `api/`·`mocks/`·`test/`, 레이어 역할의 `mocks/`, 결제한 상품을 장바구니에서 빼는 것에 대한 설명
- `docs/conventions/code-structure.md`: '데모 단계' 절을 지울지 남길지 사용자에게 묻는다. '플랫폼 독립 레이어' 절과 '테스트' 절의 `src/mocks/` 언급도 그 답에 맞춘다

## 설계 문서 구성

- [x] `screens.md`
- [x] `data-layer.md`
- [ ] `adr.md` — 새로 기록할 결정이 없다. 회원 번호로 보내기, 헤더의 수, 테스트 방식은 이미 있는 ADR을 따른다

## Phase 구성

통합 지점이 하나라 나누지 않는다.

- **`1-main`**: 장바구니 요청과 hook, 로그인이 끝났을 때의 화면, mock 삭제. 이 phase 끝에 "담기·수량 변경·삭제가 서버로 한 번씩 나가고, 다시 조회한 장바구니와 헤더의 수가 보이며, `src/mocks/`가 없다"가 검증된다.

## 복잡도·예외 기록

해당 없음
