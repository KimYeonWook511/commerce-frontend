# Step 2 — connect-order-history-list

> **헤더 문자열을 바꾸지 마라.** `## Acceptance Criteria`는 검증 스크립트가 정확히 이 문자열로 찾고,
> 코드블록은 ` ```bash ` 또는 ` ```sh `만 인정한다. 어긋나면 AC가 0개로 읽혀 검증이 실패로 처리된다.

## 목표

주문 내역 목록 화면이 서버의 주문을 보인다. 주문 상세와 취소는 아직 mock이다.

## 관련 문서

> 구현 전에 **읽을** 문서. 확인할 대상은 아래 `## 검증 대상`에 적는다.

- `docs/spec-harness/implementations/F08-v5-order-history-api/common-handling-checks.md` — **먼저 읽는다.** 공통 처리를 따를 때마다 여기 적는다
- `docs/conventions/common-handling.md` — '유형', '코드를 쓰다 만난 예외'
- `docs/conventions/code-structure.md` — 상태 관리, API 호출, 데모 단계, 플랫폼 독립 레이어, 테스트
- `docs/spec-harness/implementations/F08-v5-order-history-api/verification.md` — 아래 검증 대상의 시나리오 전문과 확인 방법
- `docs/spec-harness/implementations/F08-v5-order-history-api/screens.md` — '화면별 상태'의 목록 줄, '계약 오류 → 화면 반응'
- `docs/spec-harness/implementations/F08-v5-order-history-api/data-layer.md` — '오류', 'hook', '캐시 · 오프라인'
- `docs/spec-harness/implementations/F08-v5-order-history-api/spec.md` — '정상 흐름', P-FR-001 ~ P-FR-006, '공통 처리로 정한 상황'
- `docs/spec-harness/implementations/F08-v5-order-history-api/plan.md` — '구조 결정', '복잡도·예외 기록'. 이 화면 코드를 고쳐도 되는 이유가 있다
- `src/hooks/useOrders.ts`, `src/hooks/useOrders.test.ts`, `src/pages/orders/OrdersPage.tsx`, `src/pages/orders/OrdersPage.test.tsx`
- `src/api/orders.ts`, `src/api/orders.test.ts` — 오류 코드 목록과 그 테스트
- `src/router/index.test.tsx`, `src/router/guards/guards.test.tsx`
- `src/mocks/orders.ts`, `src/test/orders.ts`, `src/test/products.ts` — mock 데이터로 답하는 가짜 서버의 예는 `answerMockProducts`다

## 검증 대상

> 이 step이 확인하는 시나리오. 괄호에 그 시나리오가 나온 요구사항·완료 기준을 적는다. 테스트로는 이 요약이 아니라 `verification.md`에 적힌 조건과 결과 가운데 이 step이 만드는 부분에 해당하는 것을 빠짐없이 옮긴다.

- F08-SCN-001 화면: 구분, 주문한 때, 상품 이름과 나머지 품목 수, 주문 금액이 받은 값대로 보인다 (F08-FR-001, F08-FR-002, F08-SC-001)
- F08-SCN-004 화면: 화면을 다시 열면 다시 조회한 구분이 보인다 (F08-FR-002, F08-SC-001)
- F08-SCN-012 화면: 목록에 취소 환불이나 불성립 환불의 금액과 상태가 받은 대로 보인다 (F08-FR-004, F08-SC-002)
- F08-SCN-014 화면: 결제 완료인 주문에 목록에서 주문 취소가 보인다 (F08-FR-005)
- F08-SCN-015 화면: 목록의 다른 구분에는 주문 취소가 없고, 어느 구분에도 결제하거나 다시 주문하는 링크와 버튼이 없다 (F08-FR-005, F08-SC-003)
- F08-SCN-016 화면: 확인 중과 결제 불성립인 주문의 안내가 목록에 보인다 (F08-FR-005)
- F08-SCN-022 화면: 더 보기로 받은 주문이 뒤에 붙는다 (F08-FR-001, F08-FR-009, F08-SC-005)
- F08-SCN-023 화면: 빈 목록이면 안내와 상품 목록 링크가 보이고, `nextCursor`가 `null`이면 더 보기가 없다 (F08-FR-009, F08-SC-005)
- F08-SCN-029 화면: 더 보기를 누르다 로그인이 끝난 뒤 다시 로그인하면 목록이 이어 볼 위치 없이 처음부터 조회되고, 앞서 받은 주문이 이어 붙지 않는다 (F08-FR-007, F08-FR-009)
- P-SCN-001 화면: 다시 보낸 조회도 `UNAUTHORIZED`면 불러오지 못했다는 안내가 보이고, 재발급이 거부되면 로그인 화면이 보이며 다시 로그인하면 보던 주소로 돌아오고, 로그인을 확인하지 못했으면 3번 다시 부르지 않고 안내가 보인다 (P-FR-001, P-FR-006, F08-FR-007)
- P-SCN-002 화면: 회원이 바뀌면 앞 회원의 목록이 보이지 않는다 (P-FR-001)
- P-SCN-003 화면: 응답이 없거나 `INTERNAL_ERROR`면 3초 간격으로 3번 다시 부른 뒤 안내와 다시 불러오기가 보이고, 더 보기만 실패하면 보이던 주문이 남는다 (P-FR-002, P-FR-006)
- P-SCN-004 화면: 계약에 없는 응답이면 오류 화면이 보이고 console에 토큰과 이메일이 없다 (P-FR-003, P-FR-006)
- P-SCN-005 화면: 목록 조회가 `INVALID_REQUEST`를 받으면 요청이 잘못됐다고 보인다 (P-FR-006, F08-FR-009)
- P-SCN-006 화면: 목록을 떠났다가 뒤로 가기·앞으로 가기로 돌아오거나 새로고침하면 로딩이 끝나고, 펼쳤던 목록도 처음 20개부터 다시 조회해 보인다 (P-FR-006, F08-FR-002)
- P-SCN-007 화면: 목록 화면에는 서버로 보낸 조회의 응답만 보인다 (P-FR-005)

