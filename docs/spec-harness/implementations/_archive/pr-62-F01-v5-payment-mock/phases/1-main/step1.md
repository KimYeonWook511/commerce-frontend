# Step 1 — mock-unsettled-outcome

> **헤더 문자열을 바꾸지 마라.** `## Acceptance Criteria`는 검증 스크립트가 정확히 이 문자열로 찾고,
> 코드블록은 ` ```bash ` 또는 ` ```sh `만 인정한다. 어긋나면 AC가 0개로 읽혀 검증이 실패로 처리된다.

## 목표

mock 결제창의 '확인 중'과 함께 고르는 결과에 '확정되지 않음'을 더하고, 선택지 문구를 바꾼다. 결과 화면 문구에 확정 시간이 없는지 확인한다.

## 관련 문서

> 구현 전에 **읽을** 문서. 확인할 대상은 아래 `## 검증 대상`에 적는다.

- `docs/spec-harness/implementations/F01-v5-payment-mock/data-layer.md` — 'mock' 절
- `docs/spec-harness/implementations/F01-v5-payment-mock/screens.md` — '화면별 상태'의 mock 결제창 줄
- `docs/spec-harness/implementations/F01-v5-payment-mock/spec.md` — P-FR-001, P-FR-002, Edge Cases
- `docs/spec-harness/implementations/F01-v5-payment-mock/verification.md` — 아래 검증 대상 시나리오 전문
- `src/mocks/payments.ts`, `src/mocks/payments.test.ts`, `src/mocks/orders.ts` — `MOCK_PENDING_OUTCOMES`, 확인 중을 확정하는 타이머, 주문 만료 정리
- `src/components/payment/MockCheckout.tsx`, `src/components/payment/PaymentResultNotice.tsx` — 선택지 문구와 결과 화면 문구
- `docs/spec-harness/implementations/F01-v5-payment-mock/common-handling-checks.md` — 먼저 읽는다. 공통 처리를 따랐으면 여기 적는다
- `docs/conventions/common-handling.md` — '코드를 쓰다 만난 예외'
- `docs/conventions/code-structure.md` — 화면은 hook으로만 데이터를 받고, 화면에서 `src/mocks/`를 가져오지 않는다

## 검증 대상

> 이 step이 확인하는 시나리오. 괄호에 그 시나리오가 나온 요구사항·완료 기준을 적는다.

- P-SCN-002 '확정되지 않음'으로 승인을 요청한 시도는 1시간 넘게 지나도 `PENDING`이고, 주문은 만료되지 않으며, 결제 시작·기존 주문 포기는 `PAYMENT_RESULT_PENDING`, 새 주문 만들기는 `ORDER_IN_PROGRESS`를 받는다 (P-FR-001, F01-FR-005)
- P-SCN-006 결제 결과 화면 문구에 확정 시간이 없고, mock 결제창 선택지는 확정되는 것에 10초를 적고 '확정되지 않음'에는 시간을 적지 않는다 (P-FR-002)
- F01-SCN-088 결제 대기인 시도의 주문 만료 시점을 지나면 요청 없이도 결제 상태 조회 mock이 `EXPIRED`를 준다 (F01-FR-011)
- F01-SCN-029 mock 결제창에서 확인 중과 확정되는 결과를 고르면 10초 뒤 그 결과로 확정된다 — 기존 동작 유지 (F01-FR-009)

## 구현 지시

> 인터페이스와 핵심 제약 위주로 적고 내부 구현은 고정하지 않는다.

1. 위 검증 대상을 `src/mocks/payments.test.ts`(mock)와 새로 만드는 `src/components/payment/MockCheckout.test.tsx`·`src/components/payment/PaymentResultNotice.test.tsx`의 문구 확인 테스트로 먼저 옮긴다. 테스트는 `src/test/`의 도우미로 그린다(`StrictMode`, 앱의 QueryClient, 메모리 라우터). 시간은 fake timer로 흘리고, 요청은 mock 함수가 불린 횟수와 인자로 확인한다. 새 주문 만들기 거부는 `src/mocks/orders.ts`의 함수로 확인한다.
2. `src/mocks/payments.ts`의 확인 중과 함께 고르는 결과에 '확정되지 않음'을 더한다. 결제 키에 실려 승인 요청 mock에 전달된다. 고르면 시도를 `PENDING`으로 두고 확정 타이머를 걸지 않는다. 결제 키의 결과 검사(`parseKey`)가 새 값을 받아들이게 한다.
3. `MockCheckout.tsx`의 선택 설명을 "확인 중을 고른 뒤의 결과"로, 선택지를 "10초 뒤 완료", "10초 뒤 실패", "10초 뒤 받아들이지 않음", "확정되지 않음"으로 바꾼다(`screens.md`).
4. 결과 화면 문구(`PaymentResultNotice.tsx` 등)는 바꾸지 않는다. 확정 시간을 담은 문구가 없는지만 테스트로 확인한다.

## 주의사항

- 하지 마라: '확정되지 않음'에 아주 긴 타이머를 걸어 흉내 내기. 이유: 확정되지 않는다는 것은 새로고침 전까지 `PENDING`이라는 뜻이고, 타이머는 1시간 넘게 흘리는 테스트에서 확정돼 버린다.
- 하지 마라: 확인 중인 주문의 주문 생성·포기 거부를 풀기. 이유: 가져온 기능 spec의 규칙에 따른 거부다(`spec.md` Edge Cases).
- 하지 마라: 테스트 이름·주석에 spec 내부 ID(`P-FR-…`, `P-SCN-…`, `F01-…`)를 쓰기. 이유: spec은 작업 뒤 `_archive`로 옮겨져 코드에서 뜻을 잃는다.
- 하지 마라: 화면 component(테스트 파일 제외)에서 `src/mocks/`를 가져오기. 이유: 서버를 연결할 때 hook 안만 바꾸기로 했다(`code-structure.md` '데모 단계').
- 하지 마라: 설계에 없는 예외를 임의로 처리하기. 이유: `common-handling.md` '코드를 쓰다 만난 예외' 표가 처리와 멈출 조건을 정한다. 공통 처리를 따른 것만 `common-handling-checks.md`에 적는다.

## Acceptance Criteria

```bash
npx vitest run src/mocks src/components/payment
```
