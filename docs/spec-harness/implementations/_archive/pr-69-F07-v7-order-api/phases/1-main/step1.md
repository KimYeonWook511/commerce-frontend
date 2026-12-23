# Step 1 — order-api

> **헤더 문자열을 바꾸지 마라.** `## Acceptance Criteria`는 검증 스크립트가 정확히 이 문자열로 찾고,
> 코드블록은 ` ```bash ` 또는 ` ```sh `만 인정한다. 어긋나면 AC가 0개로 읽혀 검증이 실패로 처리된다.

## 목표

주문 생성·진행 중인 주문 조회·기존 주문 포기를 서버 계약대로 요청하고, 응답을 검사하고, 실패를 나누는 API 함수를 만든다. 화면과 hook은 아직 mock 그대로다.

## 관련 문서

> 구현 전에 **읽을** 문서. 확인할 대상은 아래 `## 검증 대상`에 적는다.

- `docs/spec-harness/implementations/F07-v7-order-api/common-handling-checks.md` — **먼저 읽는다.** 공통 처리를 따를 때마다 여기 적는다
- `docs/conventions/common-handling.md` — '유형', '코드를 쓰다 만난 예외'
- `docs/conventions/code-structure.md` — 상태 관리, API 호출, 데모 단계, 플랫폼 독립 레이어, 테스트
- `docs/spec-harness/implementations/F07-v7-order-api/verification.md` — 아래 검증 대상의 시나리오 전문과 확인 방법
- `docs/spec-harness/implementations/F07-v7-order-api/data-layer.md` — 전체
- `docs/spec-harness/implementations/F07-v7-order-api/spec.md` — P-FR-001 ~ P-FR-003, P-FR-008
- `docs/spec-harness/implementations/F07-v7-order-api/plan.md` — '구조 결정'
- `docs/spec-harness/implementations/F07-v7-order-api/upstream/contract.md`, `docs/spec-harness/implementations/F07-v7-order-api/upstream/openapi.yaml` — 주문 생성, 진행 중인 주문, 기존 주문 포기, 오류
- `docs/adr/20261223-pr66-request-as-member.md` — 로그인이 필요한 요청을 보내는 규칙
- `src/api/client.ts`, `src/api/client.test.ts`, `src/api/errors.ts`, `src/api/orders.ts`, `src/api/orders.test.ts`, `src/hooks/useOrders.ts`
- `src/api/products.ts`, `src/api/products.test.ts` — 이 저장소에서 응답 껍데기를 검사하고 실패를 바꿔 던지는 방식
- `src/test/authServer.ts`, `src/test/member.ts`, `src/test/tab.ts` — 가짜 서버와 로그인 도우미

## 검증 대상

> 이 step이 확인하는 시나리오. 괄호에 그 시나리오가 나온 요구사항·완료 기준을 적는다. 테스트로는 이 요약이 아니라 `verification.md`에 적힌 조건과 결과 가운데 이 step이 만드는 부분에 해당하는 것을 빠짐없이 옮긴다.

- F07-SCN-001 api: 상품·수량, 본 금액, 주문 경로와 `Idempotency-Key`를 실어 보내고 계약의 항목을 받는다 (F07-FR-001, F07-FR-006, F07-SC-001)
- F07-SCN-030 api: 주문 생성이 `UNAUTHORIZED`를 받으면 재발급 뒤 같은 내용과 같은 주문 멱등 키로 한 번만 다시 나간다 (F07-FR-009, F07-FR-015, F07-SC-007)
- F07-SCN-038 api: 진행 중인 주문의 항목을 받고, `order`가 `null`이면 없음이며, `pendingPaymentNumber`는 있을 때만 읽는다 (F07-FR-016)
- P-SCN-002 api: 보내기 전이나 재발급을 기다리는 동안 다른 회원으로 바뀌면 세 요청이 나가지 않는다 (P-FR-001)
- P-SCN-003 api: 10초 안에 응답이 없으면 응답을 받지 못한 것이다 (P-FR-002)
- P-SCN-004 api: 응답 검사 조건을 어긴 성공 응답과 계약에 없는 `code`를 받아들이지 않고, 던진 오류에 토큰이 없다 (P-FR-003)
- P-SCN-009 api: 재발급을 기다리는 동안 확인 함수가 거짓이 되면 요청이 나가지 않는다 (P-FR-008)

## 구현 지시

> 인터페이스와 핵심 제약 위주로 적고 내부 구현은 고정하지 않는다.

