# Step 3 — order-expiry-abandon-mock

> **헤더 문자열을 바꾸지 마라.** `## Acceptance Criteria`는 검증 스크립트가 정확히 이 문자열로 찾고,
> 코드블록은 ` ```bash ` 또는 ` ```sh `만 인정한다. 어긋나면 AC가 0개로 읽혀 검증이 실패로 처리된다.

## 목표

mock 주문의 상태 전이(만료, 포기, 결제 완료, 주문 내역의 취소)와 재고 복구를 만들고, 결제 mock이 회원별로 다루며 시간으로 정해지는 만료에 맞게 한다.

## 관련 문서

> 구현 전에 **읽을** 문서. 확인할 대상은 아래 `## 검증 대상`에 적는다.

- `docs/spec-harness/implementations/F07-v7-order-mock/data-layer.md` — '## mock'의 '회원'(주문·결제 mock 함수의 회원 인자는 생략할 수 없고, 주문·결제 hook은 모두 로그인한 이메일을 넘긴다)·'주문 상태'
- `docs/spec-harness/implementations/F07-v7-order-mock/spec.md` — P-FR-001, P-FR-010
- `src/mocks/orders.ts`, `src/mocks/payments.ts`, `src/mocks/payments.test.ts`, `src/hooks/usePayments.ts` — 앞 step의 주문 mock과 지금 결제 mock
- `docs/spec-harness/implementations/F07-v7-order-mock/verification.md` — 위쪽 확인 방법과 아래 검증 대상의 시나리오 전문
- `docs/spec-harness/implementations/F07-v7-order-mock/upstream/contract.md` — 판정 순서, 입력 제약, 식별, 요청 규칙, 오류 코드
- `docs/conventions/common-handling.md` — '코드를 쓰다 만난 예외'
- `docs/spec-harness/implementations/F07-v7-order-mock/common-handling-checks.md` — 먼저 읽는다. 공통 처리를 따랐으면 여기 적는다

## 검증 대상

> 이 step이 확인하는 시나리오. 괄호에 그 시나리오가 나온 요구사항·완료 기준을 적는다.
> 시나리오로 표현되지 않는 step(순수 리팩터·마이그레이션)은 요구를 직접 적거나 "기존 동작 유지"를 쓴다.

- F07-SCN-003 주문 뒤 가격이 바뀌어도 결제 시작의 결제 금액은 주문 금액 (F07-FR-002, F07-FR-006)
- F07-SCN-009 주문 뒤 판매 중지·품절·삭제돼도 기한 전이면 결제된다 (F07-FR-004)
- F07-SCN-013 주문 뒤 가격이 바뀌어도 결제 금액은 처음 주문 금액 (F07-FR-006)
- F07-SCN-015 결제 완료·취소 주문에 묶인 키는 그 주문을 지금 상태로 돌려준다 (F07-FR-007)
- F07-SCN-028 확인 중인 결제가 있는 주문은 기한이 지나도 진행 중이라 새 키의 주문 생성이 `ORDER_IN_PROGRESS` (F07-FR-013, F07-SC-008)
- F07-SCN-019 기존 주문 포기의 입력 제약을 어기면 `INVALID_REQUEST` (F07-FR-008)
- F07-SCN-020 결제 시작을 여러 번 보내도 만든 때부터 센 기한이 지나면 `ORDER_NOT_PAYABLE` (F07-FR-010)
- F07-SCN-021 기한이 지난 주문은 같은 키로 다시 보내면 `CANCELED` (F07-FR-011)
- F07-SCN-022 만료된 주문의 재고가 한 번만 돌아오고 삭제된 상품도 돌아온다 (F07-FR-012, F07-SC-005)
- F07-SCN-023 확인 중인 결제가 있으면 기한이 지나도 `INIT` (F07-FR-011, F07-SC-006)
- F07-SCN-024 그 결제가 완료되면 `PAID` (F07-FR-011, F07-SC-006)
- F07-SCN-025 그 결제가 실패·받아들이지 않음이면 `CANCELED`이고 재고가 돌아온다 (F07-FR-011, F07-FR-012)
- F07-SCN-026 받아들이지 않음인 시도만 있는 주문도 기한이 지나면 `CANCELED` (F07-FR-011, F07-FR-012)
- F07-SCN-027 기한 직전 승인은 완료, 기한 뒤 승인은 `ORDER_NOT_PAYABLE` (F07-FR-011, F07-SC-005)
- F07-SCN-036 마지막 재고 주문이 만료되면 새 주문이 된다 (F07-FR-012)
- F07-SCN-038 진행 중인 주문 조회의 응답과 `null`인 때 (F07-FR-016)
- F07-SCN-041 포기한 주문의 결제 대기 시도에 승인 요청은 `ORDER_NOT_PAYABLE` (F07-FR-018)
- F07-SCN-042 이미 취소인 주문의 포기는 `CANCELED`, 재고는 한 번 (F07-FR-018, F07-SC-009)
- F07-SCN-043 확인 중이면 `PAYMENT_RESULT_PENDING`, 결제 완료면 `ORDER_ALREADY_PAID` (F07-FR-018, F07-SC-010)
- F07-SCN-046 만료된 주문의 포기도 `CANCELED`, 재고는 한 번 (F07-FR-012, F07-FR-018)
- F07-SCN-047 남의 주문의 포기는 `ORDER_NOT_FOUND`이고 아무것도 바뀌지 않는다 (F07-FR-015, F07-SC-007)
- F07-SCN-048 기한이 지났고 확인 중이 없는 주문만 있으면 새 주문이 막히지 않는다 (F07-FR-013)
- P-SCN-006 1분 기한은 59초에 결제되고 61초에 `ORDER_NOT_PAYABLE`, 60분 기한은 1분 뒤에도 결제된다 (P-FR-010)
- P-SCN-009 남의 주문의 결제 시작·주문 취소는 `ORDER_NOT_FOUND`, 남의 결제의 승인 요청·상태 조회는 `PAYMENT_NOT_FOUND` (P-FR-001)
- P-SCN-015 주문 내역에서 결제 완료 주문을 취소하면 취소로 보이고 재고는 바뀌지 않는다 (P-FR-001)

