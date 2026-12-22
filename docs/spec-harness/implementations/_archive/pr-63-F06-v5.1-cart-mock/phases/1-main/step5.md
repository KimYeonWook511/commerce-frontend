# Step 5 — cart-order-flow

> **헤더 문자열을 바꾸지 마라.** `## Acceptance Criteria`는 검증 스크립트가 정확히 이 문자열로 찾고,
> 코드블록은 ` ```bash ` 또는 ` ```sh `만 인정한다. 어긋나면 AC가 0개로 읽혀 검증이 실패로 처리된다.

## 목표

장바구니에서 연 주문서의 거부 안내를 장바구니로 연결하고 결제 완료 뒤 장바구니를 다시 조회하게 하며, 상품 상세부터 주문 내역까지 전체 흐름이 갇히지 않는지 앱 테스트로 확인한다. 빌드·lint·전체 테스트를 통과시킨다.

## 관련 문서

> 구현 전에 **읽을** 문서. 확인할 대상은 아래 `## 검증 대상`에 적는다.

- `docs/spec-harness/implementations/F06-v5.1-cart-mock/common-handling-checks.md` — 먼저 읽는다. 공통 처리를 따를 때마다 여기 적는다
- `docs/spec-harness/implementations/F06-v5.1-cart-mock/spec.md` — '정상 흐름', P-FR-006, P-FR-010, Edge Cases
- `docs/spec-harness/implementations/F06-v5.1-cart-mock/screens.md` — '화면 흐름', '화면별 상태'의 주문서 줄
- `docs/spec-harness/implementations/F06-v5.1-cart-mock/data-layer.md` — '요청 규칙 지키기', '캐시 · 오프라인'
- `docs/spec-harness/implementations/F06-v5.1-cart-mock/plan.md` — '구조 결정'
- `docs/spec-harness/implementations/F06-v5.1-cart-mock/verification.md`와 `docs/spec-harness/implementations/F06-v5.1-cart-mock/upstream/scenarios.md` — 아래 검증 대상 시나리오 전문
- `docs/spec-harness/implementations/_archive/pr-54-F07-v7-order-mock/upstream/scenarios.md` — F07-SCN-049·050·051 전문
- `src/pages/orders/OrderSheetPage.tsx`, `src/pages/orders/OrderSheetPage.test.tsx` — `CREATE_REJECTION_NOTICES`와 상품 목록 링크, 진행 중인 주문을 이어서 하기
- `src/hooks/usePayments.ts`, `src/pages/payments/PaymentResultPage.tsx` — 결제 상태 조회와 완료를 보이는 때, 다시 주문하기
- `src/hooks/useCart.ts`, `src/mocks/cart.ts`, `src/mocks/payments.ts` — 앞 step들이 만든 것
- `src/router/index.test.tsx` — 화면을 오가고 새로고침하는 앱 테스트
- `docs/conventions/common-handling.md` — 유형 표와 '코드를 쓰다 만난 예외'
- `docs/conventions/code-structure.md` — 레이어, 상태 관리, '데모 단계'
- `docs/conventions/spec-constitution.md` — 서버 상태값 해석, 금전 안전, 비밀 값

## 검증 대상

> 이 step이 확인하는 시나리오. 괄호에 그 시나리오가 나온 요구사항·완료 기준을 적는다.

