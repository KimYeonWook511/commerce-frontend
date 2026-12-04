# Step 3 — payment-mock

> **헤더 문자열을 바꾸지 마라.** `## Acceptance Criteria`는 검증 스크립트가 정확히 이 문자열로 찾고,
> 코드블록은 ` ```bash ` 또는 ` ```sh `만 인정한다. 어긋나면 AC가 0개로 읽혀 검증이 실패로 처리된다.

## 목표

결제 mock과 진행 중인 주문 mock을 만든다. mock 결제창에서 고른 경우마다 승인 요청의 응답과 시도·주문의 끝 상태가 `data-layer.md` 'mock' 표대로 된다.

## 관련 문서

> 구현 전에 **읽을** 문서. 확인할 대상은 아래 `## 검증 대상`에 적는다.

- `docs/spec-harness/implementations/f01-v3-payment-mock/data-layer.md` — 'mock'과 그 표
- `docs/spec-harness/implementations/f01-v3-payment-mock/upstream/contract.md` — 결제 시작·승인 요청의 '요청을 받을 때' 순서
- `docs/spec-harness/implementations/f01-v3-payment-mock/upstream/openapi.yaml` — `InProgressOrder`
- `docs/spec-harness/implementations/f01-v3-payment-mock/upstream/domain/payment.md` — '전이', '불변식'
- `docs/spec-harness/implementations/f01-v3-payment-mock/upstream/domain/order.md` — '진행 중인 주문', 결제할 수 없는 주문
- `docs/spec-harness/implementations/f01-v3-payment-mock/spec.md` — P-FR-001(mock 결제창의 경우), Clarifications의 mock 시간
- `src/api/payments.ts`, `src/api/orders.ts` — `1-data`의 `payment-contract-types` 결과
- `src/mocks/orders.ts`, `src/pages/orders/OrdersPage.tsx` — 지금의 주문 mock과 그것을 보이는 주문 내역
- `docs/conventions/common-handling.md` — '코드를 쓰다 만난 예외'
- `docs/spec-harness/implementations/f01-v3-payment-mock/common-handling-checks.md` — 먼저 읽는다. 공통 처리를 따랐으면 여기 적는다

## 검증 대상

> 이 step이 확인하는 시나리오. 괄호에 그 시나리오가 나온 요구사항·완료 기준을 적는다.
> 시나리오로 표현되지 않는 step(순수 리팩터·마이그레이션)은 요구를 직접 적거나 "기존 동작 유지"를 쓴다.

- P-SCN-033 mock 결제창의 경우마다 끝난 뒤 결제 상태 조회, 주문, 진행 중인 주문 조회가 'mock'대로다. 늦게 처리됨 뒤 새 결제를 시작하면 앞 시도는 `EXPIRED`로 남고, 확인 중·늦게 처리됨에서 시간이 지나기 전에 다시 보내면 표의 응답을 받는다 (P-FR-001)

## 구현 지시

> 인터페이스와 핵심 제약 위주로 적고 내부 구현은 고정하지 않는다.

1. 위 검증 대상을 `src/mocks/payments.test.ts`로 먼저 옮긴다. 시간은 fake timer로 흘린다.
2. `src/mocks/payments.ts`에 결제 시작, 승인 요청, 결제 상태 조회 mock을 둔다. 주문마다 결제 시도를 쌓고, 계약의 '요청을 받을 때' 순서로 판정해 계약 타입의 성공 응답이나 `PaymentError`를 돌려준다.
3. 같은 파일에 mock 결제창이 고를 경우 목록과, 고른 경우를 담은 결제 키를 만드는 함수를 둔다. 경우는 P-FR-001을 따른다.
4. 시간이 지나 바뀌는 경우(확인 중 10초, 늦게 처리됨 5초·5초)는 그 시점에 '요청을 받을 때' 순서와 '전이'를 다시 따져, 갈 수 없는 상태면 바꾸지 않는다. 시간은 mock이 승인 요청을 받은 때부터 센다.
5. 응답을 잃는 경우는 호출한 쪽에 `PaymentError`가 아닌 오류를 던지고, 서버 쪽 상태는 표의 시도 열을 따른다.
6. `src/mocks/orders.ts`에 진행 중인 주문 조회를 더한다. 진행 중인 주문인지, `pendingPaymentNumber`, 주문 내역의 결제 상태는 'mock'의 첫 항목대로 결제 시도에서 매번 계산한다.
7. 설계에 없는 예외를 만나면 `common-handling.md` '코드를 쓰다 만난 예외' 표 순서대로 처리한다. 계약과 부딪히거나 '그 밖'이거나 돈·데이터·권한에 피해가 있으면 `blocked`로 멈추고, 공통 처리를 따른 것만 `common-handling-checks.md`에 적는다.

## 주의사항

- 하지 마라: mock 데이터를 store(Zustand)에 두기. 이유: `code-structure.md`의 '데모 단계' 규칙이다.
- 하지 마라: hook·mock 코드(테스트 파일 제외)에서 `window`·`document`를 쓰기. 이유: 플랫폼 독립 레이어 제약이다(`code-structure.md`).
- 하지 마라: 회원을 가려 남의 결제를 거절하는 흉내를 내기. 이유: 로그인이 mock이라 회원을 가리지 않기로 했다. 그 확인은 서버가 한다.
- 하지 마라: 테스트 이름·주석에 spec·ADR 내부 ID(`P-FR-…`, `P-SCN-…`, `F01-…`, `ADR-L…`)를 쓰기. 이유: spec은 작업 뒤 `_archive`로 옮겨져 코드에서 뜻을 잃는다.

## Acceptance Criteria

```bash
npm test -- src/mocks/payments.test.ts
npm test
npm run build
npm run lint
```
