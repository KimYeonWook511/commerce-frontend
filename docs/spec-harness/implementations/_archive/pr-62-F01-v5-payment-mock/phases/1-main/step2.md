# Step 2 — start-outside-contract-as-unknown

> **헤더 문자열을 바꾸지 마라.** `## Acceptance Criteria`는 검증 스크립트가 정확히 이 문자열로 찾고,
> 코드블록은 ` ```bash ` 또는 ` ```sh `만 인정한다. 어긋나면 AC가 0개로 읽혀 검증이 실패로 처리된다.

## 목표

결제 시작이 계약에 없는 오류 `code`나 모양이 어긋난 성공 응답을 받으면, 응답을 못 받은 것과 같이 같은 결제 멱등 키로 다시 보내고 그래도 모르면 확인하지 못했다는 안내를 보인다.

## 관련 문서

> 구현 전에 **읽을** 문서. 확인할 대상은 아래 `## 검증 대상`에 적는다.

- `docs/spec-harness/implementations/F01-v5-payment-mock/data-layer.md` — '응답 분류'(정본, 요청별 계약 오류 `code` 표 포함), '요청 규칙 지키기'
- `docs/spec-harness/implementations/F01-v5-payment-mock/screens.md` — '화면별 상태'의 결제를 시작했는지 확인하지 못함 줄, '계약 오류 → 화면 반응'
- `docs/spec-harness/implementations/F01-v5-payment-mock/spec.md` — P-FR-003
- `docs/spec-harness/implementations/F01-v5-payment-mock/verification.md` — 아래 검증 대상 시나리오 전문과 '기준 버전 플랫폼 시나리오 가운데 바뀌는 것' 표의 '결제 시작이 계약에 없는 `code`나 모양이 어긋난 성공 응답을 받으면 새 결제 멱등 키로 보내던 동작' 줄
- `src/api/payments.ts`, `src/api/payments.test.ts` — `classifyStartError`, `PAYMENT_ERROR_CODES`
- `src/hooks/usePayments.ts`, `src/hooks/usePayments.test.ts` — `useStartPayment`의 `retry`, `toStartFailure`, `keepIdempotencyKey`
- `src/components/payment/usePaymentStarter.ts` — 결과를 모를 때의 안내(바꾸지 않는다)
- `src/pages/payments/PaymentPage.test.tsx`, `src/pages/payments/PaymentResultPage.test.tsx`, `src/pages/orders/OrderSheetPage.test.tsx` — 결제 시작의 결과를 모름을 다루는 기존 테스트
- `docs/spec-harness/implementations/F01-v5-payment-mock/common-handling-checks.md` — 먼저 읽는다. 공통 처리를 따랐으면 여기 적는다
- `docs/conventions/common-handling.md` — '코드를 쓰다 만난 예외'
- `docs/conventions/code-structure.md` — 화면은 hook으로만 데이터를 받고, 화면에서 `src/mocks/`를 가져오지 않는다

## 검증 대상

> 이 step이 확인하는 시나리오. 괄호에 그 시나리오가 나온 요구사항·완료 기준을 적는다.

- P-SCN-004 결제 시작이 계약에 없는 `code`(`PAYMENT_PG_UNAVAILABLE` 포함)나 모양이 어긋난 성공 응답을 받으면 결제창을 열지 않고 같은 키로 3초 간격 3번 다시 보낸 뒤 확인하지 못했다는 안내와 주문 내역 링크를 보이고, 다시 누르면 같은 키로 보낸다. 결제 화면·다시 결제하는 부분·주문서 모두 같다 (P-FR-003, F01-FR-001)
- F01-SCN-001 결제하기를 누르면 결제 시작이 나가고 mock 결제창이 열린다 — 기존 동작 유지 (F01-FR-001)
- F01-SCN-079 결제 시작의 `INVALID_REQUEST`는 요청을 처리할 수 없다고 보인다 — 기존 동작 유지 (F01-FR-001)
- F01-SCN-080 결제 시작의 `ORDER_NOT_FOUND` — 기존 동작 유지 (F01-FR-018)
- F01-SCN-082 결제 시작의 `ORDER_ALREADY_PAID` — 기존 동작 유지 (F01-FR-010)
- F01-SCN-083 결제 시작의 `PAYMENT_RESULT_PENDING`은 결제창을 열지 않고 다시 누르면 새 키로 보낸다 — 기존 동작 유지 (F01-FR-005)
- F01-SCN-084 결제 시작의 `ORDER_NOT_PAYABLE` — 기존 동작 유지 (F01-FR-011)
- F01-SCN-086 결제 시작이 `READY`가 아닌 시도를 돌려주면 결제창을 열지 않고 결제 결과 화면으로 간다 — 기존 동작 유지 (F01-FR-006)

