# Step 1 — order-history-contract

> **헤더 문자열을 바꾸지 마라.** `## Acceptance Criteria`는 검증 스크립트가 정확히 이 문자열로 찾고,
> 코드블록은 ` ```bash ` 또는 ` ```sh `만 인정한다. 어긋나면 AC가 0개로 읽혀 검증이 실패로 처리된다.

## 목표

주문 내역 목록·주문 상세·주문 취소의 계약 타입, 요청별 계약 오류 목록, 성공 응답 모양 검사를 `src/api/orders.ts`에 둔다.

## 관련 문서

> 구현 전에 **읽을** 문서. 확인할 대상은 아래 `## 검증 대상`에 적는다.

- `docs/spec-harness/implementations/F08-v4-order-history-mock/data-layer.md` — 'API 클라이언트'
- `docs/spec-harness/implementations/F08-v4-order-history-mock/spec.md` — P-FR-003
- `docs/spec-harness/implementations/F08-v4-order-history-mock/upstream/openapi.yaml` — `OrderHistoryEntry`·`OrderHistoryPage`·`OrderHistoryDetail`·`RefundSummary`
- `src/api/orders.ts`, `src/api/orders.test.ts` — 지금 주문 타입, `classifyOrderError`, 응답 검사 방식
- `docs/spec-harness/implementations/F08-v4-order-history-mock/verification.md` — 위쪽 확인 방법과 아래 검증 대상의 시나리오 전문
- `docs/spec-harness/implementations/F08-v4-order-history-mock/upstream/contract.md` — 상태값, 금액, 입력 제약, 나눠 조회하기, 오류
- `docs/conventions/common-handling.md` — '코드를 쓰다 만난 예외'
- `docs/spec-harness/implementations/F08-v4-order-history-mock/common-handling-checks.md` — 먼저 읽는다. 공통 처리를 따랐으면 여기 적는다

## 검증 대상

> 이 step이 확인하는 시나리오. 괄호에 그 시나리오가 나온 요구사항·완료 기준을 적는다.
> 시나리오로 표현되지 않는 step(순수 리팩터·마이그레이션)은 요구를 직접 적거나 "기존 동작 유지"를 쓴다.

- P-SCN-006 계약에 없는 구분·환불 상태나 모양이 어긋난 목록·주문 상세 응답을 가려낸다 (P-FR-003). 화면 쪽은 `2-screens`가 확인한다
- P-SCN-003 취소 응답의 모양이 어긋나거나 계약에 없는 `code`면 결과를 모르는 것으로 가른다 (P-FR-003, P-FR-005). 다시 보내기는 step4가 확인한다

## 구현 지시

> 인터페이스와 핵심 제약 위주로 적고 내부 구현은 고정하지 않는다.

1. 위 검증 대상을 테스트로 먼저 옮긴다. 테스트는 대상 파일 옆 `*.test.ts(x)`에 둔다. (`src/api/orders.test.ts`)
2. `data-layer.md` 'API 클라이언트'의 타입(`OrderHistoryStatus`, `RefundStatus`, `RefundSummary`, `OrderHistoryEntry`, `OrderHistoryPage`, `OrderHistoryDetail`, `OrderCancelResult`)과 요청별 계약 오류 목록(`history`, `detail`, `cancel`)을 더한다.
3. 목록·주문 상세·취소의 성공 응답 검사를 `data-layer.md`의 규칙대로 만든다. 값끼리 맞는지는 검사하지 않는다. 주문 상세는 요청한 주문 번호와, 취소는 요청한 주문 번호와 같은지 본다.
4. 취소 오류 분류에서 그 밖(`cancel` 목록에 없는 `code`)을 다시 보낼 수 있음과 같은 갈래로 다룰 수 있게 한다. 모양이 어긋난 취소 응답도 같은 갈래다.
5. 옛 타입(`OrderStatus`, `OrderPaymentStatus`, `OrderSummary`, `OrderList`, `CancelOrderResult`)과 쓰이지 않는 `cancelOrder`는 아직 지우지 않는다. step2·step4가 쓰는 곳을 바꾼 뒤 step4가 지운다.
6. 설계에 없는 예외를 만나면 `common-handling.md` '코드를 쓰다 만난 예외' 표 순서대로 처리한다. `blocked`로 멈출지는 그 표가 정하고, 공통 처리를 따른 것만 `common-handling-checks.md`에 적는다.

## 주의사항

- 하지 마라: 취소 환불 금액과 취소된 수량처럼 값끼리 맞는지 검사하기. 이유: 받은 값을 그대로 보이기로 했다(`data-layer.md` 'API 클라이언트').
- 하지 마라: 테스트 이름·주석에 spec 내부 ID(`F08-…`, `P-FR-…`, `P-SCN-…`)를 쓰기. 이유: spec은 작업 뒤 `_archive`로 옮겨져 코드에서 뜻을 잃는다.
- 하지 마라: `docs/spec-harness/implementations/F08-v4-order-history-mock/upstream/`을 고치기. 이유: 가져온 기능 spec은 읽기만 한다.
- 하지 마라: 계약에 없는 값을 가까운 값으로 짐작해 바꾸기. 이유: 서버가 계약에 있는 값만 보내리라 믿지 않는다(P-FR-003).

## Acceptance Criteria

```bash
npm test -- src/api/orders.test.ts
npm test
npm run build
npm run lint
```
