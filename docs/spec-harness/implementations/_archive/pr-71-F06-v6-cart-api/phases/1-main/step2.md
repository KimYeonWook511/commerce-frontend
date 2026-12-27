# Step 2 — connect-cart

> **헤더 문자열을 바꾸지 마라.** `## Acceptance Criteria`는 검증 스크립트가 정확히 이 문자열로 찾고,
> 코드블록은 ` ```bash ` 또는 ` ```sh `만 인정한다. 어긋나면 AC가 0개로 읽혀 검증이 실패로 처리된다.

## 목표

장바구니 화면, 헤더의 수, 상품 상세의 담기가 서버의 장바구니를 쓴다. 테스트는 가짜 서버로 나간 요청을 본다.

## 관련 문서

> 구현 전에 **읽을** 문서. 확인할 대상은 아래 `## 검증 대상`에 적는다.

- `docs/spec-harness/implementations/F06-v6-cart-api/common-handling-checks.md` — **먼저 읽는다.** 공통 처리를 따를 때마다 여기 적는다
- `docs/conventions/common-handling.md` — '유형', '코드를 쓰다 만난 예외'
- `docs/conventions/code-structure.md` — 상태 관리, API 호출, 플랫폼 독립 레이어, 테스트
- `docs/spec-harness/implementations/F06-v6-cart-api/verification.md` — 아래 검증 대상의 시나리오 전문과 확인 방법
- `docs/spec-harness/implementations/F06-v6-cart-api/data-layer.md` — 전체
- `docs/spec-harness/implementations/F06-v6-cart-api/screens.md` — 전체
- `docs/spec-harness/implementations/F06-v6-cart-api/spec.md` — '정상 흐름', P-FR-001 ~ P-FR-008, '공통 처리로 정한 상황', Edge Cases
- `docs/spec-harness/implementations/F06-v6-cart-api/plan.md` — '구조 결정'의 가짜 서버
- `docs/adr/20261222-pr63-header-cart-count-keeps-last-value.md`, `docs/adr/20261204-pr46-member-in-query-key.md`, `docs/adr/20261227-pr70-tests-see-sent-requests.md`
- `src/hooks/useCart.ts`, `src/hooks/useCart.test.ts`, `src/hooks/useOrders.ts` — `useOrders.ts`는 회원 번호와 `LoginError`를 다루는 본보기다
- `src/pages/cart/CartPage.tsx`, `src/components/cart/useCartAddition.ts`, `src/components/layout/Header.tsx`, `src/hooks/usePayments.ts`
- 장바구니 mock을 가져오는 테스트: `src/hooks/useCart.test.ts`, `src/pages/cart/CartPage.test.tsx`, `src/pages/products/ProductDetailPage.test.tsx`, `src/pages/products/ProductListPage.test.tsx`, `src/pages/auth/LoginPage.test.tsx`, `src/pages/auth/SignupPage.test.tsx`, `src/pages/orders/OrderSheetPage.test.tsx`, `src/components/layout/Header.test.tsx`, `src/components/auth/AuthRoot.test.tsx`, `src/router/index.test.tsx`, `src/router/guards/guards.test.tsx`
- `src/test/` — 앞 step이 만든 `cart.ts`와 이미 있는 도우미

## 검증 대상

> 이 step이 확인하는 시나리오. 괄호에 그 시나리오가 나온 요구사항·완료 기준을 적는다. 테스트로는 이 요약이 아니라 `verification.md`에 적힌 조건과 결과 가운데 이 step이 만드는 부분에 해당하는 것을 빠짐없이 옮긴다.

