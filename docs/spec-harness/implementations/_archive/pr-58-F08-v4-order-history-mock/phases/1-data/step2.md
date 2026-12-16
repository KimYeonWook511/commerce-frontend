# Step 2 — order-history-mock

> **헤더 문자열을 바꾸지 마라.** `## Acceptance Criteria`는 검증 스크립트가 정확히 이 문자열로 찾고,
> 코드블록은 ` ```bash ` 또는 ` ```sh `만 인정한다. 어긋나면 AC가 0개로 읽혀 검증이 실패로 처리된다.

## 목표

주문 mock이 품목·결제 시도·환불을 F08 계약 모양으로 갖고, 회원별 주문 내역 목록과 주문 상세를 계약의 구분·환불 요약·나눠 조회하기대로 돌려준다. 처음부터 있는 주문 다섯 건을 만든다.

## 관련 문서

> 구현 전에 **읽을** 문서. 확인할 대상은 아래 `## 검증 대상`에 적는다.

- `docs/spec-harness/implementations/F08-v4-order-history-mock/data-layer.md` — '## mock'의 'mock 주문'·'주문 내역 구분과 환불 요약'·'조회'·'처음부터 있는 주문'
- `docs/spec-harness/implementations/F08-v4-order-history-mock/spec.md` — P-FR-001, P-FR-002
- `src/mocks/orders.ts`, `src/mocks/payments.ts`, `src/mocks/products.ts`와 각 `*.test.ts` — 지금 mock
- `src/hooks/useOrders.ts`, `src/pages/orders/OrdersPage.tsx`, `src/pages/orders/OrdersPage.test.tsx` — 지금 목록 mock을 쓰는 곳
- `docs/spec-harness/implementations/F08-v4-order-history-mock/verification.md` — 위쪽 확인 방법과 아래 검증 대상의 시나리오 전문
- `docs/spec-harness/implementations/F08-v4-order-history-mock/upstream/contract.md` — 상태값, 금액, 입력 제약, 나눠 조회하기, 오류
- `docs/conventions/common-handling.md` — '코드를 쓰다 만난 예외'
- `docs/spec-harness/implementations/F08-v4-order-history-mock/common-handling-checks.md` — 먼저 읽는다. 공통 처리를 따랐으면 여기 적는다

## 검증 대상

> 이 step이 확인하는 시나리오. 괄호에 그 시나리오가 나온 요구사항·완료 기준을 적는다.
> 시나리오로 표현되지 않는 step(순수 리팩터·마이그레이션)은 요구를 직접 적거나 "기존 동작 유지"를 쓴다.