## 구현 지시

> 인터페이스와 핵심 제약 위주로 적고 내부 구현은 고정하지 않는다.

1. 위 검증 대상을 테스트로 먼저 옮긴다. `classifyStartError` 단위 테스트와, 결제 화면·결제 결과 화면의 다시 결제하는 부분·주문서의 화면 테스트에서 계약에 없는 `code`와 어긋난 성공 응답이 같은 키로 3번 다시 나간 뒤 안내가 보이고 다시 누르면 같은 키로 나가는지 확인한다. 테스트는 대상 파일 옆 `*.test.ts(x)`에 두고 `src/test/`의 도우미로 그린다(`StrictMode`, 앱의 QueryClient, 메모리 라우터). 시간은 fake timer로 흘리고, 요청은 mock 함수가 불린 횟수와 인자로 확인한다.
2. 기준 버전 테스트 가운데 "다시 보내지 않고 안내, 다시 누르면 새 키"를 기대하던 것은 `verification.md` '기준 버전 플랫폼 시나리오 가운데 바뀌는 것' 표에서 '결제 시작이 계약에 없는 `code`나 모양이 어긋난 성공 응답을 받으면 새 결제 멱등 키로 보내던 동작' 줄의 '고침'대로 고친다.
3. `src/api/payments.ts`의 `classifyStartError`가 결제 시작의 계약에 없는 `code`를 다시 보낼 수 있음으로 분류하게 한다. `src/hooks/usePayments.ts`는 결제 시작의 모양이 어긋난 성공 응답을 다시 보낼 수 있음으로 다룬다. 결제 시작을 기다리던 화면이 사라진 경우의 분류는 지금대로 둔다.
4. 안내 문구와 주문 내역 링크는 `usePaymentStarter.ts`가 지금 결과를 모를 때 보이는 것을 그대로 쓴다.

## 주의사항

- 하지 마라: 결제 시작의 계약 밖 응답에 오류 화면을 보이거나 새 키로 바꾸기. 이유: '보낸 요청의 결과를 모름'이 먼저이고 계약이 같은 키로 다시 보내는 것을 허용한다(`data-layer.md` '응답 분류').
- 하지 마라: 모양이 어긋난 성공 응답의 금액이나 상태로 결제창을 열기. 이유: 확인되지 않은 금액으로 결제창이 열린다.
- 하지 마라: `PAYMENT_PG_NOT_SUPPORTED`·`PAYMENT_IDEMPOTENCY_KEY_CONFLICT`·`PAYMENT_RESULT_PENDING`의 새 키 처리를 바꾸기. 이유: 기준 버전 그대로다.
- 하지 마라: 테스트 이름·주석에 spec 내부 ID(`P-FR-…`, `P-SCN-…`, `F01-…`)를 쓰기. 이유: spec은 작업 뒤 `_archive`로 옮겨져 코드에서 뜻을 잃는다.
- 하지 마라: 화면 component(테스트 파일 제외)에서 `src/mocks/`를 가져오기. 이유: 서버를 연결할 때 hook 안만 바꾸기로 했다(`code-structure.md` '데모 단계').
- 하지 마라: 설계에 없는 예외를 임의로 처리하기. 이유: `common-handling.md` '코드를 쓰다 만난 예외' 표가 처리와 멈출 조건을 정한다. 공통 처리를 따른 것만 `common-handling-checks.md`에 적는다.

## Acceptance Criteria

```bash
npx vitest run src/api/payments.test.ts src/hooks/usePayments.test.ts src/pages/payments src/pages/orders/OrderSheetPage.test.tsx
```
