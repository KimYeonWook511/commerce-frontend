# Step 3 — connect-order-detail

> **헤더 문자열을 바꾸지 마라.** `## Acceptance Criteria`는 검증 스크립트가 정확히 이 문자열로 찾고,
> 코드블록은 ` ```bash ` 또는 ` ```sh `만 인정한다. 어긋나면 AC가 0개로 읽혀 검증이 실패로 처리된다.

## 목표

주문 상세 화면과 다시 연 취소 결과 화면이 서버의 주문 상세를 보인다. 취소를 보내는 것은 아직 mock이다.

## 관련 문서

> 구현 전에 **읽을** 문서. 확인할 대상은 아래 `## 검증 대상`에 적는다.

- `docs/spec-harness/implementations/F08-v5-order-history-api/common-handling-checks.md` — **먼저 읽는다.** 공통 처리를 따를 때마다 여기 적는다
- `docs/conventions/common-handling.md` — '유형', '코드를 쓰다 만난 예외'
- `docs/conventions/code-structure.md` — 상태 관리, API 호출, 데모 단계, 플랫폼 독립 레이어, 테스트
- `docs/spec-harness/implementations/F08-v5-order-history-api/verification.md` — 아래 검증 대상의 시나리오 전문과 확인 방법
- `docs/spec-harness/implementations/F08-v5-order-history-api/screens.md` — '화면별 상태'의 주문 상세 줄, '계약 오류 → 화면 반응'
- `docs/spec-harness/implementations/F08-v5-order-history-api/data-layer.md` — '오류', 'hook', '캐시 · 오프라인'
- `docs/spec-harness/implementations/F08-v5-order-history-api/spec.md` — '정상 흐름', P-FR-001 ~ P-FR-006, '공통 처리로 정한 상황'
- `docs/spec-harness/implementations/F08-v5-order-history-api/plan.md` — '구조 결정', '복잡도·예외 기록'. 이 화면들의 코드를 고쳐도 되는 이유가 있다
- `docs/spec-harness/implementations/F02-v8-cancel-api/screens.md` — '화면별 상태'의 취소 결과 줄
- `src/api/orders.ts`, `src/api/orders.test.ts`, `src/hooks/useOrders.ts`, `src/hooks/useOrders.test.ts`, `src/pages/orders/OrderDetailPage.tsx`, `src/pages/orders/OrderDetailPage.test.tsx`, `src/pages/orders/CancelResultPage.tsx`, `src/pages/orders/CancelResultPage.test.tsx`, `src/components/order/CancelOrderControl.tsx`, `src/components/order/CancelOrderControl.test.tsx`
- `src/test/orders.ts` — 앞 step이 만든, mock 주문으로 답하는 임시 도우미

## 검증 대상

> 이 step이 확인하는 시나리오. 괄호에 그 시나리오가 나온 요구사항·완료 기준을 적는다. 테스트로는 이 요약이 아니라 `verification.md`에 적힌 조건과 결과 가운데 이 step이 만드는 부분에 해당하는 것을 빠짐없이 옮긴다.

