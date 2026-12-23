# Step 2 — order-screens-to-server

> **헤더 문자열을 바꾸지 마라.** `## Acceptance Criteria`는 검증 스크립트가 정확히 이 문자열로 찾고,
> 코드블록은 ` ```bash ` 또는 ` ```sh `만 인정한다. 어긋나면 AC가 0개로 읽혀 검증이 실패로 처리된다.

## 목표

주문서와 결제 화면이 쓰는 주문 hook 셋을 서버 호출로 바꾸고 주문서의 mock 설정을 지운다. 결제는 아직 mock이다.

## 관련 문서

> 구현 전에 **읽을** 문서. 확인할 대상은 아래 `## 검증 대상`에 적는다.

- `docs/spec-harness/implementations/F07-v7-order-api/common-handling-checks.md` — **먼저 읽는다.** 공통 처리를 따를 때마다 여기 적는다
- `docs/conventions/common-handling.md` — '유형', '코드를 쓰다 만난 예외'
- `docs/conventions/code-structure.md` — 상태 관리, API 호출, 데모 단계, 플랫폼 독립 레이어, 테스트
- `docs/spec-harness/implementations/F07-v7-order-api/verification.md` — 아래 검증 대상의 시나리오 전문과 확인 방법
- `docs/spec-harness/implementations/F07-v7-order-api/data-layer.md` — '오류', '요청 규칙 지키기', 'hook'
- `docs/spec-harness/implementations/F07-v7-order-api/screens.md` — '화면별 상태', '계약 오류 → 화면 반응'
- `docs/spec-harness/implementations/F07-v7-order-api/spec.md` — '플랫폼 요구', '공통 처리로 정한 상황'
- `docs/spec-harness/implementations/F07-v7-order-api/plan.md` — '구조 결정', '복잡도·예외 기록'
- `src/hooks/useOrders.ts`, `src/pages/orders/OrderSheetPage.tsx`, `src/pages/payments/PaymentPage.tsx`, `src/components/payment/RepaySection.tsx`, `src/components/order/MockOrderSettings.tsx`, `src/mocks/orders.ts`, `src/mocks/payments.ts`
- `src/test/authServer.ts`, `src/test/member.ts`, `src/test/products.ts`, `src/test/app.tsx`, `src/test/render.tsx`
- `src/api/memberRequest.ts`, `src/api/orders.ts` — 앞 step에서 만든 요청 함수

## 검증 대상

> 이 step이 확인하는 시나리오. 괄호에 그 시나리오가 나온 요구사항·완료 기준을 적는다. 테스트로는 이 요약이 아니라 `verification.md`에 적힌 조건과 결과 가운데 이 step이 만드는 부분에 해당하는 것을 빠짐없이 옮긴다.

