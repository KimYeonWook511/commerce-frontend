# Step 3 — order-cancel-mock

> **헤더 문자열을 바꾸지 마라.** `## Acceptance Criteria`는 검증 스크립트가 정확히 이 문자열로 찾고,
> 코드블록은 ` ```bash ` 또는 ` ```sh `만 인정한다. 어긋나면 AC가 0개로 읽혀 검증이 실패로 처리된다.

## 목표

주문 mock이 F02-v7 계약 모양의 주문 취소를 판정 순서대로 받아, 남은 수량 전부를 취소하고 mock 환불을 열며 재고를 돌려준다.

## 관련 문서

> 구현 전에 **읽을** 문서. 확인할 대상은 아래 `## 검증 대상`에 적는다.

- `docs/spec-harness/implementations/F08-v4-order-history-mock/data-layer.md` — '## mock'의 '취소'·'mock 주문'·'처음부터 있는 주문'
- `docs/spec-harness/implementations/F08-v4-order-history-mock/spec.md` — P-FR-005
- `src/mocks/orders.ts`, `src/mocks/orders.test.ts`, `src/mocks/payments.test.ts` — step2가 맞춘 `cancelMockOrder`와 그것을 부르는 테스트
- `docs/spec-harness/implementations/F08-v4-order-history-mock/verification.md` — 위쪽 확인 방법과 아래 검증 대상의 시나리오 전문
- `docs/spec-harness/implementations/F08-v4-order-history-mock/upstream/contract.md` — 상태값, 금액, 입력 제약, 나눠 조회하기, 오류
- `docs/conventions/common-handling.md` — '코드를 쓰다 만난 예외'
- `docs/spec-harness/implementations/F08-v4-order-history-mock/common-handling-checks.md` — 먼저 읽는다. 공통 처리를 따랐으면 여기 적는다

## 검증 대상

> 이 step이 확인하는 시나리오. 괄호에 그 시나리오가 나온 요구사항·완료 기준을 적는다.
> 시나리오로 표현되지 않는 step(순수 리팩터·마이그레이션)은 요구를 직접 적거나 "기존 동작 유지"를 쓴다.

- F08-SCN-005 일부 취소한 시드 주문을 취소하면 `CANCELED`가 되고 모든 품목의 취소된 수량이 주문 수량과 같다 (F08-FR-002, F08-FR-003, F08-SC-001)
- F08-SCN-008 취소한 주문의 취소 환불이 받아들인 취소마다의 환불 금액의 합이고, 하나라도 진행 중이면 `PENDING`, 모두 완료면 `SUCCEEDED`다. 취소하지 않은 주문의 취소 환불은 `null`이다 (F08-FR-004)
- F08-SCN-010 처음부터 있는 주문 3(받아들이지 않음 뒤 다시 결제해 완료하고 일부 취소)을 모두 취소해도 불성립 환불이 그대로다 (F08-FR-004, F08-SC-002)
- F08-SCN-021 취소 응답 뒤 조회한 목록과 주문 상세가 `CANCELED`와 취소 환불을, 주문 상세가 취소된 수량을 돌려준다. hook 쪽은 step4가 확인한다 (F08-FR-008)
- F08-SCN-027 취소한 주문의 주문 상세마다 취소 환불 금액이 단가 × 취소된 수량의 합과 같고 `CANCELED`와 모든 품목을 다 취소한 것이 일치하며, 목록에서 `CANCELED`와 취소 환불 금액이 주문 금액과 같은 것이 일치한다 (F08-FR-003, F08-FR-004, F08-FR-008)
- P-SCN-010 mock이 결제 완료 주문의 취소를 받아들이면 취소 수량만큼 상품 재고가 돌아오고, 같은 취소 멱등 키로 다시 보낸 취소와 그 뒤의 만료 처리는 재고를 더 바꾸지 않는다. 처음부터 있는 주문을 취소하면 재고를 돌려주지 않는다. 이미 취소를 받아들인 주문에 다른 취소 멱등 키로 보낸 취소는 `ORDER_NOT_CANCELLABLE`이고 환불과 재고가 그대로다. 전부 취소한 주문의 앞 실패 시도에서 승인이 늦게 드러나면 그 시도는 받아들이지 않음이 되고, 주문은 전부 취소 그대로이며 불성립 환불이 그 승인 금액으로 생긴다 (P-FR-005)
- P-SCN-005 같은 주문에 두 취소를 기다리지 않고 함께 보낸다. 같은 취소 멱등 키면 둘 다 같은 환불 금액의 결과를 받고, 다른 취소 멱등 키면 하나만 받아들여지고 나머지는 `ORDER_NOT_CANCELLABLE`이다. 어느 쪽이든 환불과 재고가 한 번만 바뀐다. hook·화면 쪽은 step4와 `2-screens`가 확인한다 (P-FR-006, F02 계약 '요청 규칙')
- 시나리오 없는 확인(`plan.md` '설계 검사 뒤 정한 것'): 다른 회원의 결제 완료 주문을 취소하면 `ORDER_NOT_FOUND`이고 그 주문의 취소된 수량·환불·재고가 그대로다. 다른 회원의 환불에 묶인 취소 멱등 키로 자기 주문을 취소해도 그 회원의 결과나 `CANCEL_IDEMPOTENCY_KEY_CONFLICT`를 받지 않는다 (F02 계약 '판정 순서', `data-layer.md` '취소')
- 시나리오 없는 확인(`plan.md` '설계 검사 뒤 정한 것'): 처음부터 있는 주문 3을 취소한 응답의 더 취소할 수 있는 금액이 0이고, 같은 취소 멱등 키로 다시 보낸 응답의 환불 상태가 그 키에 묶인 환불의 지금 상태다 (F02 계약 '금액', `data-layer.md` '취소')

