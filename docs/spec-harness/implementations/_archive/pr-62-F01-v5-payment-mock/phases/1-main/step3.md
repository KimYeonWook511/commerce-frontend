# Step 3 — query-outside-contract

> **헤더 문자열을 바꾸지 마라.** `## Acceptance Criteria`는 검증 스크립트가 정확히 이 문자열로 찾고,
> 코드블록은 ` ```bash ` 또는 ` ```sh `만 인정한다. 어긋나면 AC가 0개로 읽혀 검증이 실패로 처리된다.

## 목표

결제 상태 조회가 계약에 없는 오류 `code`나 모양이 어긋난 성공 응답을 받으면 '그 밖'으로 나누고, 결제 상태도 승인 요청의 답도 아직 보이지 못한 화면만 오류 화면을 보인다. 나머지 화면은 지금 화면을 두고, 끝나지 않은 상태나 결과를 모르는 화면이면 조회를 이어 간다.

## 관련 문서

> 구현 전에 **읽을** 문서. 확인할 대상은 아래 `## 검증 대상`에 적는다.

- `docs/spec-harness/implementations/F01-v5-payment-mock/data-layer.md` — '응답 분류'(정본), '캐시 · 오프라인'
- `docs/spec-harness/implementations/F01-v5-payment-mock/screens.md` — '화면별 상태'의 오류 화면·아직 확인하지 못함·보이던 상태 그대로 줄
- `docs/spec-harness/implementations/F01-v5-payment-mock/spec.md` — P-FR-003
- `docs/spec-harness/implementations/F01-v5-payment-mock/verification.md` — 아래 검증 대상 시나리오 전문과 '기준 버전 플랫폼 시나리오 가운데 바뀌는 것' 표의 '결제 상태 조회가 다른 요청에만 있는 오류 `code`를 받으면 불러오지 못했다고 보이던 동작' 줄과 '모양이 어긋난 성공 응답을 조회 실패로 보던 동작' 줄
- `src/api/payments.ts`, `src/api/payments.test.ts` — `classifyPaymentQueryError`, `parsePayment`
- `src/hooks/usePayments.ts`, `src/hooks/usePayments.test.ts`, `src/hooks/usePaymentApproval.test.ts` — `fetchPayment`의 다시 부르기, `usePayment`의 다음 조회 예약
- `src/pages/payments/PaymentResultPage.tsx`, `src/pages/payments/PaymentResultPage.test.tsx` — `selectView`
- `src/pages/orders/OrderDetailPage.tsx` — 주문 화면이 '그 밖'을 받으면 그리는 중에 오류를 던지는 방식. 같은 방식을 쓴다
- `src/router/index.tsx`, `src/main.tsx`, `src/logError.ts` — `errorElement`(`ErrorPage`)와 console 기록
- `docs/spec-harness/implementations/F01-v5-payment-mock/common-handling-checks.md` — 먼저 읽는다. 공통 처리를 따랐으면 여기 적는다
- `docs/conventions/common-handling.md` — '코드를 쓰다 만난 예외'
- `docs/conventions/code-structure.md` — 화면은 hook으로만 데이터를 받고, 화면에서 `src/mocks/`를 가져오지 않는다

## 검증 대상

> 이 step이 확인하는 시나리오. 괄호에 그 시나리오가 나온 요구사항·완료 기준을 적는다.

- P-SCN-005 결제 상태를 아직 보이지 못한 화면은 오류 화면과 console 기록, 확인 중이나 결제 대기를 보이던 화면은 그 상태를 두고 다음 조회가 `SUCCEEDED`면 완료로, 완료를 보이던 화면은 완료 그대로, 결과를 모르거나 결제사 장애 기록인 화면은 아직 확인하지 못함을 두고 다음 조회가 `SUCCEEDED`면 완료로 바뀐다. 화면을 두는 경우에도 console에 남는다 (P-FR-003, F01-FR-009, F01-FR-022)
- F01-SCN-076 승인 요청의 결과를 모르면 조회한 결과가 결제 대기면 아직 확인하지 못함을 보이다가, 상태가 바뀌면 그 상태를 보인다 (F01-FR-022, F01-SC-012)
- F01-SCN-072 결제사 장애 안내와 다시 보내기·다시 결제하는 부분 — 기존 동작 유지 (F01-FR-022)
- F01-SCN-073 결제사 장애를 받은 화면을 새로고침하거나 다른 탭에서 열어도 승인 요청이 나가지 않는다 — 기존 동작 유지 (F01-FR-022, F01-SC-012)
- F01-SCN-075 결제사 장애 응답을 받지 못한 화면을 다시 열면 아직 확인하지 못함과 다시 보내기 — 기존 동작 유지 (F01-FR-022, F01-SC-012)
- F01-SCN-078 결과를 모르는 채 다시 보낸 승인 요청이 결제사 장애를 받으면 아직 확인하지 못함 — 기존 동작 유지 (F01-FR-022)
- F01-SCN-081 결제 상태 조회와 승인 요청의 `PAYMENT_NOT_FOUND` — 기존 동작 유지 (F01-FR-018)
- F01-SCN-085 결제 상태 `EXPIRED`는 끝난 결제 — 기존 동작 유지 (F01-FR-012)
- F01-SCN-055 받아들이지 않음은 실패와 구분되는 안내와 돌려줄 금액 — 기존 동작 유지 (F01-FR-016, F01-SC-010)
- F01-SCN-061 받아들이지 않음인 결제 결과 화면에서 다시 결제해 완료를 본다 — 기존 동작 유지 (F01-FR-013, F01-SC-006)
- F01-SCN-007 실패의 거절 사유를 받은 그대로 보인다 — 기존 동작 유지 (F01-FR-013, F01-SC-006)
- F01-SCN-087 인증 뒤 승인 요청의 답을 받기 전에는 승인 확인 중 — 기존 동작 유지 (F01-FR-003)
- F01-SCN-079 승인 요청의 `INVALID_REQUEST`는 요청을 처리할 수 없음 — 기존 동작 유지 (F01-FR-001, F01-FR-003)
- F01-SCN-084 승인 요청의 `ORDER_NOT_PAYABLE`은 더 결제할 수 없음을 보이고, 그 뒤 결제 상태 조회가 계약에 없는 응답을 받아도 그 안내가 그대로다 (F01-FR-011, P-FR-003)
- F01-SCN-085 승인 요청의 `PAYMENT_ATTEMPT_CLOSED`는 끝난 결제를 보이고, 그 뒤 결제 상태 조회가 계약에 없는 응답을 받아도 그 안내가 그대로다 (F01-FR-012, P-FR-003)