- F07-SCN-001 화면: 결제하기를 누르면 받은 주문 번호로 결제 시작이 나간다 (F07-FR-001, F07-SC-001). 이 step에서는 mock 결제창이 그 주문으로 열리는 것까지 본다
- F07-SCN-002 주문서를 열고 나가면 주문 생성이 나가지 않는다 (F07-FR-002, F07-SC-001)
- F07-SCN-003 결제 화면과 결제 결과 화면에서 다시 결제하면 주문 생성이 나가지 않는다. 결제 화면을 새로고침하면 진행 중인 주문의 금액이 보인다 (F07-FR-002, F07-FR-006)
- F07-SCN-011 `ORDER_AMOUNT_CHANGED`를 받으면 바뀐 금액이 보이고, 다시 누르면 그 금액을 싣는다 (F07-FR-005)
- F07-SCN-020 결제 화면에서 결제 시작이 `ORDER_NOT_PAYABLE`을 받으면 더 결제할 수 없다고 보인다 (F07-FR-010, F07-SC-005)
- F07-SCN-032 응답을 받지 못했거나 `INTERNAL_ERROR`를 받은 뒤와 연달아 누른 때 같은 주문 멱등 키가 나가고, 받은 주문으로 결제가 이어진다 (F07-FR-007, F07-SC-004)
- F07-SCN-033 주문서를 열 때와 `ORDER_IN_PROGRESS`를 받았을 때 진행 중인 주문의 품목·주문 금액과 이어서 하기·새로 하기가 보인다 (F07-FR-017, F07-SC-008)
- F07-SCN-034 `PAID`·`CANCELED`인 주문이나 `ORDER_NOT_PAYABLE`을 받은 뒤 다시 누르면 새 주문 멱등 키가 나간다 (F07-FR-007)
- F07-SCN-039 이어서 하기를 누르면 결제 화면에 그 주문이 보인다 (F07-FR-017)
- F07-SCN-040, F07-SCN-042 새로 하기를 누르면 포기가 나가고 주문서가 보이며, 다시 누르면 새 주문 멱등 키로 주문이 나간다. 포기가 이미 취소인 주문을 돌려줘도 주문서가 보인다 (F07-FR-018, F07-SC-009)
- F07-SCN-044 결제를 확인 중인 주문이면 새로 하기가 없고 결제 결과 보기가 그 결제 결과 화면으로 간다. 결과가 확정된 뒤 다시 열면 이어서 하기와 새로 하기가 보인다 (F07-FR-017, F07-SC-010)
- F07-SCN-049, F07-SCN-050, F07-SCN-051 주문서를 연 곳의 주문 경로를 싣는다 (F07-FR-019, F07-SC-011)
- F07-SCN-053 ~ F07-SCN-056 주문 생성과 포기의 거부마다 정한 안내가 보인다 (F07-FR-003, F07-FR-004, F07-FR-007, F07-FR-008, F07-FR-015)
- F07-SCN-057, F07-SCN-061 다시 조회해 주문이 없으면 결제하기가 보이고, 열 때의 조회가 실패해도 주문서가 열리며 결제하기에서 `ORDER_IN_PROGRESS`를 받으면 그 주문이 보인다 (F07-FR-013, F07-FR-017)
- F07-SCN-058 ~ F07-SCN-060 이미 결제된 주문의 안내, 주문 생성의 거부마다 결제창이 열리지 않는 것, 다시 보낸 주문 생성이 `PAID`를 돌려준 때 (F07-FR-001, F07-FR-007, F07-FR-018)
- P-SCN-001 로그인이 끝나 거부되면 로그인 화면으로 가고, 로그인을 확인하지 못했으면 응답을 받지 못했을 때와 같다 (P-FR-001, F07-FR-015)
- P-SCN-002 화면: 앞 회원의 진행 중인 주문이 바뀐 회원에게 보이지 않는다 (P-FR-001)
- P-SCN-003 화면: 주문 생성은 같은 주문 멱등 키로, 포기는 같은 요청으로 3초 간격으로 3번 다시 나가고, 그래도 결과를 모르면 확인하지 못했다는 안내가 보인다. 주문서를 떠나면 남은 재시도가 나가지 않는다 (P-FR-002)
- P-SCN-004 화면: 계약 밖 응답이면 결제 시작을 보내지 않고, console에 토큰과 이메일이 없다 (P-FR-003)
- P-SCN-006 주문서에 mock 설정이 없고, 주문 내역·상세·취소 화면의 기존 테스트가 통과한다 (P-FR-004, P-FR-005)
- P-SCN-007 다시 조회가 실패하면 3번 다시 부른 뒤 불러오지 못했다고 보인다 (P-FR-007)
- P-SCN-009 재발급을 기다리는 동안 주문서를 떠나면 주문 생성과 포기가 나가지 않는다 (P-FR-008)
- P-SCN-010 주문 생성이 계약 밖 응답을 받으면 오류 화면이 보인다 (P-FR-007)
- P-SCN-011 결제를 확인 중인 주문의 결제 화면을 열면 그 결제의 결제 결과 화면으로 간다 (F07-FR-017)

## 구현 지시

> 인터페이스와 핵심 제약 위주로 적고 내부 구현은 고정하지 않는다.

1. `src/test/orders.ts`에 주문 요청 셋에 계약의 모양으로 답하는 도우미를 만든다. 로그인한 회원의 주문 mock 함수(`createMockOrder`, `getMockInProgressOrder`, `abandonMockOrder`)의 결과를 응답 껍데기에 담고, 그 함수가 던진 `OrderError`는 계약의 상태 코드와 `code`로 답한다. 결제 mock이 같은 주문을 찾을 수 있어야 한다. 주문 번호가 든 경로에도 답할 수 있게 `src/test/authServer.ts`가 경로 패턴을 받게 한다. 테스트가 `answerWith`로 정한 답은 이 도우미의 답보다 우선한다.
2. 위 검증 대상을 hook 테스트와 화면 테스트로 옮긴다. mock 설정으로 만들던 경우(응답 없음, 거부, 계약 밖 값)는 가짜 서버의 답으로 바꾸고, 요청을 보냈는지와 실은 값은 `sentRequests()`로 본다.
3. `useCreateOrder`·`useInProgressOrder`·`useAbandonOrder`가 `src/api/orders.ts`의 함수를 부른다. 회원 번호와 이메일은 `authStore`에서 같은 시점에 함께 읽는다. 주문 생성과 포기에는 화면이 남았는지를 `isWanted`로 넘긴다. 재시도 조건에서 `LoginError`를 뺀다. 내역·상세·취소 hook은 그대로 둔다.
4. `InProgressOrderRetry`를 `none`과 `requery` 둘로 줄이고 기본값을 `requery`로 한다. 그 이유는 `data-layer.md`의 'hook'에 있다.
5. `OrderSheetPage.tsx`에서 `MockOrderSettings`를 쓰는 줄과, `rejectedCode === 'UNAUTHORIZED'`를 오류 화면으로 넘기는 조건을 지운다. 로그인 화면으로 보내는 코드는 더하지 않는다. 그 이동은 `MemberOnly`가 이미 한다.
6. `src/components/order/MockOrderSettings.tsx`, `useMockOrderOptions`, `src/mocks/orders.ts`의 결제 기한·주문 결과 설정과 그 설정만 쓰는 코드를 지운다. 결제 기한은 지금의 기본값인 60분으로 둔다. 1분 기한으로 만료를 만들던 테스트는 mock 테스트까지 모두 남기고, 시간을 60분 넘게 진행해 만료를 만든다. 그사이 access token이 만료되므로 가짜 서버가 재발급 요청에도 답하게 한다. mock 설정을 고르는 것과 설정이 보이는 것만 확인하던 테스트는 지운다. 주문 생성·진행 중인 주문·포기의 mock 함수는 결제 mock이 쓰므로 남긴다.
7. 그 밖에 이 hook들을 거치는 화면의 테스트(`src/router/`, `src/components/auth/`, `src/pages/`)는 위 도우미를 더하는 것과, 만료를 만드는 준비(시간을 60분 넘게 진행하고 재발급에 답하기) 말고는 바꾸지 않는다.
8. 설계에 없는 예외를 만나면 `docs/conventions/common-handling.md`의 '코드를 쓰다 만난 예외' 표 순서대로 처리한다. `blocked`로 멈출지는 그 표가 정하고, 공통 처리를 따른 것만 그때마다 `common-handling-checks.md`에 적는다.

