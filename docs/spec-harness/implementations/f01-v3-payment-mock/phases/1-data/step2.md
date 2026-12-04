# Step 2 — payment-contract-types

> **헤더 문자열을 바꾸지 마라.** `## Acceptance Criteria`는 검증 스크립트가 정확히 이 문자열로 찾고,
> 코드블록은 ` ```bash ` 또는 ` ```sh `만 인정한다. 어긋나면 AC가 0개로 읽혀 검증이 실패로 처리된다.

## 목표

결제 계약의 타입과 응답 검사·분류를 만들고 옛 결제 함수를 지운다.

## 관련 문서

> 구현 전에 **읽을** 문서. 확인할 대상은 아래 `## 검증 대상`에 적는다.

- `docs/spec-harness/implementations/f01-v3-payment-mock/upstream/openapi.yaml` — 결제 시작·승인 요청·결제 상태 조회·진행 중인 주문의 요청·응답 형태
- `docs/spec-harness/implementations/f01-v3-payment-mock/upstream/contract.md` — 요청별 오류 코드
- `docs/spec-harness/implementations/f01-v3-payment-mock/data-layer.md` — 'API 클라이언트'
- `src/api/payments.ts`, `src/api/orders.ts`
- `docs/conventions/common-handling.md` — '코드를 쓰다 만난 예외'
- `docs/spec-harness/implementations/f01-v3-payment-mock/common-handling-checks.md` — 먼저 읽는다. 공통 처리를 따랐으면 여기 적는다

## 검증 대상

> 이 step이 확인하는 시나리오. 괄호에 그 시나리오가 나온 요구사항·완료 기준을 적는다.
> 시나리오로 표현되지 않는 step(순수 리팩터·마이그레이션)은 요구를 직접 적거나 "기존 동작 유지"를 쓴다.

- P-SCN-025 `readyPayment`와 `approveNaverpay`가 코드에 없다 (P-FR-005)
- P-SCN-032 승인 요청의 어긋난 성공 응답을 결과를 모름으로, 결제 상태 조회의 어긋난 응답을 조회 실패로 나누는 검사 (P-FR-007, F01-FR-022)
- P-SCN-020 결제 시작의 모양이 어긋난 성공 응답과 계약에 없는 `code`를 가르는 검사 (P-FR-010, F01-FR-006)
- P-SCN-010 다른 요청에만 있는 오류 `code`를 계약에 없는 응답으로 보는 분류 (P-FR-007)

## 구현 지시

> 인터페이스와 핵심 제약 위주로 적고 내부 구현은 고정하지 않는다.

1. 위 검증 대상을 `src/api/payments.test.ts`로 먼저 옮긴다. 계약의 각 오류 코드, 다른 요청에만 있는 `code`, 모양이 어긋난 응답을 경우로 넣는다.
2. `src/api/payments.ts`에서 `readyPayment`·`approveNaverpay`를 지우고 계약 타입을 둔다. `Payment`는 상태로 가르는 union이다(`failureReason`은 `FAILED`에만, `refundAmount`는 `REJECTED`에만).
3. 같은 파일에 서버가 `code`를 실어 거절한 것을 나타내는 `PaymentError`와 요청별 오류 코드 목록을 둔다. 계약에 없는 `code`는 그 요청의 오류 목록에 없는 `code`다.
4. 같은 파일에 순수 함수로 응답 검사와 분류를 둔다. 규칙은 `data-layer.md` 'API 클라이언트'를 따른다.
   - 결제 시작 성공 응답의 모양 검사
   - 승인 요청 응답을 상태, 결제사 장애, 결과를 모름, 그 밖의 거절 넷으로 나누기
   - 결제 상태 조회 응답의 모양 검사
   - `code`를 싣지 않은 오류 응답은 응답을 못 받은 것으로 본다
5. `src/api/orders.ts`에 진행 중인 주문 타입을 더한다.
6. 설계에 없는 예외를 만나면 `common-handling.md` '코드를 쓰다 만난 예외' 표 순서대로 처리한다. 계약과 부딪히거나 '그 밖'이거나 돈·데이터·권한에 피해가 있으면 `blocked`로 멈추고, 공통 처리를 따른 것만 `common-handling-checks.md`에 적는다.

## 주의사항

- 하지 마라: 결제 API를 부르는 함수(`apiClient` 호출)를 만들기. 이유: 실제 호출은 결제 서버 연결 구현 spec이 만들고, 쓰이지 않는 코드를 미리 두지 않는다.
- 하지 마라: `src/api/client.ts`, `src/store/authStore.ts`, `src/hooks/useAuth.ts`, `src/api/products.ts`, `src/mocks/products.ts`, 관리자 화면 파일을 고치기. 이유: 이번 범위 밖이다.
- 하지 마라: 테스트 이름·주석에 spec·ADR 내부 ID(`P-FR-…`, `P-SCN-…`, `F01-…`, `ADR-L…`)를 쓰기. 이유: spec은 작업 뒤 `_archive`로 옮겨져 코드에서 뜻을 잃는다.

## Acceptance Criteria

```bash
npm test -- src/api/payments.test.ts
npm test
npm run build
npm run lint
# expect: 1
grep -rqE "readyPayment|approveNaverpay" src
```
