# Step 1 — order-contract

> **헤더 문자열을 바꾸지 마라.** `## Acceptance Criteria`는 검증 스크립트가 정확히 이 문자열로 찾고,
> 코드블록은 ` ```bash ` 또는 ` ```sh `만 인정한다. 어긋나면 AC가 0개로 읽혀 검증이 실패로 처리된다.

## 목표

주문 생성·진행 중인 주문 조회·기존 주문 포기의 계약 타입, 주문 오류, 응답 검사와 오류 분류를 `src/api/orders.ts`에 둔다.

## 관련 문서

> 구현 전에 **읽을** 문서. 확인할 대상은 아래 `## 검증 대상`에 적는다.

- `docs/spec-harness/implementations/F07-v7-order-mock/data-layer.md` — 'API 클라이언트'
- `docs/spec-harness/implementations/F07-v7-order-mock/spec.md` — P-FR-008
- `docs/spec-harness/implementations/F07-v7-order-mock/upstream/openapi.yaml` — 주문 세 요청의 요청·응답 모양
- `src/api/orders.ts`, `src/api/payments.ts`, `src/api/payments.test.ts` — 지금 주문 타입과, 같은 방식으로 만든 결제의 오류 분류
- `docs/spec-harness/implementations/F07-v7-order-mock/verification.md` — 위쪽 확인 방법과 아래 검증 대상의 시나리오 전문
- `docs/spec-harness/implementations/F07-v7-order-mock/upstream/contract.md` — 판정 순서, 입력 제약, 식별, 요청 규칙, 오류 코드
- `docs/conventions/common-handling.md` — '코드를 쓰다 만난 예외'
- `docs/spec-harness/implementations/F07-v7-order-mock/common-handling-checks.md` — 먼저 읽는다. 공통 처리를 따랐으면 여기 적는다

## 검증 대상

> 이 step이 확인하는 시나리오. 괄호에 그 시나리오가 나온 요구사항·완료 기준을 적는다.
> 시나리오로 표현되지 않는 step(순수 리팩터·마이그레이션)은 요구를 직접 적거나 "기존 동작 유지"를 쓴다.

- P-SCN-008 계약에 없는 주문 상태·주문 경로·`code`나 모양이 어긋난 응답을 가려낸다 (P-FR-008)

## 구현 지시

> 인터페이스와 핵심 제약 위주로 적고 내부 구현은 고정하지 않는다.

1. 위 검증 대상을 테스트로 먼저 옮긴다. 테스트는 대상 파일 옆 `*.test.ts(x)`에 둔다. (`src/api/orders.test.ts`)
2. `data-layer.md` 'API 클라이언트'의 타입(`CreateOrderRequest`, `CreatedOrder`, `InProgressOrder`, `AbandonedOrder`), `OrderError`, 요청별 계약 오류 목록을 만든다.
3. 성공 응답 검사(주문 생성, 진행 중인 주문 조회, 기존 주문 포기)와 오류 분류(다시 보낼 수 있음, 거절, 그 밖)를 만든다. `code`가 없는 오류 응답은 응답을 못 받은 것으로 본다. 그 요청의 계약 오류 목록에 없는 `code`는 다른 요청에 있어도 그 밖이다.
4. 쓰이지 않는 옛 `createOrder`를 지운다. 주문 내역(`useOrders`)이 쓰는 타입과 상태 값은 그대로 둔다.
5. 설계에 없는 예외를 만나면 `common-handling.md` '코드를 쓰다 만난 예외' 표 순서대로 처리한다. `blocked`로 멈출지는 그 표가 정하고, 공통 처리를 따른 것만 `common-handling-checks.md`에 적는다.

## 주의사항

- 하지 마라: 계약에 없는 값을 가까운 값으로 짐작해 바꾸기. 이유: 받은 값을 짐작해 결제창을 열지 않는다(P-FR-008).
- 하지 마라: 주문 내역의 `OrderStatus`에서 `RECEIVED`·`COMPLETED`를 빼기. 이유: 주문 내역(F08)이 쓴다.
- 하지 마라: 테스트 이름·주석에 spec·ADR 내부 ID(`P-FR-…`, `P-SCN-…`, `F07-…`, `ADR-L…`)를 쓰기. 이유: spec은 작업 뒤 `_archive`로 옮겨져 코드에서 뜻을 잃는다.
- 하지 마라: `docs/spec-harness/implementations/F07-v7-order-mock/upstream/`을 고치기. 이유: 가져온 기능 spec은 읽기만 한다.

## Acceptance Criteria

```bash
npm test -- src/api/orders.test.ts
npm test
npm run build
npm run lint
# expect: 1
grep -q "export function createOrder\|export const createOrder" src/api/orders.ts
```
