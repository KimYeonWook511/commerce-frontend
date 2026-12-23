# Step 3 — payment-hooks-to-server

> **헤더 문자열을 바꾸지 마라.** `## Acceptance Criteria`는 검증 스크립트가 정확히 이 문자열로 찾고,
> 코드블록은 ` ```bash ` 또는 ` ```sh `만 인정한다. 어긋나면 AC가 0개로 읽혀 검증이 실패로 처리된다.

## 목표

결제 hook 셋을 서버 호출로 바꾸고, 처리되지 않은 승인 요청을 결제 결과 화면에 보인다. 결제창은 아직 mock이다.

## 관련 문서

> 구현 전에 **읽을** 문서. 확인할 대상은 아래 `## 검증 대상`에 적는다.

- `docs/spec-harness/implementations/F01-v5-payment-api/common-handling-checks.md` — **먼저 읽는다.** 공통 처리를 따를 때마다 여기 적는다
- `docs/conventions/common-handling.md` — '유형', '코드를 쓰다 만난 예외'
- `docs/conventions/code-structure.md` — 상태 관리, API 호출, 데모 단계, 플랫폼 독립 레이어, 테스트
- `docs/spec-harness/implementations/F01-v5-payment-api/verification.md` — 아래 검증 대상의 시나리오 전문과 확인 방법
- `docs/spec-harness/implementations/F01-v5-payment-api/data-layer.md` — '오류', '요청 규칙 지키기', 'hook', '기기 저장'
- `docs/spec-harness/implementations/F01-v5-payment-api/screens.md` — '결제 결과 화면', '계약 오류 → 화면 반응'
- `docs/spec-harness/implementations/F01-v5-payment-api/spec.md` — '플랫폼 요구', '공통 처리로 정한 상황'
- `src/hooks/usePayments.ts`, `src/hooks/usePayments.test.ts`, `src/hooks/usePaymentApproval.test.ts`
- `src/pages/payments/PaymentResultPage.tsx`, `src/components/payment/PaymentResultNotice.tsx`, `src/components/payment/usePaymentStarter.ts`
- `src/mocks/payments.ts`, `src/test/orders.ts`, `src/test/authServer.ts`, `src/test/member.ts`

## 검증 대상

> 이 step이 확인하는 시나리오. 괄호에 그 시나리오가 나온 요구사항·완료 기준을 적는다. 테스트로는 이 요약이 아니라 `verification.md`에 적힌 조건과 결과 가운데 이 step이 만드는 부분에 해당하는 것을 빠짐없이 옮긴다.

