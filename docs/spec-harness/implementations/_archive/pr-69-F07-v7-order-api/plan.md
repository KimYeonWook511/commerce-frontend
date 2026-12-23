# Plan: F07-v7-order-api

- 상태: 확정

## Summary

- 주문 생성·진행 중인 주문 조회·기존 주문 포기를 `requestAsMember`로 서버에 보낸다. 응답 검사와 실패 분류는 `src/api/orders.ts`에 모으고, 화면이 쓰는 hook의 이름과 반환값은 그대로 둔다.
- 주문 내역·상세·취소는 mock으로 남긴다.

## 기술 맥락

- **스택**: 이 저장소의 규칙 문서를 따른다.
- **새 의존성**: 없음
- **성능·제약**: 해당 없음
- **규모·범위**: 해당 없음
- **미해결 기술 선택**: 없음

## 원칙 점검

- **위험영역 점검**: 주문 금액, 주문 상태와 오류 코드의 해석, 로그인이 끊긴 요청에 닿는다. `spec.md`에 미확정 마커가 없다.
- **참조 규약 위반 여부**
  - `code-structure.md`: 화면은 hook으로만 주문을 다룬다. 로그인이 필요한 요청은 `requestAsMember`로 보낸다. 고칠 화면은 아래 '복잡도·예외 기록'에 적는다.
  - `spec-constitution.md`: 결제 금액은 결제 시작 응답의 것을 쓴다. 주문서의 합계는 서버가 준 가격으로 셈한 본 금액이고, 서버의 합계와 다르면 거부된다.
  - `common-handling.md`: 적지 않은 예외는 공통 처리를 따르고 `common-handling-checks.md`에 적는다.
- **트랜잭션 경계 점검**: 해당 없음
- **시나리오 충족 점검**: `verification.md`에 적은 방법으로 시나리오를 확인할 수 있다. 결제까지 이어지는 브라우저 확인은 `F01-v5-payment-api`의 구현이 끝난 뒤에 함께 한다.

## 구조 결정

| 위치 | 생기거나 바뀌는 것 |
| --- | --- |
| `src/api/memberRequest.ts` (새) | 로그인이 필요한 요청을 보내고 응답 껍데기를 검사해 `data`를 돌려준다. 받은 오류를 `data-layer.md`의 '오류'대로 바꿔 던진다. 주문과 결제가 함께 쓴다 |
| `src/api/client.ts` | `requestAsMember`가 보내기 직전마다 확인하는 함수를 선택 인자로 받는다. 요청한 화면이 사라졌으면 보내지 않는다 |
| `src/api/errors.ts` | 응답을 받지 못했다는 오류(`NoResponseError`)와, 요청한 화면이 사라져 보내지 않았다는 오류(`RequestAbandonedError`)를 더한다 |
| `src/api/orders.ts` | `createOrder`·`getInProgressOrder`·`abandonOrder` |
| `src/hooks/useOrders.ts` | `useCreateOrder`·`useInProgressOrder`·`useAbandonOrder`가 서버를 부른다. `useMockOrderOptions`를 지운다. 내역·상세·취소 hook은 그대로다 |
| `src/pages/orders/OrderSheetPage.tsx` | mock 설정을 쓰는 줄과, 로그인 필요 응답을 오류 화면으로 넘기는 코드를 지운다. 되살아난 화면이면 내용을 새로 그린다 |
| `src/components/layout/useRestoreCount.ts` (새) | 브라우저가 화면을 되살린 횟수. `CancelResultPage.tsx`에 있던 것을 옮겨 함께 쓴다 |
| `src/components/order/MockOrderSettings.tsx` | 지운다 |
| `src/mocks/orders.ts` | mock 설정(결제 기한·주문 결과)을 지운다. 주문 생성·진행 중인 주문·포기의 mock 함수는 결제 mock이 아직 쓰므로, 결제를 연결하는 `F01-v5-payment-api`의 phase가 같은 PR에서 지운다 |
| `src/test/orders.ts` (새) | 가짜 서버(`src/test/authServer.ts`)로 온 주문 요청 셋에 계약의 모양으로 답하는 도우미. 이 phase에서는 답을 주문 mock 함수로 만들어, 결제 mock을 함께 쓰는 화면 테스트가 계속 동작한다 |

Root Sync에서 고칠 루트 문서는 `F01-v5-payment-api/plan.md`에 함께 적는다.

## 설계 문서 구성

- [x] `screens.md`
- [x] `data-layer.md`
- [ ] `adr.md` — 되돌리면 사고가 나는 새 결정이 없다. 회원 확인과 다시 보내기는 이미 있는 ADR을 따른다

## Phase 구성

통합 지점이 하나라 나누지 않는다.

- **`1-main`**: 주문 요청과 hook, 주문서와 결제 화면의 주문 조회. 이 phase 끝에 "주문서가 서버의 진행 중인 주문을 보이고, 결제하기를 누르면 서버에 주문이 하나 만들어지며, 거부·응답 없음·로그인 끊김마다 정한 화면이 보인다"가 테스트로 검증된다. 이때 결제는 아직 mock이라 브라우저에서 결제창까지 이어지지 않는다.

## 복잡도·예외 기록

- `code-structure.md`의 '데모 단계'는 API를 연결할 때 화면 코드를 고치지 않는다고 정한다. 주문서를 고치는 이유는 이렇다.
  - mock 설정을 쓰는 줄을 지우는 것: 그 문서의 예외에 있다.
  - 로그인 필요 응답을 오류 화면으로 넘기던 코드를 지우는 것: 예외에 없다. 서버에 연결하기 전의 임시 처리라 남기면 로그인 화면 대신 오류 화면이 보인다.
  - 되살아난 화면을 새로 그리는 것: 예외에 없다. mock 결제창은 페이지를 떠나지 않아 되살아날 일이 없었다.
- 이 phase가 끝나면 화면은 쓰지 않지만 결제 mock이 쓰는 주문 mock 함수가 남는다. 지금 지우면 결제 화면이 깨지므로 같은 PR의 다음 phase가 지운다.
