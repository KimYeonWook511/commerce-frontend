# Step 1 — payment-api-and-record

> **헤더 문자열을 바꾸지 마라.** `## Acceptance Criteria`는 검증 스크립트가 정확히 이 문자열로 찾고,
> 코드블록은 ` ```bash ` 또는 ` ```sh `만 인정한다. 어긋나면 AC가 0개로 읽혀 검증이 실패로 처리된다.

## 목표

결제 시작·승인 요청·결제 상태 조회를 서버 계약대로 요청하는 API 함수를 만들고, 승인 요청 기록에 '처리되지 않음' 상태(`NOT_PROCESSED`)와 주문 번호를 더한다. hook은 아직 mock을 부른다.

## 관련 문서

> 구현 전에 **읽을** 문서. 확인할 대상은 아래 `## 검증 대상`에 적는다.

- `docs/spec-harness/implementations/F01-v5-payment-api/common-handling-checks.md` — **먼저 읽는다.** 공통 처리를 따를 때마다 여기 적는다
- `docs/conventions/common-handling.md` — '유형', '코드를 쓰다 만난 예외'
- `docs/conventions/code-structure.md` — 상태 관리, API 호출, 데모 단계, 플랫폼 독립 레이어, 테스트
- `docs/spec-harness/implementations/F01-v5-payment-api/verification.md` — 아래 검증 대상의 시나리오 전문과 확인 방법
- `docs/spec-harness/implementations/F01-v5-payment-api/data-layer.md` — 'API 클라이언트', '요청 규칙 지키기', '기기 저장'
- `docs/spec-harness/implementations/F01-v5-payment-api/spec.md` — P-FR-001 ~ P-FR-003, P-FR-015
- `docs/spec-harness/implementations/F01-v5-payment-api/upstream/contract.md`, `docs/spec-harness/implementations/F01-v5-payment-api/upstream/openapi.yaml` — 결제 시작, 승인 요청, 결제 상태 조회, 오류
- `docs/spec-harness/implementations/F07-v7-order-api/data-layer.md` — '오류'
- `docs/adr/20261204-pr46-approval-send-record-in-local-storage.md` — 승인 요청 기록의 규칙
- `src/api/memberRequest.ts`, `src/api/orders.ts`, `src/api/orders.test.ts` — 같은 방식으로 만든 주문 요청
- `src/api/payments.ts`, `src/api/payments.test.ts`, `src/store/paymentApprovalStore.ts`, `src/store/paymentApprovalStore.test.ts`, `src/hooks/usePayments.ts`, `src/components/payment/usePaymentStarter.ts`

## 검증 대상

> 이 step이 확인하는 시나리오. 괄호에 그 시나리오가 나온 요구사항·완료 기준을 적는다. 테스트로는 이 요약이 아니라 `verification.md`에 적힌 조건과 결과 가운데 이 step이 만드는 부분에 해당하는 것을 빠짐없이 옮긴다.

- F01-SCN-001 api: 주문 번호, `TOSSPAYMENTS`, `Idempotency-Key`를 실어 보내고 결제 번호와 결제 금액을 받는다 (F01-FR-001, F01-SC-001)
- F01-SCN-041 api: 웹은 `TOSSPAYMENTS`만 싣는다 (F01-FR-015, F01-SC-009)
- P-SCN-002 api: 회원이 바뀌었으면 세 요청이 나가지 않고, 승인 요청은 `UNAUTHORIZED`를 받아도 다시 나가지 않으며, 결제 시작과 조회는 한 번 다시 나간다 (P-FR-001, P-FR-002)
- P-SCN-012 api: 응답 검사 조건을 어긴 응답을 받아들이지 않고, 던진 오류에 결제 키, 토큰, 받은 `code`가 없다 (P-FR-004)
- P-SCN-017 api: 세 요청이 10초 안에 응답이 없으면 응답을 받지 못한 것이다 (P-FR-003)
- `data-layer.md`의 '기기 저장' 전이표에서 store가 맡는 전이 (F01-FR-022, P-FR-011)

## 구현 지시

> 인터페이스와 핵심 제약 위주로 적고 내부 구현은 고정하지 않는다.