- F01-SCN-001 화면: 결제 시작 응답의 결제 번호와 결제 금액으로 결제창을 연다 (F01-FR-001, F01-SC-001)
- F07-SCN-001, F07-SCN-003, F07-SCN-059, F07-SCN-060 결제 시작 요청이 받은 주문 번호로 나가고, 주문 생성이 거부됐거나 이미 결제된 주문이면 나가지 않는다 (F07-FR-001, F07-FR-002, F07-FR-007)
- F01-SCN-007, F01-SCN-055, F01-SCN-061 실패와 받아들이지 않음의 안내가 보이고, 다시 결제하면 새 결제 시작이 나간다 (F01-FR-003, F01-FR-013, F01-FR-016)
- F01-SCN-017 다시 보낼 때와 연달아 누를 때 같은 결제 멱등 키가 나가고, 3번 다시 보내도 받지 못하면 결제를 시작했는지 확인하지 못했다고 보인다 (F01-FR-006, F01-SC-004)
- F01-SCN-029 확인 중인 화면이 저절로 확정된 결과로 바뀐다. 조회 하나가 로그인을 확인하지 못해 실패해도 같다 (F01-FR-009)
- F01-SCN-072, F01-SCN-073 결제사 장애의 안내가 보이고, 새로고침하거나 다시 열어도 승인 요청이 나가지 않는다 (F01-FR-021, F01-FR-022, F01-SC-012)
- F01-SCN-075, F01-SCN-076 승인 요청이 10초를 넘기거나 `INTERNAL_ERROR`, 계약에 없는 응답을 받으면 다시 보내지 않고 조회해 보인다. 결제 대기면 아직 확인하지 못했다는 안내와 다시 보내기·다시 결제하기가 보이다가 상태가 바뀌면 저절로 바뀐다. 화면을 다시 열어도 승인 요청이 나가지 않는다 (F01-FR-021, F01-FR-022, F01-SC-012)
- F01-SCN-077, F01-SCN-078 승인 요청이 `UNAUTHORIZED`를 받은 때와 로그인이 끝나 보내지 못한 뒤 같은 회원으로 로그인한 때, 새로고침한 때 모두 승인 요청이 저절로 나가지 않고 처리되지 않았다고 보인다. 결과를 모르는 채 다시 보낸 요청이 `PAYMENT_PG_UNAVAILABLE`이나 `UNAUTHORIZED`를 받으면 아직 확인하지 못했다고 보인다 (F01-FR-017, F01-FR-022, F01-SC-012)
- F01-SCN-079 ~ F01-SCN-083, F01-SCN-085, F01-SCN-086 결제 시작·승인 요청·조회의 거부와 상태마다 정한 안내가 보인다 (F01-FR-005, F01-FR-006, F01-FR-010 ~ F01-FR-012, F01-FR-018)
- P-SCN-002 화면: 재발급을 기다리는 동안 주문 내역 링크가 보이고, 끝내 받지 못하면 아직 확인하지 못했다고 보이며, 조회가 결제 대기를 받으면 처리되지 않았다고 바뀐다 (P-FR-001, P-FR-002, P-FR-006)
- P-SCN-012 화면: 계약 밖 응답이면 결제창을 열지 않고 완료나 실패로 보이지 않는다. 조회가 그런 값을 받으면 앞서 보인 상태를 두고 보인 것이 없으면 오류 화면이 보이며, console에 결제 키·토큰·이메일이 없다 (P-FR-004, P-FR-014)
- `data-layer.md`의 '기기 저장' 전이표에서 hook이 맡는 전이: `NOT_PROCESSED`에서 다시 보낸 승인 요청이 결제사 장애를 받으면 `PG_UNAVAILABLE`, 또 처리되지 않으면 `NOT_PROCESSED`가 된다 (F01-FR-022, P-FR-011)
- P-SCN-014 기록이 없는 결제의 조회가 실패하면 3번 다시 부른 뒤 불러오지 못했다고 보인다 (P-FR-014)
- P-SCN-017 화면: 재발급을 기다리는 동안 화면을 떠나면 결제 시작이 나가지 않는다 (P-FR-015)

## 구현 지시

> 인터페이스와 핵심 제약 위주로 적고 내부 구현은 고정하지 않는다.

1. `src/test/orders.ts`에 결제 요청 셋에 답하는 도우미를 더한다. 주문과 같은 방법으로 결제 mock 함수(`startMockPayment`, `approveMockPayment`, `getMockPayment`)의 결과를 응답 껍데기에 담는다. 이 mock은 마지막 step에서 지운다.
2. 위 검증 대상을 hook 테스트와 화면 테스트로 옮긴다. 승인 요청이 몇 번 나갔는지는 `sentRequests()`로 센다.
3. `useStartPayment`·`usePayment`·`usePaymentApproval`이 `src/api/payments.ts`의 함수를 부른다. 승인 요청 mutation의 변수(`variables`)에 보낸 때의 회원 번호를 더한다. 결제 시작에는 화면이 남았는지를 `isWanted`로 넘기고, `StartAbandonedError` 대신 `RequestAbandonedError`를 쓴다.
4. 결제 시작이 `LoginError`를 받으면 저절로 다시 보내지 않고 결과를 모름으로 보이며, 다음에 결제하기를 누르면 같은 결제 멱등 키를 쓴다.
5. 결제 상태 조회는 `networkMode: 'always'`로 하고, `LoginError`면 그 조회 안에서 다시 부르지 않는다. `PENDING`일 때의 계속 조회와, `READY`에서 30초 동안 하는 조회(30초 조회)는 이어 간다.
6. 기록이 `NOT_PROCESSED`면 '결과를 모름'(`isResultUnknown`)으로 치지 않지만 30초 조회는 한다. 주소에 결제 키가 남아 있어도 같다. 승인 요청이 처리되지 않음으로 끝날 때마다 30초를 새로 세고, 30초가 지난 뒤 다시 보내 또 처리되지 않은 경우를 hook 테스트로 확인한다.
7. `PaymentResultNotice.tsx`에 처리되지 않음 상태와 `screens.md`의 문구를 더하고, `PaymentResultPage.tsx`의 `selectView`를 `screens.md`의 '결제 결과 화면' 표 차례에 맞춘다. 처리되지 않음에는 다시 보내기와 다시 결제를 둔다.
8. 설계에 없는 예외를 만나면 `docs/conventions/common-handling.md`의 '코드를 쓰다 만난 예외' 표 순서대로 처리한다. `blocked`로 멈출지는 그 표가 정하고, 공통 처리를 따른 것만 그때마다 `common-handling-checks.md`에 적는다.