## 주의사항

- 하지 마라: 화면에 보이는 것이 그대로인 기존 테스트의 단언을 지우거나 약하게 바꾸기. 준비 코드(가짜 서버의 답)만 바꾼다. 이유: 이 연결로 바뀌는 것은 데이터가 오는 곳이지 화면의 동작이 아니다.
- 하지 마라: 로그인하고 돌아온 주문서가 주문 생성을 저절로 보내게 하기(실패한 요청을 저절로 다시 보내는 것은 빼고). 이유: 구매자가 누르지 않은 주문이 만들어진다.
- 하지 마라: 주문 내역·상세·취소의 mock과 화면을 바꾸기. 이유: 다음 PR에서 연결한다.
- 하지 마라: 서버에서 받은 `code`나 응답 값, 토큰, 이메일, 결제 키를 오류 메시지나 console에 넣기. 이유: 남의 눈에 보이는 곳에 개인정보와 결제 정보가 남는다.
- 하지 마라: `src/api/`, `src/hooks/`, `src/store/`, `src/mocks/`에서 `window`·`document`·`navigator`를 쓰기. 이유: 이 폴더들은 React Native에서 다시 쓴다.
- 하지 마라: 테스트 이름·주석에 spec·ADR 내부 ID(`F07-…`, `F01-…`, `P-FR-…`, `P-SCN-…`)를 쓰기. 이유: spec은 작업 뒤 `_archive`로 옮겨져, 코드에 남은 ID가 무엇을 가리키는지 알기 어려워진다.
- 하지 마라: `docs/spec-harness/implementations/F07-v7-order-api/upstream/`을 고치기. 이유: 가져온 기능 spec은 읽기만 한다.
- 하지 마라: `docs/architecture.md`, `docs/conventions/`, `docs/adr/`, `CLAUDE.md`를 고치기. 이유: 루트 문서는 모든 step이 끝난 뒤 한 번에 고친다.
- 하지 마라: 개발 서버나 백엔드 서버를 띄우거나 실제 서버와 결제사로 요청을 보내기. 이유: 사용자의 로컬 데이터가 바뀐다. 브라우저 확인은 메인 에이전트가 한다.
- 하지 마라: `.env.development.local`을 읽거나 고치거나 출력하기. 이유: 사용자의 키가 들어 있다.

## Acceptance Criteria

```bash
npm test -- src/hooks/useOrders.test.ts src/pages/orders src/pages/payments src/router
npm test
npm run build
npm run lint
test -f src/test/orders.ts
# expect: 1
test -f src/components/order/MockOrderSettings.tsx
# expect: 1
grep -rnE 'useMockOrderOptions|MOCK_ORDER_OUTCOMES|MOCK_PAYMENT_DEADLINES|setMockOrderOptions' src
# expect: 1
grep -nE '(createMockOrder|getMockInProgressOrder|abandonMockOrder)' src/hooks/useOrders.ts
# expect: 1
grep -rnE "from '.*/mocks/" src/pages src/components --include='*.tsx' --include='*.ts' --exclude='*.test.tsx' --exclude='*.test.ts'
# expect: 1
grep -rnE '\b(window|document|navigator)\b' src/api src/hooks src/store src/mocks --include='*.ts' --exclude='*.test.ts'
# expect: 1
grep -rnE 'F0[0-9]-|P-FR-|P-SCN-' src
```
