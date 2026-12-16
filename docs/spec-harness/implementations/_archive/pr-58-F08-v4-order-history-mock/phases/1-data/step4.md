# Step 4 — order-history-hooks

> **헤더 문자열을 바꾸지 마라.** `## Acceptance Criteria`는 검증 스크립트가 정확히 이 문자열로 찾고,
> 코드블록은 ` ```bash ` 또는 ` ```sh `만 인정한다. 어긋나면 AC가 0개로 읽혀 검증이 실패로 처리된다.

## 목표

주문 내역 목록·주문 상세 조회 hook과, 결과를 모르는 취소의 취소 멱등 키를 기억하고 다시 보내는 취소 hook을 만들고 옛 주문 내역 타입을 지운다.

## 관련 문서

> 구현 전에 **읽을** 문서. 확인할 대상은 아래 `## 검증 대상`에 적는다.

- `docs/spec-harness/implementations/F08-v4-order-history-mock/data-layer.md` — 'hook'·'요청 규칙 지키기'·'캐시 · 오프라인'·'기기 저장'
- `docs/spec-harness/implementations/F08-v4-order-history-mock/spec.md` — P-FR-001, P-FR-003, P-FR-005, '공통 처리로 정한 상황'
- `docs/spec-harness/implementations/F08-v4-order-history-mock/screens.md` — '주문 취소'의 알림 규칙
- `src/hooks/useOrders.ts`, `src/hooks/useOrders.test.ts` — 지금 hook, `useCreateOrder`의 다시 보내기·`useMountedRef`·`RequestAbandonedError` 방식
- `src/hooks/usePayments.ts` — 승인 요청 뒤 `ordersQueryKey` 무효화
- `src/logError.ts` — console에 stack만 남기는 함수
- `docs/spec-harness/implementations/F08-v4-order-history-mock/verification.md` — 위쪽 확인 방법과 아래 검증 대상의 시나리오 전문
- `docs/spec-harness/implementations/F08-v4-order-history-mock/upstream/contract.md` — 상태값, 금액, 입력 제약, 나눠 조회하기, 오류
- `docs/conventions/common-handling.md` — '코드를 쓰다 만난 예외'
- `docs/spec-harness/implementations/F08-v4-order-history-mock/common-handling-checks.md` — 먼저 읽는다. 공통 처리를 따랐으면 여기 적는다

## 검증 대상

> 이 step이 확인하는 시나리오. 괄호에 그 시나리오가 나온 요구사항·완료 기준을 적는다.
> 시나리오로 표현되지 않는 step(순수 리팩터·마이그레이션)은 요구를 직접 적거나 "기존 동작 유지"를 쓴다.

- F08-SCN-020 승인 요청 응답 뒤 주문 조회를 무효화하고, 목록과 주문 상세는 화면을 열 때마다 새로 조회한다 (F08-FR-008)
- F08-SCN-021 취소 응답 뒤 목록과 주문 상세를 다시 부른다 (F08-FR-008)
- P-SCN-003 응답 없음·`INTERNAL_ERROR`·계약에 없는 응답이면 같은 취소 멱등 키로 3초 간격 3번 다시 보내고, 그래도 모르면 결과를 모름으로 끝나고 오류 화면으로 보내지 않는다. 다시 조회가 실패해 다시 불러오기를 거친 뒤에도 다시 누르면 같은 취소 멱등 키다. 처음 취소를 mock이 받아들인 뒤 응답만 버리는 가짜로 재시도와 다시 누름이 처음 취소의 결과를 받고 환불과 재고가 한 번만 바뀐다. 계약 밖 응답은 `console.error`에 stack만 넘긴다 (P-FR-003, P-FR-005, P-FR-006)
- P-SCN-006 계약에 없는 목록·주문 상세 응답은 그 밖으로 끝나고 다시 부르지 않는다 (P-FR-003)
- P-SCN-012 같은 탭에서 회원이 바뀌면 앞 회원의 주문이 조회되지 않고, 앞 회원이 보낸 취소의 결과를 화면이 알릴지 가를 수 있다 (P-FR-001)
- P-SCN-005 응답 전에 `cancel`을 같은 순간 두 번 부르면 mock 취소가 한 번만 불리고, 두 번째 호출은 보내지 않았음을 뜻하는 값을 돌려준다. 목록에서 주문 A를 보내는 중 주문 B의 `cancel`도 같다. 화면 쪽은 `2-screens`가 확인한다 (P-FR-006)
- P-SCN-013 성공이나 지우는 거절을 받으면 그 주문의 취소 멱등 키를 지우고 다시 조회하며, 다시 누르면 새 취소 멱등 키로 보낸다(`CANCEL_IDEMPOTENCY_KEY_CONFLICT` 뒤 포함) (P-FR-005)
- P-SCN-002 목록·주문 상세가 응답 없음·`INTERNAL_ERROR`면 3초 간격 3번 다시 부른다. 화면 쪽은 `2-screens`가 확인한다 (P-FR-006)