## 구현 지시

> 인터페이스와 핵심 제약 위주로 적고 내부 구현은 고정하지 않는다.

1. 위 검증 대상을 테스트로 먼저 옮긴다. `parsePayment`·`classifyPaymentQueryError` 단위 테스트와 `PaymentResultPage`의 화면 테스트(오류 화면은 앱의 라우터로 그려 `ErrorPage`가 보이는지, console 기록은 `console.error` spy로 확인)를 쓴다. 테스트는 대상 파일 옆 `*.test.ts(x)`에 두고 `src/test/`의 도우미로 그린다(`StrictMode`, 앱의 QueryClient, 메모리 라우터). 시간은 fake timer로 흘리고, 요청은 mock 함수가 불린 횟수와 인자로 확인한다.
2. 기준 버전 테스트 가운데 바뀌는 것은 `verification.md` '기준 버전 플랫폼 시나리오 가운데 바뀌는 것' 표에서 '결제 상태 조회가 다른 요청에만 있는 오류 `code`를 받으면 불러오지 못했다고 보이던 동작' 줄과 '모양이 어긋난 성공 응답을 조회 실패로 보던 동작' 줄의 '고침'대로 고친다.
3. `src/api/payments.ts`의 결제 상태 조회 오류 분류에 '그 밖'을 더한다. 계약에 없는 `code`는 '그 밖', `INTERNAL_ERROR`와 `code` 없는 오류와 응답 없음은 지금대로 조회 실패다. 모양이 어긋난 성공 응답(계약에 없는 상태값, `REJECTED`인데 돌려줄 금액이 없음, 결제 번호가 다름)도 '그 밖'으로 돌려준다.
4. `src/hooks/usePayments.ts`는 '그 밖'을 다시 부르지 않는다. 끝나지 않은 상태(`PENDING`·`READY`)를 보이던 화면과 결과를 모르는 화면의 다음 조회 예약은 지금대로 이어 간다.
5. `PaymentResultPage.tsx`는 결제 상태 조회가 '그 밖'을 받았을 때 두 경우로 나눈다.
   - 결제 상태도 승인 요청의 답(거절·결제사 장애·받은 상태)도 아직 보이지 못했고, 결과를 모르거나 기록이 결제사 장애인 화면도 아니면 그리는 중에 오류를 던진다.
   - 이미 결제 상태나 승인 요청의 답을 보이던 화면, 결과를 모르거나 기록이 결제사 장애인 화면은 지금 화면을 두고 console에 오류를 남긴다.
   - 어느 경우든 받은 '그 밖' 응답의 값으로 화면 상태를 바꾸지 않는다.

## 주의사항

- 하지 마라: '그 밖'을 받았다고 이어 조회를 멈추기. 이유: 확인 중이거나 결과를 모르는 결제는 상태가 바뀔 때까지 이어 조회한다(F01-FR-009, F01-FR-022).
- 하지 마라: '그 밖' 응답 때문에 승인 요청 기록을 지우기. 이유: 결과를 모르는 상태를 잃으면 승인 요청이 다시 나갈 수 있다(F01-FR-022).
- 하지 마라: console에 결제 키·토큰을 남기기. 이유: `common-handling.md` '그 밖'과 `data-layer.md` '기기 저장'이 금지한다.
- 하지 마라: 테스트 이름·주석에 spec 내부 ID(`P-FR-…`, `P-SCN-…`, `F01-…`)를 쓰기. 이유: spec은 작업 뒤 `_archive`로 옮겨져 코드에서 뜻을 잃는다.
- 하지 마라: 화면 component(테스트 파일 제외)에서 `src/mocks/`를 가져오기. 이유: 서버를 연결할 때 hook 안만 바꾸기로 했다(`code-structure.md` '데모 단계').
- 하지 마라: 설계에 없는 예외를 임의로 처리하기. 이유: `common-handling.md` '코드를 쓰다 만난 예외' 표가 처리와 멈출 조건을 정한다. 공통 처리를 따른 것만 `common-handling-checks.md`에 적는다.

## Acceptance Criteria

```bash
npx vitest run src/api/payments.test.ts src/hooks src/pages/payments
```
