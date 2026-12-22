# Step 3 — cart-screen

> **헤더 문자열을 바꾸지 마라.** `## Acceptance Criteria`는 검증 스크립트가 정확히 이 문자열로 찾고,
> 코드블록은 ` ```bash ` 또는 ` ```sh `만 인정한다. 어긋나면 AC가 0개로 읽혀 검증이 실패로 처리된다.

## 목표

장바구니 hook(조회, 헤더의 수, 수량 변경, 삭제), 헤더의 장바구니 링크와 수, 장바구니 화면(`/cart`)을 만든다. 주문하기는 고른 상품으로 주문서를 연다.

## 관련 문서

> 구현 전에 **읽을** 문서. 확인할 대상은 아래 `## 검증 대상`에 적는다.

- `docs/spec-harness/implementations/F06-v5.1-cart-mock/common-handling-checks.md` — 먼저 읽는다. 공통 처리를 따를 때마다 여기 적는다
- `docs/spec-harness/implementations/F06-v5.1-cart-mock/screens.md` — '헤더', '장바구니 화면', '화면별 상태', '계약 오류 → 화면 반응'
- `docs/spec-harness/implementations/F06-v5.1-cart-mock/data-layer.md` — '응답 분류'(정본), '요청 규칙 지키기', '캐시 · 오프라인', 'mock'의 로그인 확인
- `docs/spec-harness/implementations/F06-v5.1-cart-mock/spec.md` — '정상 흐름', P-FR-004~006, P-FR-008~010, '공통 처리로 정한 상황', Edge Cases
- `docs/spec-harness/implementations/F06-v5.1-cart-mock/plan.md` — '구조 결정'
- `docs/spec-harness/implementations/F06-v5.1-cart-mock/verification.md`와 `docs/spec-harness/implementations/F06-v5.1-cart-mock/upstream/scenarios.md` — 아래 검증 대상 시나리오 전문
- `src/api/cart.ts`, `src/mocks/cart.ts` — 앞 step이 만든 타입·분류·mock
- `src/hooks/useOrders.ts`, `src/hooks/usePayments.ts` — 회원 이메일을 넣은 query key, 로그인하지 않은 호출의 `UNAUTHORIZED`, 응답 전에 다시 부른 것을 막는 방식, 회원이 바뀐 결과를 가르는 방식
- `src/queryClient.ts`, `src/logError.ts` — 조회의 다시 부르기 기본값과 console 기록
- `src/pages/orders/OrdersPage.tsx`, `src/pages/orders/OrderDetailPage.tsx`, `src/components/order/CancelOrderControl.tsx` — 불러오지 못함·비었음·render 중에 오류를 던지는 방식, 화면 안에서 한 번 더 묻는 방식
- `src/components/layout/Header.tsx`, `src/components/ui/`, `src/components/payment/ActionNoticeAlert.tsx`, `src/components/order/orderSheet.ts`, `src/router/index.tsx`, `src/router/guards/PrivateRoute.tsx`, `src/hooks/useAuth.ts`
- `docs/conventions/common-handling.md` — 유형 표와 '코드를 쓰다 만난 예외'
- `docs/conventions/code-structure.md` — 레이어, 상태 관리, '데모 단계'
- `docs/conventions/spec-constitution.md` — 서버 상태값 해석, 금전 안전, 비밀 값

## 검증 대상

> 이 step이 확인하는 시나리오. 괄호에 그 시나리오가 나온 요구사항·완료 기준을 적는다.