- F08-SCN-010 화면: 두 환불을 모두 받으면 주문 상세에 따로 보인다 (F08-FR-004, F08-SC-002)
- F08-SCN-013 화면: 품목마다 상품 이름·단가·주문 수량·취소된 수량과 주문 금액, 두 환불이 받은 대로 보인다 (F08-FR-003, F08-FR-004, F08-SC-006)
- F08-SCN-014 화면: 결제 완료인 주문에 주문 상세에서 주문 취소가 보인다 (F08-FR-005)
- F08-SCN-015 화면: 주문 상세의 다른 구분에는 주문 취소가 없고, 어느 구분에도 결제하거나 다시 주문하는 링크와 버튼이 없다 (F08-FR-005, F08-SC-003)
- F08-SCN-016 화면: 확인 중과 결제 불성립인 주문의 안내가 주문 상세에 보인다 (F08-FR-005)
- F08-SCN-026 화면: 품목이 받은 순서로 보인다 (F08-FR-001, F08-FR-003)
- F08-SCN-031 화면: `ORDER_NOT_FOUND`를 받으면 주문을 찾을 수 없다고 보인다 (F08-FR-007, F08-SC-004)
- P-SCN-001 화면: 주문 상세에서 다시 보낸 조회도 `UNAUTHORIZED`면 안내가 보이고, 재발급이 거부되면 로그인 화면이 보이며 다시 로그인하면 보던 주소로 돌아오고, 로그인을 확인하지 못했으면 3번 다시 부르지 않고 안내가 보인다 (P-FR-001, P-FR-006, F08-FR-007)
- P-SCN-002 화면: 회원이 바뀌면 앞 회원의 주문 상세가 보이지 않는다 (P-FR-001)
- P-SCN-003 화면: 주문 상세의 응답이 없거나 `INTERNAL_ERROR`면 3초 간격으로 3번 다시 부른 뒤 안내와 다시 불러오기가 보인다 (P-FR-002, P-FR-006)
- P-SCN-004 화면: 계약에 없는 응답이면 오류 화면이 보이고 console에 토큰과 이메일이 없다 (P-FR-003, P-FR-006)
- P-SCN-005 화면: 주소의 주문 번호가 `0`, `12abc`, `1e2`이거나 정확히 나타낼 수 없는 큰 수면 조회가 나가지 않고 요청이 잘못됐다고 보인다. 조회가 `INVALID_REQUEST`를 받아도 같다 (P-FR-004, P-FR-006, F08-FR-009)
- P-SCN-006 화면: 주문 상세를 뒤로 가기·앞으로 가기·새로고침으로 다시 열면 로딩이 끝나고 다시 조회한 값이 보인다 (P-FR-006, F08-FR-002)
- P-SCN-007 화면: 주문 상세와 다시 연 취소 결과 화면에는 서버로 보낸 조회의 응답만 보인다 (P-FR-005)

## 구현 지시

> 인터페이스와 핵심 제약 위주로 적고 내부 구현은 고정하지 않는다.

1. 위 검증 대상을 hook 테스트와 화면 테스트로 먼저 옮긴다.
2. `useOrderDetail`과 `useCancelResultDetail`이 `getOrderDetail(signedInId(member), orderId)`를 부른다. query key와 반환값, `useCancelResultDetail`이 화면을 열 때와 `refetch` 때만 조회하는 것은 그대로다. `useOrderDetail`의 주석에서 mock을 가리키는 말을 고친다.
3. `ORDER_ERROR_CODES`의 `history` 밖 요청에서도 `UNAUTHORIZED`를 뺀다. `OrdersPage.tsx`·`OrderDetailPage.tsx`·`CancelResultPage.tsx`·`CancelOrderControl.tsx`에서 `UNAUTHORIZED`를 다루던 조건과 주석을 지운다. 그래서 쓰이지 않게 되는 import와 변수도 지운다.
4. `useCancelOrder`는 mock을 부르는 채로 둔다. 다만 `UNAUTHORIZED`가 거부에서 빠지므로 그 코드로 가르던 줄을 지우고, `LoginError`로 끝난 취소는 저절로 다시 보내지 않고 키를 남긴 채 바로 결과를 모름(`unknown`)으로 끝낸다. 이미 있는 `isResendable`과 같은 규칙이다. 로그인 필요 응답을 받은 취소의 테스트는 mock이 `LoginError('unavailable')`를 던지게 바꾼다. hook 테스트는 취소가 한 번만 나가고 다시 누르면 같은 취소 멱등 키로 나가는지, 화면 테스트는 결과를 모른다는 알림이 보이는지 본다.
5. 취소를 거치는 화면 테스트에서는 임시 도우미가 `GET /orders/{orderId}`에도 mock 주문으로 답하게 한다.
6. 설계에 없는 예외를 만나면 `docs/conventions/common-handling.md`의 '코드를 쓰다 만난 예외' 표 순서대로 처리한다. `blocked`로 멈출지는 그 표가 정하고, 공통 처리를 따른 것만 그때마다 `common-handling-checks.md`에 적는다.

