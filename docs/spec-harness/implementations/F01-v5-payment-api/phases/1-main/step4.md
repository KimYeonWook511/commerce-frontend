# Step 4 — open-toss-window

> **헤더 문자열을 바꾸지 마라.** `## Acceptance Criteria`는 검증 스크립트가 정확히 이 문자열로 찾고,
> 코드블록은 ` ```bash ` 또는 ` ```sh `만 인정한다. 어긋나면 AC가 0개로 읽혀 검증이 실패로 처리된다.

## 목표

주문서·결제 화면·결제 결과 화면의 mock 결제창을 토스페이먼츠 결제창으로 바꾸고, 결제창에서 돌아온 화면과 뒤로 가기로 되살아난 화면을 처리한다.

## 관련 문서

> 구현 전에 **읽을** 문서. 확인할 대상은 아래 `## 검증 대상`에 적는다.

- `docs/spec-harness/implementations/F01-v5-payment-api/common-handling-checks.md` — **먼저 읽는다.** 공통 처리를 따를 때마다 여기 적는다
- `docs/conventions/common-handling.md` — '유형', '코드를 쓰다 만난 예외'
- `docs/conventions/code-structure.md` — 상태 관리, API 호출, 데모 단계, 플랫폼 독립 레이어, 테스트
- `docs/spec-harness/implementations/F01-v5-payment-api/verification.md` — 아래 검증 대상의 시나리오 전문과 확인 방법
- `docs/spec-harness/implementations/F01-v5-payment-api/screens.md` — 전체
- `docs/spec-harness/implementations/F01-v5-payment-api/adr.md` — 전체
- `docs/spec-harness/implementations/F01-v5-payment-api/spec.md` — '정상 흐름', P-FR-004 ~ P-FR-012
- `docs/spec-harness/implementations/F01-v5-payment-api/data-layer.md` — '기기 저장'의 전이표
- `src/components/payment/tossPaymentWindow.ts`, `src/components/payment/authFailure.ts`, `src/components/layout/useRestoreCount.ts`
- `src/components/payment/usePaymentStarter.ts`, `src/components/payment/PaymentStarter.tsx`, `src/components/payment/RepaySection.tsx`, `src/components/payment/PaymentResultNotice.tsx`, `src/components/payment/MockCheckout.tsx`, `src/components/order/orderSheet.ts`
- `src/pages/orders/OrderSheetPage.tsx`, `src/pages/payments/PaymentPage.tsx`, `src/pages/payments/PaymentResultPage.tsx`
- `src/test/app.tsx`, `src/test/orders.ts`

## 검증 대상

> 이 step이 확인하는 시나리오. 괄호에 그 시나리오가 나온 요구사항·완료 기준을 적는다. 테스트로는 이 요약이 아니라 `verification.md`에 적힌 조건과 결과 가운데 이 step이 만드는 부분에 해당하는 것을 빠짐없이 옮긴다.