1. 위 검증 대상을 `src/api/payments.test.ts`와 `src/store/paymentApprovalStore.test.ts`에 테스트로 먼저 옮긴다.
2. `src/api/payments.ts`에 `startPayment(memberId, body, idempotencyKey, options)`, `approvePayment(memberId, paymentNumber, body)`, `getPayment(memberId, paymentNumber)`를 `src/api/memberRequest.ts`의 함수를 써서 만든다. `resend`는 `data-layer.md`의 'API 클라이언트' 표대로다. 결제 시작만 `isWanted`를 받는다. 결제 번호는 `encodeURIComponent`로 경로에 넣는다.
3. `ApprovalOutcome`에 `{ kind: 'notProcessed' }`를 더하고, `classifyApprovalError`가 `LoginError`를 이것으로 분류한다. `UNAUTHORIZED`를 결과를 모름으로 본다는 주석도 고친다. `PaymentError`의 메시지 기본값은 받은 `code`가 아니라 정한 문구로 바꾸고 `code`는 속성에만 둔다. `classifyStartError`와 `classifyPaymentQueryError`의 분류는 바꾸지 않는다.
4. `paymentApprovalStore.ts`에 상태 `NOT_PROCESSED`를 더한다. 갖는 값은 `UNKNOWN`과 같다. 요청 id가 같을 때만 `NOT_PROCESSED`로 바꾸는 함수와 한 주문의 `TO_SEND`만 지우는 함수를 둔다. `TO_SEND`에는 주문 번호를 함께 쓴다(`markToSend(paymentNumber, orderId)`). 주문 번호가 양의 정수가 아닌 `TO_SEND`는 없는 것으로 본다.
5. `src/hooks/usePayments.ts`의 `settleApproval`이 `notProcessed`를 전이표대로 처리한다. `PG_UNAVAILABLE`(결제사 장애)로 바꿀 수 있는 '보내기 직전 값'에 `NOT_PROCESSED`도 더한다. `usePaymentStarter.ts`는 `markToSend`에 주문 번호를 넘긴다. 화면에 보이는 것은 뒤 step에서 바꾼다.
6. 설계에 없는 예외를 만나면 `docs/conventions/common-handling.md`의 '코드를 쓰다 만난 예외' 표 순서대로 처리한다. `blocked`로 멈출지는 그 표가 정하고, 공통 처리를 따른 것만 그때마다 `common-handling-checks.md`에 적는다.

## 주의사항

- 하지 마라: 승인 요청에 `resend: true`나 `isWanted`를 주기. 이유: 승인 요청은 구매자가 고를 때만 다시 나가고, 화면을 떠나도 결과를 받아 기록해야 한다.
- 하지 마라: 이미 있는 기록 값의 이름과 `localStorage`의 key를 바꾸기. 이유: 결제를 확인하던 구매자의 기록을 읽지 못한다.
- 하지 마라: 서버에서 받은 `code`나 응답 값, 토큰, 이메일, 결제 키를 오류 메시지나 console에 넣기. 이유: 남의 눈에 보이는 곳에 개인정보와 결제 정보가 남는다.
- 하지 마라: `src/api/`, `src/hooks/`, `src/store/`, `src/mocks/`에서 `window`·`document`·`navigator`를 쓰기. 이유: 이 폴더들은 React Native에서 다시 쓴다.
- 하지 마라: 테스트 이름·주석에 spec·ADR 내부 ID(`F07-…`, `F01-…`, `P-FR-…`, `P-SCN-…`)를 쓰기. 이유: spec은 작업 뒤 `_archive`로 옮겨져, 코드에 남은 ID가 무엇을 가리키는지 알기 어려워진다.
- 하지 마라: `docs/spec-harness/implementations/F01-v5-payment-api/upstream/`을 고치기. 이유: 가져온 기능 spec은 읽기만 한다.
- 하지 마라: `docs/architecture.md`, `docs/conventions/`, `docs/adr/`, `CLAUDE.md`를 고치기. 이유: 루트 문서는 모든 step이 끝난 뒤 한 번에 고친다.
- 하지 마라: 개발 서버나 백엔드 서버를 띄우거나 실제 서버와 결제사로 요청을 보내기. 이유: 사용자의 로컬 데이터가 바뀐다. 브라우저 확인은 메인 에이전트가 한다.
- 하지 마라: `.env.development.local`을 읽거나 고치거나 출력하기. 이유: 사용자의 키가 들어 있다.

## Acceptance Criteria

```bash
npm test -- src/api/payments.test.ts src/store/paymentApprovalStore.test.ts src/hooks/usePaymentApproval.test.ts
npm test
npm run build
npm run lint
grep -q "'NOT_PROCESSED'" src/store/paymentApprovalStore.ts
grep -q 'encodeURIComponent' src/api/payments.ts
# expect: 1
grep -rnE "from '.*/mocks/" src/pages src/components --include='*.tsx' --include='*.ts' --exclude='*.test.tsx' --exclude='*.test.ts'
# expect: 1
grep -rnE '\b(window|document|navigator)\b' src/api src/hooks src/store src/mocks --include='*.ts' --exclude='*.test.ts'
# expect: 1
grep -rnE 'F0[0-9]-|P-FR-|P-SCN-' src
```