1. 위 검증 대상을 `src/api/orders.test.ts`와 `src/api/client.test.ts`에 테스트로 먼저 옮긴다. '응답 검사' 표의 값마다 어긋난 응답을 하나 이상, '오류' 표의 줄마다 테스트를 하나 이상 둔다.
2. `src/api/errors.ts`에 `NoResponseError`와 `RequestAbandonedError`를 만든다. `RequestAbandonedError`는 `src/hooks/useOrders.ts`에 있던 것을 옮긴다.
3. `requestAsMember`의 세 번째 인자에 선택 항목 `isWanted?: () => boolean`을 더한다. 첫 전송과 재발급 뒤 재전송 모두, 재발급이 끝나고 보내기 직전에 불러 `false`면 `RequestAbandonedError`를 던지고 보내지 않는다. 주지 않으면 지금과 같다.
4. `src/api/memberRequest.ts`에 `requestAsMember`로 보내고, 정한 성공 상태와 `code: 'SUCCESS'`를 확인해 `data`를 돌려주는 함수를 만든다. 10초 제한을 여기서 건다. `code`가 있는 오류 응답을 `OrderError`나 `PaymentError`로 바꾸는 방법은 부르는 쪽이 준다. 결제도 이 함수를 쓴다. `UNAUTHORIZED`는 `code`가 있는 오류 응답이지만 `LoginError('unavailable')`로 바꾼다. 원래 axios 오류를 `cause`로 달지 않는다.
5. `OrderError`의 메시지 기본값을 받은 `code`가 아니라 정한 문구로 바꾼다. `code`는 속성에만 둔다. 계약에 없는 `code`를 받은 오류의 `message`와 `stack`에 그 값이 없는지 테스트한다.
6. `src/api/orders.ts`에 `createOrder(memberId, body, idempotencyKey, options)`, `getInProgressOrder(memberId)`, `abandonOrder(memberId, orderId, options)`를 만든다. `options`는 `isWanted`를 받는다. 셋 다 `resend: true`다. 이미 있는 `parse…` 함수로 `data`를 검사하고, 진행 중인 주문은 `data`가 객체인지 본 뒤 `data.order`를 검사한다.
7. `orderFailureOf`가 `LoginError`, `NoResponseError`, `RequestAbandonedError`를 '오류' 표대로 `retryable`로 분류하는지 확인한다. 지금의 `classifyOrderError`가 `OrderError`가 아닌 오류를 `retryable`로 보므로 분류 코드를 새로 만들지 않는다.
8. 설계에 없는 예외를 만나면 `docs/conventions/common-handling.md`의 '코드를 쓰다 만난 예외' 표 순서대로 처리한다. `blocked`로 멈출지는 그 표가 정하고, 공통 처리를 따른 것만 그때마다 `common-handling-checks.md`에 적는다.

## 주의사항

- 하지 마라: `apiClient`의 기본값에 제한 시간을 두기. 이유: 다른 기능의 요청에도 걸린다.
- 하지 마라: 이미 나간 요청을 `AbortSignal`로 취소하기. 이유: 서버가 처리했는지 알 수 없는 요청이 늘어난다.
- 하지 마라: hook과 화면의 동작을 바꾸기. `RequestAbandonedError`를 가져오는 곳만 바꾼다. 이유: 이 step은 요청 함수만 만든다.
- 하지 마라: 서버에서 받은 `code`나 응답 값, 토큰, 이메일, 결제 키를 오류 메시지나 console에 넣기. 이유: 남의 눈에 보이는 곳에 개인정보와 결제 정보가 남는다.
- 하지 마라: `src/api/`, `src/hooks/`, `src/store/`, `src/mocks/`에서 `window`·`document`·`navigator`를 쓰기. 이유: 이 폴더들은 React Native에서 다시 쓴다.
- 하지 마라: 테스트 이름·주석에 spec·ADR 내부 ID(`F07-…`, `F01-…`, `P-FR-…`, `P-SCN-…`)를 쓰기. 이유: spec은 작업 뒤 `_archive`로 옮겨져, 코드에 남은 ID가 무엇을 가리키는지 알기 어려워진다.
- 하지 마라: `docs/spec-harness/implementations/F07-v7-order-api/upstream/`을 고치기. 이유: 가져온 기능 spec은 읽기만 한다.
- 하지 마라: `docs/architecture.md`, `docs/conventions/`, `docs/adr/`, `CLAUDE.md`를 고치기. 이유: 루트 문서는 모든 step이 끝난 뒤 한 번에 고친다.
- 하지 마라: 개발 서버나 백엔드 서버를 띄우거나 실제 서버와 결제사로 요청을 보내기. 이유: 사용자의 로컬 데이터가 바뀐다. 브라우저 확인은 메인 에이전트가 한다.
- 하지 마라: `.env.development.local`을 읽거나 고치거나 출력하기. 이유: 사용자의 키가 들어 있다.

## Acceptance Criteria

```bash
npm test -- src/api/orders.test.ts src/api/client.test.ts src/hooks/useOrders.test.ts
npm test
npm run build
npm run lint
test -f src/api/memberRequest.ts
# expect: 1
grep -n 'class RequestAbandonedError' src/hooks/useOrders.ts
# expect: 1
grep -rnE "from '.*/mocks/" src/pages src/components --include='*.tsx' --include='*.ts' --exclude='*.test.tsx' --exclude='*.test.ts'
# expect: 1
grep -rnE '\b(window|document|navigator)\b' src/api src/hooks src/store src/mocks --include='*.ts' --exclude='*.test.ts'
# expect: 1
grep -rnE 'F0[0-9]-|P-FR-|P-SCN-' src
```