- F06-SCN-007 화면: 받은 순서와 값을 그대로 보인다 (F06-FR-004, F06-SC-001)
- F06-SCN-008 화면: 다시 조회해 받은 가격과 줄 금액으로 바뀐다 (F06-FR-004, F06-FR-011)
- F06-SCN-011 화면: 살 수 없는 상품의 수량도 바꿀 수 있다 (F06-FR-006)
- F06-SCN-014 화면: 살 수 있는 상품만 고를 수 있고 나머지는 이유가 보인다 (F06-FR-005, F06-FR-008, F06-SC-002)
- F06-SCN-015 화면: 주문서에서 나간 주문 생성에 고른 상품·수량, 합계, `CART`가 실린다 (F06-FR-008, F06-SC-003)
- F06-SCN-016 화면: 웹을 불러온 때, 로그인 직후, 담기·수량 변경·삭제의 응답을 받은 때의 헤더 장바구니 상품 수 (F06-FR-009, F06-SC-004)
- F06-SCN-018 화면: 로그인하지 않고 담기를 누르면 담기가 나가지 않고 로그인 화면이 열린다 (F06-FR-010)
- F06-SCN-019 화면: 담을 수량을 재고와 99 가운데 작은 값까지 고른다 (F06-FR-012, F06-SC-005)
- F06-SCN-021 화면: 담기의 응답을 받지 못하면 장바구니 화면으로 옮겨 다시 조회한 장바구니와 안내가 보이고, 나간 담기는 한 번이다 (F06-FR-001)
- F06-SCN-024 화면: 장바구니 화면이 열린 동안 탭으로 돌아오면 다시 조회한 대로 보인다 (F06-FR-011)
- F06-SCN-025 화면: `INVALID_REQUEST`를 받으면 요청이 잘못됐다고 보인다 (F06-FR-001, F06-FR-006, F06-FR-007)
- F06-SCN-026 화면: 수량이 범위 밖이면 범위가 보이고, 담기였으면 지금 장바구니 수량도 보인다 (F06-FR-001, F06-FR-006, F06-SC-005)
- F06-SCN-027 화면: 품절과 판매하지 않는 상품의 거부 이유가 보인다 (F06-FR-002, F06-SC-005)
- F06-SCN-028 화면: 장바구니가 가득 찼다고 보인다 (F06-FR-003, F06-SC-005)
- F06-SCN-029 화면: 수량을 바꾸려던 상품이 없으면 그 상품이 없는 지금 장바구니가 보인다 (F06-FR-006)
- F06-SCN-030 화면: 담기·수량 변경의 응답에서 장바구니 상품 수가 0이면 헤더에 0이 보였다가 다시 조회한 수로 바뀐다 (F06-FR-001, F06-FR-013)
- F07-SCN-049, F07-SCN-050, F07-SCN-051 화면: 주문서가 주문 경로 `CART`·`DIRECT`를 싣는지 확인하는 기존 테스트가 그대로 통과한다 (F07-FR-014, F07-SC-011)
- P-SCN-003 화면: 장바구니 화면에서 수량 변경을 눌렀는데 재발급이 거부되면 로그인 화면이 열리고, 같은 회원으로 로그인하면 장바구니 화면으로 돌아오며 수량 변경이 저절로 나가지 않는다 (P-FR-001, P-FR-008)
- P-SCN-004 화면: 다른 회원으로 로그인하면 앞 회원의 장바구니와 장바구니 상품 수가 보이지 않는다 (P-FR-001)
- P-SCN-005 화면: 재발급의 답을 받지 못하면 조회는 불러오지 못했다고 보이고 다시 부르지 않는다. 담기·수량 변경·삭제는 확인하지 못했다고 보인다 (P-FR-008)
- P-SCN-006 화면: 결제 결과 화면이 완료를 보면 장바구니 조회가 한 번 더 나가고 헤더의 수가 받은 수로 바뀐다 (P-FR-006, F01-FR-019)
- P-SCN-007 화면: 조회의 응답이 10초 안에 없거나 `INTERNAL_ERROR`면 3초 간격으로 3번 다시 나간 뒤 불러오지 못했다고 보인다 (P-FR-002, P-FR-008)
- P-SCN-008 화면: 수량 변경·삭제의 결과를 모르면 다시 나가지 않고, 다시 조회한 장바구니와 안내가 보이며 다시 누를 수 있다 (P-FR-003, P-FR-008)
- P-SCN-009 화면: 조회가 계약에 없는 응답을 받으면 장바구니 화면은 오류 화면을, 헤더는 앞서 받은 수나 아이콘만 보인다. 담기·수량 변경·삭제는 결과를 모를 때와 같다. console에 토큰과 이메일이 없다 (P-FR-004, P-FR-008)
- P-SCN-010 화면: 담기·수량 변경·삭제와 이어 시작한 조회가 모두 끝날 때까지 장바구니 화면의 버튼과 상품 상세의 담기가 막히고, 끝난 뒤 바뀐 수량으로 주문서가 열린다 (P-FR-005)
- P-SCN-011 화면: 먼저 나간 조회의 늦은 답이 헤더의 수를 덮지 않고, 조회가 실패하면 앞서 받은 수를 그대로 둔다 (P-FR-006)
- P-SCN-012 화면: 처리하는 동안 또 눌러도 요청이 한 번만 나가고, 삭제를 더블클릭해도 두 번째 클릭으로는 요청이 나가지 않는다 (P-FR-005, P-FR-008)
- P-SCN-013 화면: 상품 상세부터 결제 결과까지 뒤로 가기·앞으로 가기·새로고침을 하면 로딩이 끝나고 할 수 있는 동작이나 링크가 보인다 (P-FR-008)
- P-SCN-015 화면: 담기의 응답을 받기 전에 상품 상세를 떠나거나 다른 상품의 상세로 옮기면 안내와 화면 이동이 없고 헤더의 수는 바뀐다 (P-FR-008)