- F08-SCN-001 결제 완료 주문이 `PAID`이고 주문 번호·주문한 때·첫 품목 이름·품목 수·주문 금액이 주문과 같다 (F08-FR-001, F08-FR-002, F08-SC-001)
- F08-SCN-002 결제를 시작하지 않았거나 대기·실패·중단 시도뿐인 주문은 목록에 없고 주문 상세가 `ORDER_NOT_FOUND`다. 주문 만료와 기존 주문 포기 뒤에도 같다 (F08-FR-002, F08-FR-007, F08-SC-001)
- F08-SCN-003 확인 중 시도가 있으면 앞에 실패·중단·받아들이지 않음 시도가 있거나 만료 시점이 지났어도 `PENDING`이다 (F08-FR-002, F08-SC-001)
- F08-SCN-004 확인 중이던 시도가 완료로 확정되면 `PAID`, 받아들이지 않음이면 `REJECTED`, 실패이고 다른 받아들이지 않음 시도가 없으면 목록에서 빠지고 주문 상세가 `ORDER_NOT_FOUND`다 (F08-FR-002, F08-SC-001)
- F08-SCN-006 받아들이지 않음 시도 뒤의 시도가 실패·중단으로 끝났거나 결제 대기로 남았거나, 주문이 만료나 기존 주문 포기로 취소돼도 `REJECTED`다 (F08-FR-002, F08-SC-001)
- F08-SCN-007 받아들이지 않음으로 두는 mock 함수로 바꾼 실패 시도가 `REJECTED`와 그 금액의 불성립 환불을 낸다 (F08-FR-002, F08-FR-004, F08-SC-002)
- F08-SCN-009 받아들이지 않음 시도가 둘인 주문의 불성립 환불이 두 돌려줄 금액의 합이고, 하나라도 진행 중이면 `PENDING`, 모두 완료면 `SUCCEEDED`다. 받아들이지 않음 시도가 없으면 `null`이다 (F08-FR-004, F08-SC-002)
- F08-SCN-010 처음부터 있는 받아들이지 않음 뒤 다시 결제해 완료하고 일부 취소한 주문이 `PAID`이고 두 환불이 따로 있으며 서로의 금액에 들어가지 않는다. 다시 결제한 시도가 확인 중인 주문도 불성립 환불이 그대로다. 그 주문을 모두 취소하는 경우는 step3가 확인한다 (F08-FR-004, F08-SC-002)
- F08-SCN-011 처음부터 있는 주문 4의 취소 환불(사람이 처리해야 하는 환불이 완료된 환불과 함께 든 요약)은 시간이 지나도 `PENDING`이다 (F08-FR-002, F08-FR-004)
- F08-SCN-017 상품 이름은 조회할 때의 상품 mock 이름이고 단가·주문 금액은 주문할 때의 값이다 (F08-FR-006)
- F08-SCN-019 목록에 다른 회원의 주문이 없고, 서버가 준 적 없는 이어 볼 위치로 조회해도 자기의 보이는 주문만 나온다. 다른 회원의 네 구분 주문, 자기의 보이지 않는 주문, 없는 주문 번호의 주문 상세가 모두 `ORDER_NOT_FOUND`다 (F08-FR-007, F08-SC-004)
- F08-SCN-022 나눠 조회하는 사이 주문이 바뀌어도 계속 보이던 주문이 한 번씩 늦게 만든 순서로 나온다 (F08-FR-001, F08-FR-009, F08-SC-005)
- F08-SCN-023 보이지 않는 주문이 사이에 있어도 요청한 개수만큼 나오고 이어 볼 위치 규칙을 따른다 (F08-FR-009, F08-SC-005)
- F08-SCN-024 이어 볼 위치·개수·주문 번호가 입력 제약을 어기면 `INVALID_REQUEST`다 (F08-FR-009)
- F08-SCN-025 결제 시도가 여럿인 주문이 목록에 한 번만 나오고, 목록과 주문 상세의 응답에 openapi에 없는 필드(결제 번호, 시도마다의 결과)가 없다 (F08-FR-010)
- F08-SCN-026 여러 상품 주문의 주문 상세 품목이 주문 생성에 실린 순서이고 품목마다 주문 품목 번호와 상품 번호가 있으며, 목록의 상품 이름이 맨 앞 품목의 것이다. 같은 주문 멱등 키로 순서를 바꿔 다시 보내도 처음 순서다 (F08-FR-001, F08-FR-003)
- F08-SCN-027 처음부터 있는 주문의 주문 상세마다 취소 환불 금액이 단가 × 취소된 수량의 합과 같고, 취소된 수량이 모두 0이면 취소 환불이 `null`이며, `CANCELED`와 모든 품목을 다 취소한 것이 일치한다. 목록마다 `CANCELED`와 취소 환불 금액이 주문 금액과 같은 것이 일치한다. 취소한 주문은 step3가 확인한다 (F08-FR-003, F08-FR-004, F08-FR-008)
- F08-SCN-028 `REJECTED`인 응답에 언제나 불성립 환불이 있다 (F08-FR-004, F08-FR-008, F08-SC-002)
- F08-SCN-020 승인 요청·결제 상태 조회의 응답을 받은 뒤 조회한 목록과 주문 상세의 구분이 그 결과로 정한 것과 같고, 앞 시도가 받아들이지 않음이어도 뒤 시도가 완료면 `PAID`다. hook 쪽은 step4가 확인한다 (F08-FR-002, F08-FR-008, F08-SC-001)
- P-SCN-008 회원이 처음 주문 mock을 부르면 처음부터 있는 주문으로 결제 완료, 일부 취소한 결제 완료(불성립 환불 포함), 환불 진행 중인 전부 취소, 환불 완료인 결제 불성립이 목록에 나온다. 그래도 새 주문을 만들 수 있고 상품 재고가 그대로다 (P-FR-002)
- P-SCN-009 새 mock 환불은 10초 전 `PENDING`, 지나면 `SUCCEEDED`. 처음부터 있는 진행 중 환불은 계속 `PENDING`이다 (P-FR-002)
- P-SCN-010 받아들이지 않음으로 두는 함수가 완료나 받아들이지 않음인 시도를 거부하고 아무것도 바꾸지 않는다. 취소 쪽은 step3가 확인한다 (P-FR-005)