- F06-SCN-014 살 수 있는 상품만 고를 수 있고 이유가 보인다 (F06-FR-005, F06-FR-008, F06-SC-002)
- F06-SCN-016 로그인한 채 열 때와 로그인한 직후의 헤더의 수, 수량 변경·삭제 응답 뒤의 수. 담기는 `product-detail-add` step이 확인한다 (F06-FR-009, F06-SC-004)
- F06-SCN-017 로그인하지 않은 조회·수량 변경·삭제가 `UNAUTHORIZED`로 끝난다. 담기는 `product-detail-add` step이 확인한다 (F06-FR-010)
- F06-SCN-024 장바구니 화면이 열린 동안 밖에서 바뀐 장바구니가 탭으로 돌아오면 보인다 (F06-FR-011)
- F06-SCN-025 수량 변경·삭제의 `INVALID_REQUEST` (F06-FR-006, F06-FR-007)
- F06-SCN-026 수량 변경이 범위 밖이라는 거부를 받음 (F06-FR-006, F06-SC-005)
- F06-SCN-029 수량 변경이 찾을 수 없다는 응답을 받음 (F06-FR-006)
- P-SCN-001 처음 고른 상태, 합계, 전체 선택 (P-FR-004)
- P-SCN-002 다시 조회한 뒤의 고른 상태 (P-FR-004)
- P-SCN-003 수량 변경이 끝날 때까지 막고, 다른 화면에 갔다 돌아와도 막혀 있으며, 끝난 뒤 바뀐 수량으로 주문서가 열린다. 응답을 기다리는 동안과 응답 뒤 다시 조회를 기다리는 동안 모두 화면을 옮겨 본다. 상품 상세의 담기는 `product-detail-add` step이 확인한다 (P-FR-005)
- P-SCN-004 수량 변경·삭제보다 먼저 보낸 조회의 답이 늦게 와서 다시 조회가 끝나기 전에 도착해도, 헤더의 수는 수량 변경·삭제 응답의 수다. 그 다시 조회가 실패해도 이 수가 남는다. 실패한 조회를 다시 부르는 동안 헤더가 있는 다른 화면으로 옮겨도 남는다. 다시 조회한 장바구니가 앞서 받은 것과 같으면 헤더의 수는 그 장바구니의 수가 된다. 담기는 `product-detail-add` step이 확인한다 (P-FR-006)
- P-SCN-008 고른 상품 삭제와 비우기의 확인. 확인 문구가 보일 때 고르기나 전체 선택을 누르면 문구가 닫힌다 (P-FR-008)
- P-SCN-009 조회가 계약에 없는 응답을 받음 (P-FR-009)
- P-SCN-010 수량 변경·삭제가 계약에 없는 응답을 받음 (P-FR-009)
- P-SCN-011 수량 변경·삭제의 결과를 모름 (P-FR-010)
- P-SCN-012 조회 실패와 다시 불러오기 (P-FR-010)
- P-SCN-013 수량 변경·삭제를 연달아 눌러도 한 번만 나간다 (P-FR-010)
- P-SCN-016 회원이 바뀌면 앞 회원의 장바구니와 수가 보이지 않는다 (F06-FR-010)
- P-SCN-018 로그인하지 않고 헤더의 장바구니를 누름 (F06-FR-010)
- P-SCN-019 빈 장바구니 (F06-FR-004)
- P-SCN-022 줄 표시, 줄 금액, 한 줄 삭제 (F06-FR-004, F06-FR-006, F06-FR-007)
- P-SCN-020 빌드·lint·전체 테스트

## 구현 지시

> 인터페이스와 핵심 제약 위주로 적고 내부 구현은 고정하지 않는다.