## 구현 지시

> 인터페이스와 핵심 제약 위주로 적고 내부 구현은 고정하지 않는다.

1. `src/test/cart.ts`에 회원마다 장바구니를 기억해 조회·담기·수량 변경·삭제에 답하는 가짜 서버를 더한다. 답에 싣는 가격·줄 금액·살 수 있는지·재고 수량은 상품 데이터의 지금 값으로 채운다. 요청을 거부할지는 판정하지 않고, 거부·응답 없음·늦은 답은 테스트가 `answerWith`로 정한다. 어느 회원의 요청인지는 답할 때가 아니라 요청을 받은 때 정한다. 답을 늦추는 사이 로그아웃하거나 회원이 바뀌어도 보낸 회원의 장바구니로 답하게 하려는 것이다. 상품 데이터는 마지막 step에서 옮기므로 이 step에서는 `src/mocks/products.ts`를 그대로 읽는다.
2. '관련 문서'의 '장바구니 mock을 가져오는 테스트'에서 장바구니 mock과 `vi.mock`을 걷어내고 가짜 서버로 바꾼다. mock 함수가 불린 횟수와 인자를 보던 단언은 보낸 요청의 메서드·주소·본문을 보게 한다. 서버가 거부하는 경우는 그 `code`로 답하게 한다. 그 뒤 검증 대상 가운데 아직 확인하지 않는 것을 더한다.
3. `src/hooks/useCart.ts`가 `src/api/cart.ts`의 네 함수를 부른다. 요청에는 누른 때(조회는 그린 때)의 회원 번호를 싣고, query key와 mutation key는 지금처럼 이메일을 쓴다. 응답 검사는 API 함수가 하므로 hook에 있는 검사는 지운다. 로그인하지 않은 호출은 `LoginError('ended')`로 끝난다.
4. `CART_ERROR_CODES`와 실패 분류에서 `UNAUTHORIZED`를 빼고, 조회와 변경의 실패를 `data-layer.md`의 '오류' 표대로 가른다. 변경의 결과 `unauthorized`는 로그인이 끝남을 뜻하는 이름으로 바꾸고 `LoginError('ended')`일 때만 쓴다. 조회는 `LoginError`를 받으면 다시 부르지 않는다.
5. `CartPage.tsx`에서 로그인 필요 응답에 오류를 던지던 임시 처리와 그 주석을 지운다. 로그인이 끝나면 `MemberOnly`가 로그인 화면으로 보낸다. 조회의 실패가 '그 밖'일 때 오류 화면을 보이는 것은 그대로 둔다.
6. `useCartAddition.ts`는 바뀐 결과 이름만 맞춘다. 담기가 로그인 필요 응답을 받으면 오류 화면을 보이던 테스트는 지우고, 로그인 화면으로 가는 테스트는 다음 step이 만든다.
7. 설계에 없는 예외를 만나면 `docs/conventions/common-handling.md`의 '코드를 쓰다 만난 예외' 표 순서대로 처리한다. `blocked`로 멈출지는 그 표가 정하고, 공통 처리를 따른 것만 그때마다 `common-handling-checks.md`에 적는다.