## 구현 지시

> 인터페이스와 핵심 제약 위주로 적고 내부 구현은 고정하지 않는다.

1. 위 검증 대상을 테스트로 먼저 옮긴다. (`src/hooks/useOrders.test.ts`) 3초 간격은 가짜 시계로 넘긴다.
2. `useOrders`를 `useOrderHistory`로 바꾸고 `useOrderDetail(orderId)`를 더한다. query key와 다시 부르기는 `data-layer.md` 'hook'대로다.
3. `useCancelOrder`를 `data-layer.md` 'hook'·'요청 규칙 지키기'대로 다시 만든다. `cancel(orderId)`는 기억한 키가 있으면 그 키를, 없으면 `uuid`로 새 키를 쓰고 보낼 때 기억한다. 보내는 중인지는 ref로 따져 한 번에 한 취소만 보낸다. 끝나면 결과와 상관없이 `ordersQueryKey(email)`를 무효화한다. 결과는 promise로 돌려주어 화면이 떠나도 알릴 수 있게 하고, 보낸 회원이 지금 회원과 다른지 화면이 알 수 있게 한다.
4. 취소의 계약 밖 응답은 `logError`로 stack만 남긴다.
5. 옛 타입(`OrderStatus`, `OrderPaymentStatus`, `OrderSummary`, `OrderList`, `CancelOrderResult`)과 `cancelOrder`를 지운다. `OrdersPage`는 빌드와 테스트가 통과할 만큼만 맞춘다.
6. 설계에 없는 예외를 만나면 `common-handling.md` '코드를 쓰다 만난 예외' 표 순서대로 처리한다. `blocked`로 멈출지는 그 표가 정하고, 공통 처리를 따른 것만 `common-handling-checks.md`에 적는다.

## 주의사항

- 하지 마라: 취소 멱등 키를 store나 브라우저 저장소에 두기. 이유: 페이지가 떠 있는 동안만 hook의 ref에 기억하기로 했다(`data-layer.md` '기기 저장').
- 하지 마라: 다시 조회가 실패하거나 화면 상태가 바뀔 때 기억한 키를 지우기. 이유: 성공이나 지우는 거절을 받을 때만 지운다(P-FR-005).
- 하지 마라: 취소 오류를 `console.error(error)`로 통째로 찍기. 이유: 서버를 붙이면 오류 객체에 access token이 들어 있다.
- 하지 마라: 테스트 이름·주석에 spec 내부 ID(`F08-…`, `P-FR-…`, `P-SCN-…`)를 쓰기. 이유: spec은 작업 뒤 `_archive`로 옮겨져 코드에서 뜻을 잃는다.
- 하지 마라: `docs/spec-harness/implementations/F08-v4-order-history-mock/upstream/`을 고치기. 이유: 가져온 기능 spec은 읽기만 한다.
- 하지 마라: 계약에 없는 값을 가까운 값으로 짐작해 바꾸기. 이유: 서버가 계약에 있는 값만 보내리라 믿지 않는다(P-FR-003).

## Acceptance Criteria

```bash
npm test -- src/hooks/useOrders.test.ts
npm test
npm run build
npm run lint
# expect: 1
grep -qE "export (type|interface|const|function|async function) (OrderStatus|OrderPaymentStatus|OrderSummary|OrderList|CancelOrderResult|cancelOrder)[ (<=]" src/api/orders.ts
# expect: 1
grep -q "export function useOrders(" src/hooks/useOrders.ts
```