## 구현 지시

> 인터페이스와 핵심 제약 위주로 적고 내부 구현은 고정하지 않는다.

1. 위 검증 대상을 테스트로 먼저 옮긴다. 테스트는 대상 파일 옆 `*.test.ts(x)`에 둔다. (`src/mocks/orders.test.ts`, `src/mocks/payments.test.ts`, `src/mocks/products.test.ts`) 10초 환불은 가짜 시계로 넘긴다.
2. `data-layer.md` 'mock 주문'대로 품목에 주문 품목 번호와 취소된 수량을, 결제 시도에 환불 목록을 더하고 `canceledAfterPayment`를 없앤다. 주문 상태 계산과 재고 돌려주기 규칙도 그 절의 내용대로 맞춘다.
3. 받아들이지 않음으로 두는 mock 함수 하나를 만들고, 결제 mock(`src/mocks/payments.ts`)이 시도를 받아들이지 않음으로 둘 때 이 함수를 쓰게 바꾼다. 함수가 받는 시도 상태는 `data-layer.md`대로다.
4. 상품 mock의 `changeMockProduct`가 이름도 바꿀 수 있게 한다.
5. `canceledAfterPayment`를 쓰던 지금의 `cancelMockOrder(email, orderId)`는 인자를 그대로 두고 품목마다 취소된 수량을 주문 수량으로 두는 것만 하게 맞춘다. 판정·환불·재고는 step3가 만든다. 이것을 부르는 `src/mocks/payments.test.ts`·hook·화면은 그대로 통과해야 한다.
6. 주문 내역 목록과 주문 상세를 돌려주는 mock 함수를 `data-layer.md` '주문 내역 구분과 환불 요약'·'조회'대로 만든다. 응답은 step1의 타입을 쓰고 거부는 `OrderError`로 던진다. 지금의 `getMockOrders`는 이것으로 바꾼다.
7. 처음부터 있는 주문 다섯 건을 '처음부터 있는 주문' 표대로 만든다. 재고를 줄이지 않은 주문으로 표시하고, 주문한 때와 환불을 연 시각은 표 위 규칙대로 둔다. 시드의 받아들이지 않음 시도는 받아들이지 않음으로 두는 함수가 아니라 직접 만든다.
8. 목록 mock을 부르는 `useOrders`와 `OrdersPage`는 빌드와 테스트가 통과할 만큼만 새 응답 모양에 맞춘다. hook의 새 모양은 step4가, 화면은 `2-screens`가 만든다. 맞추면서 기존 테스트의 기대가 새 계약과 어긋나면 새 계약에 맞게 고친다.
9. 설계에 없는 예외를 만나면 `common-handling.md` '코드를 쓰다 만난 예외' 표 순서대로 처리한다. `blocked`로 멈출지는 그 표가 정하고, 공통 처리를 따른 것만 `common-handling-checks.md`에 적는다.

## 주의사항

- 하지 마라: 처음부터 있는 주문에 확인 중인 결제 시도를 두기. 이유: 진행 중인 주문이 되어 새 주문이 `ORDER_IN_PROGRESS`로 막힌다(P-FR-002).
- 하지 마라: 환불 상태를 타이머로 바꾸기. 이유: 요청 때 지금 시각으로 계산하기로 했고, mock은 `window` 등에 기대지 않는다(`docs/conventions/code-structure.md`).
- 하지 마라: 테스트 이름·주석에 spec 내부 ID(`F08-…`, `P-FR-…`, `P-SCN-…`)를 쓰기. 이유: spec은 작업 뒤 `_archive`로 옮겨져 코드에서 뜻을 잃는다.
- 하지 마라: `docs/spec-harness/implementations/F08-v4-order-history-mock/upstream/`을 고치기. 이유: 가져온 기능 spec은 읽기만 한다.
- 하지 마라: 계약에 없는 값을 가까운 값으로 짐작해 바꾸기. 이유: 서버가 계약에 있는 값만 보내리라 믿지 않는다(P-FR-003).

## Acceptance Criteria

```bash
npm test -- src/mocks/orders.test.ts src/mocks/payments.test.ts src/mocks/products.test.ts
npm test
npm run build
npm run lint
# expect: 1
grep -rq canceledAfterPayment src
```