- F01-SCN-001 화면: 결제 시작 응답의 결제 번호와 결제 금액으로 결제창을 연다 (F01-FR-001, F01-SC-001)
- F01-SCN-084, F07-SCN-051 결제할 수 없는 주문이면 결제 결과 화면에 상품 목록 링크가 있고 다시 주문하기가 없다. 결제 화면의 다시 주문하기는 앞 주문의 주문 경로를 싣는다 (F01-FR-011, F07-FR-019)
- F01-SCN-087 결제창에서 돌아왔어도 승인 요청의 응답이 오기 전에는 완료가 보이지 않는다 (F01-FR-003)
- P-SCN-001 결제창이 돌려준 주소로 페이지가 새로 열리면 재발급이 끝난 뒤 승인 요청이 한 번만 나가고 로그인 화면으로 가지 않는다 (P-FR-001, P-FR-006)
- P-SCN-003 화면: 결제창에 넘긴 값은 결제 번호, 결제 시작 응답의 결제 금액, 상품 이름, 돌아올 주소뿐이고 회원 정보가 없다 (P-FR-004, P-FR-005)
- P-SCN-004 주소의 금액이나 결제 키를 고쳐 열어도 서버의 응답대로 보이고, 결제 키가 없으면 승인 요청이 나가지 않는다 (P-FR-004, F01-FR-007)
- P-SCN-005 결과가 정해지면 주소에서 결제사가 붙인 값이 모두 빠지고, 새로고침·뒤로 가기·앞으로 가기에도 승인 요청이 다시 나가지 않는다 (P-FR-006)
- P-SCN-006 결제창을 닫으면 안내 없이 보던 화면이 남고 보낼 차례 기록이 지워지며 다시 결제할 수 있다 (P-FR-007, F01-FR-013)
- P-SCN-007 결제사가 실패로 돌려보내면 그 주문의 결제 화면이 열린다. 스스로 그만둔 코드면 안내가 없고, 그 밖이면 웹이 정한 문구가 보이며 주소의 문구는 보이지 않는다. 이 주문의 보낼 차례 기록만 지워지고, 이미 보낸 승인 요청과 다른 주문의 기록은 남는다. 새로고침해도 결제하기가 남아 있다 (P-FR-011)
- P-SCN-008 화면: 결제창을 열지 못하면 안내가 보이고 다시 누르면 새로 연다. 키가 비어 있으면 주문 생성과 결제 시작이 나가지 않고 결제를 열 수 없다고 보인다. 화면을 떠나면 결제창이 없어지고, 여는 중에 떠나도 늦게 뜬 결제창이 남지 않는다 (P-FR-010, P-FR-012)
- P-SCN-009 화면: 되살아난 주문서·결제 화면·결제 결과 화면에서 결제창과 보낼 차례 기록이 없어지고 지금의 주문과 결제를 다시 조회한다 (P-FR-007)
- P-SCN-011 결제하기를 연달아 눌러도 결제 시작이 한 번만 나가고 결제창이 하나만 열린다 (F01-FR-006)
- P-SCN-016 화면: 결제창 안에서 고칠 수 있는 오류 넷이면 결제창과 보낼 차례 기록이 남는다. 그 밖의 오류면 둘 다 없어지고 열기 전 화면에 웹이 정한 이유가 보이며, 스스로 그만뒀으면 이유가 없다. 앱 안에서 떠나면 기록도 없어진다 (P-FR-011, P-FR-014)

## 구현 지시

> 인터페이스와 핵심 제약 위주로 적고 내부 구현은 고정하지 않는다.

1. 위 검증 대상을 화면 테스트로 먼저 옮긴다. SDK는 `vi.mock`으로 바꾼다. 인증 성공과 실패는 결제창이 넘긴 `successUrl`·`failUrl`에 결제사가 붙이는 값을 더한 주소로 앱을 새로 여는 것으로 만든다. 새로 연 앱은 access token 없이 시작해야 한다.
2. `usePaymentStarter.ts`가 `tossPaymentWindow.ts`로 결제창을 연다. `successUrl`은 그 결제의 결제 결과 화면, `failUrl`은 그 주문의 결제 화면의 절대 주소다. `TO_SEND`(승인 요청을 보낼 차례) 기록을 지우는 때는 `screens.md`의 '결제창' 표를 따른다. `authenticate`, `PaymentTarget.reorder`, `PaymentResultState`, `parseReorderState`를 지운다.
3. 클라이언트 키가 비었는지는 주문서에서 주문 생성을 보내기 전에, 그 밖의 화면에서 결제 시작을 보내기 전에 본다.
4. 주문서에서는 결제창이 안내 없이 닫히면 결제하는 중이라는 표시(`isPaying`)가 풀려야 한다. 풀리지 않으면 상품 조회가 실패했을 때 오류가 가려진다.
5. 결제 화면은 주소에 `code`가 있는 채로 열린 경우에만 그 값을 한 번 읽어 안내를 정하고, 이 주문의 `TO_SEND`를 지우고, 결제사가 붙인 값을 주소에서 뺀다. `code`가 없으면 기록을 건드리지 않는다. 안내는 주문을 불러오는 중이거나 불러오지 못했을 때도 보이고 결제하기를 누르면 사라진다.
6. 결제 결과 화면은 결과가 정해지면 `paymentKey`, `amount`, `paymentType`, `orderId`를 주소에서 뺀다. 결제 결과 화면의 다시 주문하기를 지우고, 다시 결제하는 부분에서 `ORDER_NOT_PAYABLE`을 받았을 때도 상품 목록 링크만 보인다.
7. 결제 화면과 결제 결과 화면의 `key`에 `useRestoreCount`의 횟수를 더한다. 화면을 새로 그리면서 앞 화면이 사라질 때 결제창이 없어지고 `TO_SEND`가 지워져야 한다.
8. `src/components/payment/MockCheckout.tsx`와 그 테스트, `useMockCheckout`을 지운다. 테스트가 쓰던 mock 결제 키는 `src/mocks/payments.ts`의 것을 이 step까지 그대로 쓴다.
9. 설계에 없는 예외를 만나면 `docs/conventions/common-handling.md`의 '코드를 쓰다 만난 예외' 표 순서대로 처리한다. `blocked`로 멈출지는 그 표가 정하고, 공통 처리를 따른 것만 그때마다 `common-handling-checks.md`에 적는다.