## 구현 지시

> 인터페이스와 핵심 제약 위주로 적고 내부 구현은 고정하지 않는다.

1. 위 검증 대상을 테스트로 먼저 옮긴다. 테스트는 대상 파일 옆 `*.test.ts(x)`에 둔다. (`src/mocks/orders.test.ts`, `src/mocks/payments.test.ts`). 시간은 가짜 시계로 흘린다.
2. `data-layer.md` '주문 상태' 표의 전이와 함께 일어나는 것을 만든다. 상태는 요청을 받을 때 계산하고, 재고 복구와 결제 대기 시도 정리는 주문·결제·상품 mock 함수가 불릴 때마다 먼저 한다. 재고는 그 주문이 줄인 품목마다 한 번만 돌려준다.
3. 기존 주문 포기 mock을 계약 '판정 순서'대로 만든다.
4. `src/mocks/payments.ts`의 결제 시작·승인 요청·결제 상태 조회가 요청한 회원의 주문·결제만 다루게 하고, 결제할 수 있는지를 주문 mock의 상태로 판단한다. 결제 멱등 키도 회원·키마다 묶는다. mock 결제창의 경우별 끝 상태는 그대로 두고 '주문 만료'는 그 주문의 기한을 지난 것으로 만든다.
5. 바뀐 주문·결제 mock을 부르는 hook(주문 내역의 `useCancelOrder` 포함)은 로그인한 이메일을 넘기도록 맞추고, mock 함수의 회원 인자는 생략할 수 없게 둔다. 기존 결제 테스트가 통과해야 한다.
6. 설계에 없는 예외를 만나면 `common-handling.md` '코드를 쓰다 만난 예외' 표 순서대로 처리한다. `blocked`로 멈출지는 그 표가 정하고, 공통 처리를 따른 것만 `common-handling-checks.md`에 적는다.

## 주의사항

- 하지 마라: 결제 완료 주문의 취소로 재고를 돌려주기. 이유: 주문 내역(F08)이 정하기 전까지 지금 mock 동작을 둔다(`data-layer.md` '주문 상태').
- 하지 마라: 화면이나 hook에서 시간을 재 만료를 정하기. 이유: 만료는 서버(mock) 응답으로만 안다(F07-FR-010).
- 하지 마라: `src/api/`, `src/hooks/`, `src/store/`, `src/mocks/`에서 `window`·`document`·브라우저 저장소를 쓰기. 이유: 플랫폼 독립 레이어다(`code-structure.md`).
- 하지 마라: 테스트 이름·주석에 spec·ADR 내부 ID(`P-FR-…`, `P-SCN-…`, `F07-…`, `ADR-L…`)를 쓰기. 이유: spec은 작업 뒤 `_archive`로 옮겨져 코드에서 뜻을 잃는다.
- 하지 마라: `docs/spec-harness/implementations/F07-v7-order-mock/upstream/`을 고치기. 이유: 가져온 기능 spec은 읽기만 한다.

## Acceptance Criteria

```bash
npm test -- src/mocks/orders.test.ts src/mocks/payments.test.ts
npm test
npm run build
npm run lint
```