## 주의사항

- 하지 마라: 취소를 서버로 보내기, 취소의 거부 문구를 바꾸기. 이유: `F02-v8-cancel-api`가 한다.
- 하지 마라: 다시 연 취소 결과 화면이 저절로 다시 조회하게 하기. 이유: 환불이 언제 끝날지 약속된 시간이 없어 열 때만 조회하기로 정했다.
- 하지 마라: 화면에 보이는 것이 그대로인 기존 테스트의 단언을 지우거나 약하게 바꾸기. 준비 코드는 바꾸고, 단언은 mock 함수 호출을 확인하던 것만 보낸 요청을 확인하게 바꾼다. 이유: 이 연결로 바뀌는 것은 데이터가 오는 곳이지 화면의 동작이 아니다. 다만 이 step이 거부에서 빼는 `UNAUTHORIZED`를 확인하던 단언(`src/api/orders.test.ts`, `CancelOrderControl.test.tsx`, `src/pages/orders/`의 테스트)은 새 동작에 맞게 바꾸거나 지운다.
- 하지 마라: 서버에서 받은 `code`나 응답 값, 토큰, 이메일, 취소 멱등 키를 오류 메시지나 console에 넣기. 이유: 남의 눈에 보이는 곳에 개인정보와 결제 정보가 남는다.
- 하지 마라: `src/api/`, `src/hooks/`, `src/store/`, `src/mocks/`에서 `window`·`document`·`navigator`를 쓰기. 이유: 이 폴더들은 React Native에서 다시 쓴다.
- 하지 마라: 테스트 이름·주석에 spec·ADR 내부 ID(`F08-…`, `F02-…`, `P-FR-…`, `P-SCN-…`)를 쓰기. 이유: spec은 작업 뒤 `_archive`로 옮겨져, 코드에 남은 ID가 무엇을 가리키는지 알기 어려워진다.
- 하지 마라: `docs/spec-harness/implementations/F08-v5-order-history-api/upstream/`을 고치기. 이유: 가져온 기능 spec은 읽기만 한다.
- 하지 마라: `docs/architecture.md`, `docs/conventions/`, `docs/adr/`, `CLAUDE.md`를 고치기. 이유: 루트 문서는 모든 step이 끝난 뒤 한 번에 고친다.
- 하지 마라: 개발 서버나 백엔드 서버를 띄우거나 실제 서버와 결제사로 요청을 보내기. 이유: 사용자의 로컬 데이터가 바뀐다. 브라우저 확인은 메인 에이전트가 한다.
- 하지 마라: `.env.development.local`을 읽거나 고치거나 출력하기. 이유: 사용자의 키가 들어 있다.

## Acceptance Criteria

```bash
npm test -- src/hooks/useOrders.test.ts src/api/orders.test.ts src/pages/orders src/components/order
# expect: 1
grep -nE "getMockOrder(History|Detail)" src/hooks/useOrders.ts
# expect: 1
grep -rn "UNAUTHORIZED" src/pages/orders src/components/order --include='*.tsx' --exclude='*.test.tsx'
npm test
npm run build
npm run lint
# expect: 1
grep -rnE "from '.*/mocks/" src/pages src/components --include='*.tsx' --include='*.ts' --exclude='*.test.tsx' --exclude='*.test.ts'
# expect: 1
grep -rnE '\b(window|document|navigator)\b' src/api src/hooks src/store src/mocks --include='*.ts' --exclude='*.test.ts'
# expect: 1
grep -rnE 'F0[0-9]-|P-FR-|P-SCN-' src
```