## 주의사항

- 하지 마라: 페이지가 결제사로 넘어갈 때(`pagehide`) `TO_SEND`를 지우기. 이유: 돌아온 결제 결과 화면이 승인 요청을 보내지 못한다.
- 하지 마라: 주소의 `message`를 화면에 보이거나 결제사가 붙인 `orderId`를 쓰기. 이유: 주소는 누구나 고칠 수 있고, 구매자가 그만두면 `orderId`가 오지 않는다.
- 하지 마라: 이미 보낸 승인 요청의 기록(`UNKNOWN`, `PG_UNAVAILABLE`, `NOT_PROCESSED`)을 결제사의 실패 주소(`failUrl`)로 돌아왔다고 지우기. 이유: 결제됐을 수 있는 요청을 잊는다.
- 하지 마라: 화면에 보이는 것이 그대로인 기존 테스트의 단언을 지우거나 약하게 바꾸기. 준비 코드(가짜 서버의 답)만 바꾼다. 이유: 이 연결로 바뀌는 것은 데이터가 오는 곳이지 화면의 동작이 아니다.
- 하지 마라: 서버에서 받은 `code`나 응답 값, 토큰, 이메일, 결제 키를 오류 메시지나 console에 넣기. 이유: 남의 눈에 보이는 곳에 개인정보와 결제 정보가 남는다.
- 하지 마라: `src/api/`, `src/hooks/`, `src/store/`, `src/mocks/`에서 `window`·`document`·`navigator`를 쓰기. 이유: 이 폴더들은 React Native에서 다시 쓴다.
- 하지 마라: 테스트 이름·주석에 spec·ADR 내부 ID(`F07-…`, `F01-…`, `P-FR-…`, `P-SCN-…`)를 쓰기. 이유: spec은 작업 뒤 `_archive`로 옮겨져, 코드에 남은 ID가 무엇을 가리키는지 알기 어려워진다.
- 하지 마라: `docs/spec-harness/implementations/F01-v5-payment-api/upstream/`을 고치기. 이유: 가져온 기능 spec은 읽기만 한다.
- 하지 마라: `docs/architecture.md`, `docs/conventions/`, `docs/adr/`, `CLAUDE.md`를 고치기. 이유: 루트 문서는 모든 step이 끝난 뒤 한 번에 고친다.
- 하지 마라: 개발 서버나 백엔드 서버를 띄우거나 실제 서버와 결제사로 요청을 보내기. 이유: 사용자의 로컬 데이터가 바뀐다. 브라우저 확인은 메인 에이전트가 한다.
- 하지 마라: `.env.development.local`을 읽거나 고치거나 출력하기. 이유: 사용자의 키가 들어 있다.

## Acceptance Criteria

```bash
npm test -- src/components/payment src/pages/payments src/pages/orders src/router
npm test
npm run build
npm run lint
# expect: 1
test -f src/components/payment/MockCheckout.tsx
# expect: 1
grep -rnwE 'MockCheckout|useMockCheckout|parseReorderState|PaymentResultState' src
grep -q 'useRestoreCount' src/pages/payments/PaymentPage.tsx
grep -q 'useRestoreCount' src/pages/payments/PaymentResultPage.tsx
# expect: 1
grep -n 'ReorderLink' src/pages/payments/PaymentResultPage.tsx src/components/payment/RepaySection.tsx src/components/payment/PaymentResultNotice.tsx
test -d dist
# expect: 1
grep -rlE '(test|live)_(gck|gsk|ck|sk)_' dist
# expect: 1
grep -rnE "from '.*/mocks/" src/pages src/components --include='*.tsx' --include='*.ts' --exclude='*.test.tsx' --exclude='*.test.ts'
# expect: 1
grep -rnE '\b(window|document|navigator)\b' src/api src/hooks src/store src/mocks --include='*.ts' --exclude='*.test.ts'
# expect: 1
grep -rnE 'F0[0-9]-|P-FR-|P-SCN-' src
```