## 주의사항

- 하지 마라: 화면에 보이는 것이 그대로인 기존 테스트의 단언을 지우거나 약하게 바꾸기. 준비 코드(가짜 서버의 답)만 바꾼다. 이유: 이 연결로 바뀌는 것은 데이터가 오는 곳이지 화면의 동작이 아니다.
- 하지 마라: 승인 요청을 재발급 뒤나 응답이 없을 때 저절로 다시 보내기. 이유: 결제를 그만둔 구매자에게 나중에 결제가 일어날 수 있다.
- 하지 마라: 조회 실패를 결제 실패나 미결제로 보이기. 이유: 결제된 구매자가 다시 결제한다.
- 하지 마라: 주소의 금액이나 결제 키로 결제가 됐는지 판단하기. 이유: 주소는 누구나 고칠 수 있다.
- 하지 마라: 서버에서 받은 `code`나 응답 값, 토큰, 이메일, 결제 키를 오류 메시지나 console에 넣기. 이유: 남의 눈에 보이는 곳에 개인정보와 결제 정보가 남는다.
- 하지 마라: `src/api/`, `src/hooks/`, `src/store/`, `src/mocks/`에서 `window`·`document`·`navigator`를 쓰기. 이유: 이 폴더들은 React Native에서 다시 쓴다.
- 하지 마라: 테스트 이름·주석에 spec·ADR 내부 ID(`F07-…`, `F01-…`, `P-FR-…`, `P-SCN-…`)를 쓰기. 이유: spec은 작업 뒤 `_archive`로 옮겨져, 코드에 남은 ID가 무엇을 가리키는지 알기 어려워진다.
- 하지 마라: `docs/spec-harness/implementations/F01-v5-payment-api/upstream/`을 고치기. 이유: 가져온 기능 spec은 읽기만 한다.
- 하지 마라: `docs/architecture.md`, `docs/conventions/`, `docs/adr/`, `CLAUDE.md`를 고치기. 이유: 루트 문서는 모든 step이 끝난 뒤 한 번에 고친다.
- 하지 마라: 개발 서버나 백엔드 서버를 띄우거나 실제 서버와 결제사로 요청을 보내기. 이유: 사용자의 로컬 데이터가 바뀐다. 브라우저 확인은 메인 에이전트가 한다.
- 하지 마라: `.env.development.local`을 읽거나 고치거나 출력하기. 이유: 사용자의 키가 들어 있다.

## Acceptance Criteria

```bash
npm test -- src/hooks/usePayments.test.ts src/hooks/usePaymentApproval.test.ts src/pages/payments src/pages/orders src/router
npm test
npm run build
npm run lint
# expect: 1
grep -nE '(startMockPayment|approveMockPayment|getMockPayment)' src/hooks/usePayments.ts
# expect: 1
grep -n 'StartAbandonedError' src/hooks/usePayments.ts
grep -q 'notProcessed' src/components/payment/PaymentResultNotice.tsx
# expect: 1
grep -rnE "from '.*/mocks/" src/pages src/components --include='*.tsx' --include='*.ts' --exclude='*.test.tsx' --exclude='*.test.ts'
# expect: 1
grep -rnE '\b(window|document|navigator)\b' src/api src/hooks src/store src/mocks --include='*.ts' --exclude='*.test.ts'
# expect: 1
grep -rnE 'F0[0-9]-|P-FR-|P-SCN-' src
```