## 주의사항

- 하지 마라: 응답을 받지 못했거나 결과를 모르는 담기·수량 변경·삭제를 저절로 다시 보내기. 이유: 서버가 이미 처리했을 수 있어 두 번 담기거나 그사이의 변경을 덮는다.
- 하지 마라: 이미 나간 담기·수량 변경·삭제를 `AbortSignal`로 중단하기. 이유: 서버가 처리했는지 알 수 없는 요청이 늘어난다.
- 하지 마라: 완료를 본 뒤 장바구니에서 상품을 빼는 요청을 보내거나 조회를 되풀이하기. 이유: 결제한 상품은 서버가 빼고, 언제 빠지는지는 약속되지 않는다.
- 하지 마라: `src/mocks/`의 파일과 그 테스트를 지우기. 이유: 상품 데이터를 옮기는 마지막 step이 함께 지운다.
- 하지 마라: 화면에 보이는 것이 바뀌지 않는 동작을 확인하는 기존 테스트의 단언을 지우거나 약하게 바꾸기. 준비 코드는 바꾸고, 단언은 mock 함수 호출을 확인하던 것만 보낸 요청을 확인하게 바꾼다. 이유: 이 연결로 바뀌는 것은 데이터가 오는 곳이지 화면의 동작이 아니다.
- 하지 마라: 서버에서 받은 `code`나 응답 값, 토큰, 이메일을 오류 메시지나 console에 넣기. 이유: 남의 눈에 보이는 곳에 개인정보가 남는다.
- 하지 마라: `src/api/`, `src/hooks/`, `src/store/`에서 `window`·`document`·`navigator`를 쓰기. 이유: 이 폴더들은 React Native에서 다시 쓴다.
- 하지 마라: 테스트 이름·주석에 spec·ADR 내부 ID(`F06-…`, `P-FR-…`, `P-SCN-…`)를 쓰기. 이유: spec은 작업 뒤 `_archive`로 옮겨져, 코드에 남은 ID가 무엇을 가리키는지 알기 어려워진다.
- 하지 마라: `docs/spec-harness/implementations/F06-v6-cart-api/upstream/`을 고치기. 이유: 가져온 기능 spec은 읽기만 한다.
- 하지 마라: `docs/architecture.md`, `docs/conventions/`, `docs/adr/`, `CLAUDE.md`를 고치기. 이유: 루트 문서는 모든 step이 끝난 뒤 한 번에 고친다.
- 하지 마라: 개발 서버나 백엔드 서버를 띄우거나 실제 서버와 결제사로 요청을 보내기. 이유: 사용자의 로컬 데이터가 바뀐다. 브라우저 확인은 메인 에이전트가 한다.
- 하지 마라: `.env.development.local`을 읽거나 고치거나 출력하기. 이유: 사용자의 키가 들어 있다.

## Acceptance Criteria

```bash
npm test -- src/hooks/useCart.test.ts src/pages/cart src/pages/products src/components/layout src/router
# expect: 1
grep -rnE "mocks/cart" src --include='*.ts' --include='*.tsx' --exclude-dir=mocks
# expect: 1
grep -nE "UNAUTHORIZED" src/api/cart.ts src/hooks/useCart.ts src/pages/cart/CartPage.tsx
npm test
npm run build
npm run lint
# expect: 1
grep -rnE '\b(window|document|navigator)\b' src/api src/hooks src/store --include='*.ts' --exclude='*.test.ts'
# expect: 1
grep -rnE 'F0[0-9]-|P-FR-|P-SCN-' src
```