## 구현 지시

> 인터페이스와 핵심 제약 위주로 적고 내부 구현은 고정하지 않는다.

1. 위 검증 대상을 테스트로 먼저 옮긴다. (`src/mocks/orders.test.ts`)
2. `cancelMockOrder`가 `(email, orderId, idempotencyKey)`를 받게 바꾸고, `data-layer.md` '취소'의 1~5 순서로 판정한다. 같은 회원의 환불에 묶인 키면 그 취소의 결과를 돌려준다. 응답은 `OrderCancelResult`다.
3. 판정부터 반영까지 한 호출 안에서 기다림 없이 끝낸다.
4. 응답의 환불 금액·환불 상태·더 취소할 수 있는 금액은 `data-layer.md` '취소'대로 만든다.
5. `cancelMockOrder`를 부르는 hook과 `src/mocks/payments.test.ts`는 새 인자에 맞춘다. hook은 빌드와 테스트가 통과할 만큼만 맞추고, 새 취소 hook은 step4가 만든다.
6. 설계에 없는 예외를 만나면 `common-handling.md` '코드를 쓰다 만난 예외' 표 순서대로 처리한다. `blocked`로 멈출지는 그 표가 정하고, 공통 처리를 따른 것만 `common-handling-checks.md`에 적는다.

## 주의사항

- 하지 마라: 품목을 고른 취소를 받기. 이유: 화면이 보내지 않고, 부분취소는 취소·환불(F02) 구현 spec이 맡는다.
- 하지 마라: 취소 판정 사이에 `await`·타이머를 두기. 이유: 같은 키 요청이 판정과 반영 사이에 끼면 환불이 두 번 열릴 수 있다.
- 하지 마라: 테스트 이름·주석에 spec 내부 ID(`F08-…`, `P-FR-…`, `P-SCN-…`)를 쓰기. 이유: spec은 작업 뒤 `_archive`로 옮겨져 코드에서 뜻을 잃는다.
- 하지 마라: `docs/spec-harness/implementations/F08-v4-order-history-mock/upstream/`을 고치기. 이유: 가져온 기능 spec은 읽기만 한다.
- 하지 마라: 계약에 없는 값을 가까운 값으로 짐작해 바꾸기. 이유: 서버가 계약에 있는 값만 보내리라 믿지 않는다(P-FR-003).

## Acceptance Criteria

```bash
npm test -- src/mocks/orders.test.ts
npm test
npm run build
npm run lint
```
