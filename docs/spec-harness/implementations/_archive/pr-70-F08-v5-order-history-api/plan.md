# Plan: F08-v5-order-history-api

- 상태: 확정

## Summary

- 주문 내역 목록과 주문 상세 조회를 `requestAsMember`로 서버에 보낸다. 이미 있는 응답 검사 함수를 쓰고, 화면이 쓰는 hook의 이름과 인자는 그대로 둔다.
- 취소는 이 phase가 끝날 때까지 mock으로 남는다.

## 기술 맥락

- **스택**: 이 저장소의 규칙 문서를 따른다.
- **새 의존성**: 없음
- **성능·제약**: 해당 없음
- **규모·범위**: 해당 없음
- **미해결 기술 선택**: 없음

## 원칙 점검

- **위험영역 점검**: 주문 구분과 환불 상태의 해석, 로그인이 끊긴 요청에 닿는다. `spec.md`에 미확정 마커가 없다.
- **참조 규약 위반 여부**
  - `code-structure.md`: 화면은 hook으로만 주문을 다룬다. 로그인이 필요한 요청은 `requestAsMember`로 보낸다. 고칠 화면은 아래 '복잡도·예외 기록'에 적는다.
  - `spec-constitution.md`: 금액과 환불 상태는 받은 값을 그대로 보이고 화면에서 계산하지 않는다.
  - `common-handling.md`: 적지 않은 예외는 공통 처리를 따르고 `common-handling-checks.md`에 적는다.
- **트랜잭션 경계 점검**: 해당 없음
- **시나리오 충족 점검**: `verification.md`에 적은 방법으로 시나리오를 확인할 수 있다. 브라우저 확인은 `F02-v8-cancel-api`의 구현이 끝난 뒤에 함께 한다.

## 구조 결정

| 위치 | 생기거나 바뀌는 것 |
| --- | --- |
| `src/api/orders.ts` | `getOrderHistory`·`getOrderDetail`을 더한다. 오류 코드 목록(`ORDER_ERROR_CODES`)에서 `UNAUTHORIZED`를 뺀다. `src/api/memberRequest.ts`가 그 응답을 `LoginError`로 바꾸므로 주문 거부로 오지 않는다 |
| `src/hooks/useOrders.ts` | `useOrderHistory`·`useOrderDetail`·`useCancelResultDetail`이 서버를 부른다. 취소 hook은 mock을 부르는 채로 두고, 로그인 오류(`LoginError`)로 끝난 취소를 저절로 다시 보내지 않게 한다 |
| `src/hooks/usePayments.ts` | 승인 응답을 받으면 돌고 있던 목록과 주문 상세 조회를 버리고 새로 조회한다 |
| `src/pages/orders/OrdersPage.tsx`, `OrderDetailPage.tsx`, `CancelResultPage.tsx`, `src/components/order/CancelOrderControl.tsx` | 로그인 필요 응답을 오류 화면으로 넘기던 코드를 지운다 |
| `src/test/authServer.ts` | 같은 경로라도 메서드에 따라 다르게 답할 수 있게 한다. `GET /orders`와 `POST /orders`는 경로가 같다 |
| `src/test/orders.ts` | 가짜 서버가 목록과 주문 상세에도 답한다. 결제한 주문이 목록에 보인다 |

Root Sync에서 고칠 루트 문서는 `F02-v8-cancel-api/plan.md`에 함께 적는다.

## 설계 문서 구성

- [x] `screens.md`
- [x] `data-layer.md`
- [ ] `adr.md` — 되돌리면 사고가 나는 새 결정이 없다

## Phase 구성

통합 지점이 하나라 나누지 않는다. `F02-v8-cancel-api`의 phase보다 먼저 한다.

- **`1-main`**: 목록과 주문 상세의 요청과 hook, 두 화면과 다시 연 취소 결과 화면. 이 phase 끝에 "결제한 주문이 서버의 목록과 주문 상세에 보이고, 응답 없음·로그인 끊김·없는 주문·잘못된 주소마다 정한 화면이 보인다"가 테스트로 검증된다. 이때 취소는 아직 mock이라 브라우저에서 서버의 주문을 취소할 수 없다.

## 복잡도·예외 기록

- `code-structure.md`의 '데모 단계'는 API를 연결할 때 화면 코드를 고치지 않는다고 정한다. 로그인 필요 응답을 오류 화면으로 넘기던 코드를 지우는 것은 그 문서의 예외에 없어, 사용자가 예외를 더하기로 정했다(2026-12-23). 그 코드는 서버에 연결하기 전의 임시 처리라, 남기면 로그인 화면 대신 오류 화면이 보인다. 규칙 문서는 Root Sync에서 고친다.
- 취소를 거치는 화면 테스트는 이 phase에서만 가짜 서버의 답을 mock 주문으로 만든다. 취소가 mock 주문을 바꾸기 때문이다. 이 테스트는 같은 PR에서 `F02-v8-cancel-api`가 고친다.