1. 위 검증 대상을 테스트로 먼저 옮긴다. hook은 `src/hooks/useCart.test.ts`, 화면은 `src/pages/cart/CartPage.test.tsx`와 `src/components/layout/Header.test.tsx`, 앱 라우터가 필요한 것은 `src/router/index.test.tsx`에 둔다. 테스트는 대상 파일 옆 `*.test.ts(x)`에 두고 `src/test/render.tsx`의 도우미로 그린다. 앱 테스트는 `src/router/index.test.tsx`의 방식(앱의 `routes`, `StrictMode`, 새 QueryClient)을 쓴다. 시간은 fake timer로 흘리고, 요청은 mock 함수가 불린 횟수와 인자로 확인한다.
2. `src/hooks/useCart.ts`에 장바구니 조회, 헤더의 수, 수량 변경, 삭제를 둔다. 응답 뒤의 순서(나가 있는 조회 버리기 → 응답의 수를 따로 두기 → 다시 조회), 따로 둔 수를 버리는 때, 남은 요청을 앱 전체에서 보는 것은 `data-layer.md` '캐시 · 오프라인'을 따른다. 이때 기준이 되는 회원은 요청을 보낸 때의 회원이다. 담기도 같은 규칙을 쓰므로 다음 step이 이어 쓸 수 있게 한 곳에 모으되, 담기 hook은 만들지 않는다.
3. 로그인하지 않은 호출은 mock을 부르지 않고 `UNAUTHORIZED`로 거절한다. 로그인하지 않은 동안 헤더는 조회를 저절로 보내지 않으므로, hook 테스트는 조회를 직접 불러(`refetch`) 확인한다.
4. 조회, 수량 변경, 삭제는 오프라인이어도 미루지 않는다(`networkMode: 'always'`). 다음 세 가지를 테스트한다. (1) 오프라인에서 보낸 수량 변경·삭제는 연결이 돌아와도 mock을 다시 부르지 않는다. (2) 오프라인에서 수량을 바꾸면 다시 조회가 끝난 뒤에야 바뀐 수량으로 버튼이 열린다. (3) 오프라인에서 조회가 계속 실패하면 3번 다시 부른 뒤 불러오지 못함이 된다.
5. 수량 변경·삭제는 결과를 화면이 나눌 수 있게 성공·거부(`code`)·로그인 필요·결과를 모름으로 돌려준다.
6. `Header.tsx`의 장바구니 버튼을 링크로 바꾸고 수를 보인다. 조회가 실패하거나 계약에 없는 값을 받아도 오류를 던지지 않는다.
7. `src/components/cart/`에 장바구니 주소와 장바구니의 상품 한 줄을, `src/pages/cart/CartPage.tsx`에 장바구니 화면을 만들고 `src/router/index.tsx`의 로그인 필요 경로에 `/cart`를 더한다. 1280px와 375px에서 가로로 넘치지 않게 한다.
8. 장바구니 화면은 화면을 연 뒤 받은 조회 결과만 쓴다. 그 전에는 불러오는 중이다.
9. 주문하기는 고른 상품·수량과 주문 경로 `CART`를 `OrderSheetState`로 실어 주문서로 간다.

## 주의사항

- 하지 마라: 장바구니 조회의 cache를 응답의 수나 짐작한 목록으로 바꾸기(`setQueryData`). 따로 둔 수의 key에는 `setQueryData`를 써도 된다. 이유: 직접 써넣은 값도 새로 조회한 값으로 취급되어 옛 목록이 새 목록처럼 보인다.
- 하지 마라: 따로 둔 수를 store나 모듈 변수에 두기. 이유: 서버가 준 값은 TanStack Query로 관리한다(`code-structure.md` '상태 관리').
- 하지 마라: component의 state나 ref만으로 남은 요청을 막기. 이유: 화면을 떠났다 돌아오면 풀린다(P-FR-005).
- 하지 마라: 수량 변경·삭제를 저절로 다시 보내기. 이유: 그사이 생긴 변경을 덮을 수 있다(`upstream/contract.md` '요청 규칙').
- 하지 마라: 고른 상태를 store나 브라우저 저장소에 두기. 이유: 화면을 열 때마다 살 수 있는 상품이 모두 골라져 있어야 한다(P-FR-004).
- 하지 마라: 합계를 주문서나 결제에 넘기기. 이유: 본 금액은 주문서가 상품을 다시 조회해 정한다(`spec-constitution.md`).
- 하지 마라: 화면 component(테스트 파일 제외)에서 `src/mocks/`를 가져오기. 이유: 서버를 연결할 때 hook 안만 바꾸기로 했다(`code-structure.md` '데모 단계').
- 하지 마라: 테스트 이름·주석에 spec 내부 ID(`P-FR-…`, `P-SCN-…`, `F01-…`, `F06-…`, `F07-…`)를 쓰기. 이유: spec은 작업 뒤 `_archive`로 옮겨져 코드에서 뜻을 잃는다.
- 하지 마라: `plan.md` '구조 결정'에 없는 파일(테스트 파일, `src/test/`의 도우미, `common-handling-checks.md` 제외)을 고치기. 꼭 고쳐야 하면 `blocked`로 멈춘다. 이유: 설계에서 검사하지 않은 변경이다.
- 하지 마라: 설계에 없는 예외를 임의로 처리하기. 이유: `common-handling.md` '코드를 쓰다 만난 예외' 표가 처리와 멈출 조건을 정한다. 공통 처리를 따른 것만 `common-handling-checks.md`에 적는다.

## Acceptance Criteria

```bash
npm run build
npm run lint
npm test
```