## 구현 지시

> 인터페이스와 핵심 제약 위주로 적고 내부 구현은 고정하지 않는다.

1. 위 검증 대상을 hook 테스트와 화면 테스트로 먼저 옮긴다.
2. `useOrderHistory`의 `queryFn`이 `getOrderHistory(signedInId(member), pageParam)`을 부른다. query key는 지금처럼 이메일을 쓰고, 회원 번호와 이메일은 같은 `member`에서 읽는다. 화면이 쓰는 반환값은 그대로 둔다.
3. `ORDER_ERROR_CODES.history`에서 `UNAUTHORIZED`를 뺀다. `src/api/memberRequest.ts`가 그 응답을 `LoginError`로 바꾸므로 주문 거부로 오지 않는다. `OrdersPage.tsx`에서 `history.rejectedCode === 'UNAUTHORIZED'`이면 오류 화면으로 넘기던 조건을 지운다. 취소의 같은 조건은 그대로 둔다.
4. 취소가 아직 mock 주문을 바꾸므로, `src/test/orders.ts`에 임시 도우미를 만들고, 취소를 거치는 화면 테스트에서는 그 도우미가 `GET /orders`에 mock 주문으로 답하게 한다. 도우미는 `getMockOrderHistory`를 부르고 던져진 `OrderError`를 오류 응답으로 바꾼다. 취소를 거치지 않는 테스트는 응답을 직접 준다. 이 도우미는 `F02-v8-cancel-api`가 mock과 함께 지운다.
5. `src/router/`의 테스트에서 목록을 여는 경우에도 가짜 서버가 답하게 바꾼다.
6. 설계에 없는 예외를 만나면 `docs/conventions/common-handling.md`의 '코드를 쓰다 만난 예외' 표 순서대로 처리한다. `blocked`로 멈출지는 그 표가 정하고, 공통 처리를 따른 것만 그때마다 `common-handling-checks.md`에 적는다.

## 주의사항

- 하지 마라: 주문 상세와 취소의 hook을 서버로 바꾸기. 이유: 다음 step과 `F02-v8-cancel-api`가 한다.
- 하지 마라: 더 보기로 펼친 주문을 목록 화면을 떠난 뒤에도 남기기. 이유: 돌아오면 처음 20개부터 보이기로 정했다.
- 하지 마라: 화면에 보이는 것이 그대로인 기존 테스트의 단언을 지우거나 약하게 바꾸기. 준비 코드는 바꾸고, 단언은 mock 함수 호출을 확인하던 것만 보낸 요청을 확인하게 바꾼다. 이유: 이 연결로 바뀌는 것은 데이터가 오는 곳이지 화면의 동작이 아니다. 다만 이 step이 `history`에서 빼는 `UNAUTHORIZED`를 확인하던 단언(`src/api/orders.test.ts`, `OrdersPage.test.tsx`)은 새 동작에 맞게 바꾸거나 지운다.
- 하지 마라: 서버에서 받은 `code`나 응답 값, 토큰, 이메일, 취소 멱등 키를 오류 메시지나 console에 넣기. 이유: 남의 눈에 보이는 곳에 개인정보와 결제 정보가 남는다.
- 하지 마라: `src/api/`, `src/hooks/`, `src/store/`, `src/mocks/`에서 `window`·`document`·`navigator`를 쓰기. 이유: 이 폴더들은 React Native에서 다시 쓴다.
- 하지 마라: 테스트 이름·주석에 spec·ADR 내부 ID(`F08-…`, `F02-…`, `P-FR-…`, `P-SCN-…`)를 쓰기. 이유: spec은 작업 뒤 `_archive`로 옮겨져, 코드에 남은 ID가 무엇을 가리키는지 알기 어려워진다.
- 하지 마라: `docs/spec-harness/implementations/F08-v5-order-history-api/upstream/`을 고치기. 이유: 가져온 기능 spec은 읽기만 한다.
- 하지 마라: `docs/architecture.md`, `docs/conventions/`, `docs/adr/`, `CLAUDE.md`를 고치기. 이유: 루트 문서는 모든 step이 끝난 뒤 한 번에 고친다.
- 하지 마라: 개발 서버나 백엔드 서버를 띄우거나 실제 서버와 결제사로 요청을 보내기. 이유: 사용자의 로컬 데이터가 바뀐다. 브라우저 확인은 메인 에이전트가 한다.
- 하지 마라: `.env.development.local`을 읽거나 고치거나 출력하기. 이유: 사용자의 키가 들어 있다.

## Acceptance Criteria

```bash
npm test -- src/hooks/useOrders.test.ts src/pages/orders/OrdersPage.test.tsx src/router
# expect: 1
grep -n "getMockOrderHistory" src/hooks/useOrders.ts
# expect: 1
grep -n "history.rejectedCode === 'UNAUTHORIZED'" src/pages/orders/OrdersPage.tsx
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