- F06-SCN-015 고른 상품·수량·합계로 주문서가 열린다 (F06-FR-008, F06-SC-003)
- F07-SCN-049 장바구니에서 연 주문서로 결제하면 주문한 상품만 빠진다. 주문서를 새로고침한 뒤 주문, 뒤로 가기로 돌아와 주문, 이어서 하기도 같다 (F07-FR-001, F07-FR-019, F07-SC-011)
- F07-SCN-050 상품 화면에서 연 주문서로 결제하면 장바구니가 그대로다. 주문서를 새로고침한 뒤 주문, 뒤로 가기로 돌아와 주문, 이어서 하기도 같다 (F07-FR-001, F07-FR-019, F07-SC-011)
- F07-SCN-051 다시 주문하기로 연 주문서의 주문 경로 (F07-FR-019, F07-SC-011)
- P-SCN-004 결제로 수가 줄어든 뒤 로그아웃했다가 같은 회원으로 로그인하면 결제 전의 수가 보이지 않는다 (P-FR-006)
- P-SCN-006 결제 결과 화면이 완료로 바뀌면 헤더의 수가 바뀐다 (P-FR-006, F06-FR-011)
- P-SCN-014 상품 상세부터 주문 내역까지 뒤로 가기·앞으로 가기·새로고침 (P-FR-010)
- P-SCN-015 주문서 거부 안내의 링크 (F06-FR-008, F06-FR-005)
- 실행이 끝난 뒤 메인 세션이 하는 브라우저 확인(AC에 넣지 않는다): P-SCN-024 새로고침하면 장바구니가 빈다(P-FR-002), 그리고 `verification.md`의 확인 방법에 브라우저가 적힌 시나리오, 장바구니 화면과 상품 상세가 1280px와 375px에서 가로로 넘치지 않는지
- P-SCN-020 빌드·lint·전체 테스트

## 구현 지시

> 인터페이스와 핵심 제약 위주로 적고 내부 구현은 고정하지 않는다.

1. 위 검증 대상을 테스트로 먼저 옮긴다. 전체 흐름은 `src/router/index.test.tsx`, 거부 안내의 링크는 `src/pages/orders/OrderSheetPage.test.tsx`에도 둔다. 테스트는 대상 파일 옆 `*.test.ts(x)`에 두고 `src/test/render.tsx`의 도우미로 그린다. 앱 테스트는 `src/router/index.test.tsx`의 방식(앱의 `routes`, `StrictMode`, 새 QueryClient)을 쓴다. 시간은 fake timer로 흘리고, 요청은 mock 함수가 불린 횟수와 인자로 확인한다.
2. 새로고침은 같은 주소와 방문 기록의 state로 새 QueryClient에서 다시 그려 확인한다. mock은 그대로 남는다. 화면마다 로딩이 끝나고 할 수 있는 동작이나 링크가 보이는지 본다.
3. `OrderSheetPage.tsx`는 주문 경로가 `CART`이고 `ORDER_PRODUCT_NOT_ORDERABLE`이나 `ORDER_OUT_OF_STOCK`을 받으면 안내의 링크를 장바구니로 한다. 바로 주문이면 지금대로 상품 목록이다.
4. `usePayments.ts`에서, 결제 결과 화면이 떠 있는 동안 결제가 완료로 바뀐 것을 보면 `data-layer.md` '캐시 · 오프라인'대로 장바구니를 한 번만 다시 조회한다. 화면이 처음 받은 상태가 완료여도 한 번 다시 조회한다. 이 다시 조회는 승인 응답을 처리하는 코드나 결제 상태 조회 함수 안에 두지 않는다. 테스트로 두 가지를 확인한다. (1) 승인 응답으로 완료된 경우와 조회로 완료된 경우 모두 장바구니 조회가 한 번만 더 나간다. (2) 화면을 떠난 뒤 완료되면 나가지 않는다.
5. 테스트가 갇힘을 드러내면 `common-handling.md` '코드를 쓰다 만난 예외' 표대로 처리한다.
6. 마지막에 빌드·lint·전체 테스트를 돌려 통과시킨다.

## 주의사항

- 하지 마라: 상품이 빠질 때까지 장바구니를 되풀이해 조회하기. 이유: 계약은 빠지는 시간을 약속하지 않는다.
- 하지 마라: 헤더의 수를 주문 수량만큼 앱에서 빼기. 이유: 받은 값만 보인다.
- 하지 마라: 한 탭에서 회원이 바뀐 뒤 앞 회원의 주문서가 보이는 것을 고치기. 이유: 이번에는 받아들이고, 주문서를 서버가 갖게 될 때 없앤다(`spec.md` Edge Cases).
- 하지 마라: 지금 있는 테스트를 통과시키려고 결제·주문의 확인 내용을 약하게 고치기. 이유: 결제·주문의 동작은 그대로 둔다.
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
