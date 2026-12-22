# Plan: F02-v8-cancel-result-mock

- 상태: 확정 전. F02-v8 계약 형태로 설계했다

## Summary

- 취소가 받아들여지면 취소 결과 화면(`/orders/<주문 번호>/cancel-result`)에서 환불 금액·상태·안내를 보인다. 방금 받은 응답은 한 번만 보이고, 다시 열면 주문 상세를 조회한 값을 보인다.
- 결과를 모르는 취소의 취소 멱등 키를 `localStorage`에 기록해, 화면을 옮기거나 새로고침하거나 다른 탭에서 눌러도 같은 키로 보낸다.

## 기술 맥락

- **스택**: 이 저장소의 규칙 문서를 따른다.
- **새 의존성**: 없음
- **성능·제약**: 해당 없음
- **규모·범위**: 취소는 품목을 고르지 않는 전부 취소만 보낸다. 취소 mock과 취소의 요청·응답 타입은 고치지 않는다.
- **미해결 기술 선택**: 없음

## 원칙 점검

- **위험영역 점검**: 결제(환불 요청·환불 금액)와 서버 상태값 해석(환불 상태, 오류 코드)에 닿는다. `spec.md`에 미확정 마커가 없다.
- **참조 규약 위반 여부**
  - `code-structure.md`: 화면은 hook으로만 데이터를 받는다. 새 store는 `window`·`document`를 쓰지 않는다. `localStorage`를 store 두 파일에서만 쓴다는 규칙은 `adr.md`의 결정으로 세 파일로 바꾼다. 사용자가 이 변경을 골랐다.
  - `spec-constitution.md`: 환불 금액은 받은 값만 보인다. 취소 결과 화면은 취소를 보내지 않아 새로고침·뒤로 가기에 요청이 나가지 않는다. 결과를 모르는 취소는 성공이나 실패로 단정하지 않는다.
  - `common-handling.md`: 공통 처리는 `spec.md`의 표를 따르고, 적지 않은 예외는 `common-handling-checks.md`에 적는다.
- **트랜잭션 경계 점검**: 해당 없음. 서버를 부르지 않는다.
- **시나리오 충족 점검**: `verification.md`의 시나리오를 적은 방법으로 확인할 수 있다. 응답만 잃은 취소는 mock을 실제로 부르고 응답을 버리는 가짜 함수로, 새로고침은 화면과 QueryClient를 새로 만들어, 다른 탭은 hook을 따로 두 번 띄워 흉내 낸다. 두 탭이 같은 순간에 처음 누르는 것은 흉내 내지 않고, 키가 다른 두 취소를 함께 보내는 mock 테스트로 확인한다. 두 탭의 키가 다를 때 기록이 따로 남는지는 hook 테스트에서 기록을 잠시 빼 다른 키를 만들어 확인한다. mock은 새로고침하면 처음 상태로 돌아가므로 새로고침 뒤의 같은 키는 브라우저가 아니라 테스트로 확인한다.

## 구조 결정

| 위치 | 생기거나 바뀌는 것 |
| --- | --- |
| `src/store/cancelKeyStore.ts` (새) | 결과를 모르는 취소의 취소 멱등 키 기록 |
| `src/hooks/useOrders.ts` | `useCancelOrder`가 결과를 모르는 앞 취소의 키를 다시 쓰고, 결과를 알면 지운다. 취소 결과 화면이 쓰는 조회 hook을 더한다 |
| `src/pages/orders/CancelResultPage.tsx` (새), `src/router/index.tsx` | 취소 결과 화면과 경로 |
| `src/components/order/cancelResult.ts` (새) | 취소 결과 화면의 주소와 state 읽기 |
| `src/components/order/useShowCancelResult.ts` (새) | 취소가 받아들여졌을 때 결과 화면으로 가거나 toast를 띄운다. 페이지가 부르고, 그 페이지가 취소를 누를 때의 주소로 계속 떠 있었는지에 따라 둘 중 하나를 고른다 |
| `src/api/orders.ts`, `src/api/orders.test.ts` | 취소의 거부 `code` 목록에 계약 오류 표에 있는 운영자 API의 오류 셋을 더한다 |
| `src/mocks/orders.test.ts`, `src/mocks/payments.test.ts` | 남의 결제 전·취소된 주문의 취소와, 전부 취소한 주문의 결제 시작을 거부하는 테스트를 더한다 |
| `src/components/order/CancelOrderControl.tsx`, `OrdersPage.tsx`, `OrderDetailPage.tsx` | 성공 toast 대신 페이지가 준 함수를 부른다 |
| `src/components/order/orderIdParam.ts` (새), `orderHistoryFormat.ts` | 주문 상세와 취소 결과 화면이 함께 쓰는 주소의 주문 번호 읽기와 환불 상태 이름을 옮긴다 |

페이지가 떠 있는지를 `CancelOrderControl`이 아니라 페이지에서 보는 까닭은, 다시 조회한 주문이 전부 취소로 바뀌면 페이지가 떠 있어도 이 component가 먼저 사라지기 때문이다.

Root Sync에서 고칠 루트 문서는 `docs/architecture.md`(상태 관리 표의 취소 멱등 키와 방문 기록의 state로 넘기는 취소 응답, 라우팅 표, `localStorage` 접근), `docs/conventions/code-structure.md`(`localStorage` 접근 규칙), 새 ADR과 대체되는 ADR의 Status다. `adr.md`의 결정은 `localStorage` 접근 파일과 취소 멱등 키 기록(담는 것과 지우는 조건)을 ADR 두 파일로 나눠 옮긴다.

## 설계 문서 구성

- [x] `screens.md`
- [x] `data-layer.md`
- [x] `adr.md`

## Phase 구성

통합 지점이 하나라 나누지 않는다.

- **`1-main`**: 취소 멱등 키 기록, 취소 결과 화면, 취소 뒤의 이동. 이 phase 끝에 "목록과 주문 상세에서 취소하면 결과 화면이 보이고, 뒤로·앞으로·새로고침에도 취소가 다시 나가지 않으며, 결과를 모르는 취소는 새로고침 뒤에도 같은 키로 나간다"가 검증된다. `verification.md`의 브라우저 확인(1280px·375px)은 모든 step이 끝난 뒤 Root Sync 전에 메인 에이전트가 한다.

## 복잡도·예외 기록

- P-FR-007(적지 않은 예외는 공통 처리를 따른다)은 작업 규칙이라 시나리오가 없다. step 문서의 지시로 지킨다.
