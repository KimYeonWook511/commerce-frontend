# Step 5 — order-items-owner

> **헤더 문자열을 바꾸지 마라.** `## Acceptance Criteria`는 검증 스크립트가 정확히 이 문자열로 찾고,
> 코드블록은 ` ```bash ` 또는 ` ```sh `만 인정한다. 어긋나면 AC가 0개로 읽혀 검증이 실패로 처리된다.

## 목표

방문 기록의 주문 상품에 그 상품을 고른 회원의 번호를 함께 실어, 회원이 바뀐 뒤 앞 회원이 고른 상품으로 주문하지 못하게 한다.

## 관련 문서

> 구현 전에 **읽을** 문서. 확인할 대상은 아래 `## 검증 대상`에 적는다.

- `docs/spec-harness/implementations/F03-v6-auth-api/common-handling-checks.md` — **먼저 읽는다.** 공통 처리를 따를 때마다 여기 적는다
- `docs/conventions/common-handling.md` — '코드를 쓰다 만난 예외'
- `docs/conventions/code-structure.md` — 상태 관리, API 호출, 플랫폼 독립 레이어, 테스트
- `docs/spec-harness/implementations/F03-v6-auth-api/verification.md` — 아래 검증 대상의 시나리오 전문과 확인 방법
- `docs/spec-harness/implementations/F03-v6-auth-api/spec.md` — P-FR-002, P-FR-003, P-FR-013
- `docs/spec-harness/implementations/F03-v6-auth-api/screens.md` — '앞 회원의 것이 보이지 않게'
- `docs/spec-harness/implementations/F03-v6-auth-api/adr.md` — ADR-L4
- `docs/adr/20261215-pr54-order-sheet-in-history-state.md` — 그대로 남는 결정과 까닭
- `src/components/order/orderSheet.ts`, `src/components/order/ReorderLink.tsx`, `src/components/payment/PaymentStarter.tsx`, `src/components/payment/usePaymentStarter.ts`
- `src/pages/products/ProductDetailPage.tsx`, `src/pages/cart/CartPage.tsx`, `src/pages/orders/OrderSheetPage.tsx`, `src/pages/payments/PaymentResultPage.tsx`
- `src/router/index.test.tsx`, `src/pages/orders/OrderSheetPage.test.tsx`, `src/pages/payments/PaymentResultPage.test.tsx`

## 검증 대상

> 이 step이 확인하는 시나리오. 괄호에 그 시나리오가 나온 요구사항·완료 기준을 적는다.

- P-SCN-012 앞 회원이 상품을 고른 주문서를 다른 회원이 뒤로 가기로 열면 주문할 상품이 없다고 보인다. 결제 결과 화면의 다시 주문하기도 보이지 않는다. 그사이 새로고침했어도 같다. 같은 회원이면 상품이 남아 있다 (P-FR-013)
- F03-SCN-046 다른 회원으로 로그인한 뒤 뒤로 가도 앞 회원의 것이 보이지 않는다 (F03-FR-011)
- P-SCN-010 주문서에서 로그인이 끝났다가 같은 회원으로 로그인해 돌아오면 주문할 상품이 남아 있다 (F03-FR-009)
- P-SCN-013 장바구니·주문·결제·취소 mock 화면의 기존 테스트가 회원 번호와 돌아갈 화면의 모양을 고친 것 말고는 그대로 통과한다 (P-FR-002)
- P-SCN-014 주문서 → 결제창 → 결제 결과 → 주문 내역에서 뒤로 가기·앞으로 가기·새로고침을 해도 로그인 화면으로 가지 않고 로딩이 끝난다 (P-FR-003)

## 구현 지시

> 인터페이스와 핵심 제약 위주로 적고 내부 구현은 고정하지 않는다.

1. 위 검증 대상을 `src/components/order/orderSheet.test.ts`와 `src/router/index.test.tsx`에 테스트로 먼저 옮긴다. 회원이 바뀌는 것은 로그아웃하고 다른 회원으로 로그인하는 화면 흐름으로 확인한다.
2. `OrderSheetState`에 `memberId: number`를 필수로 더한다. 읽는 함수는 지금 회원의 번호를 받아, state의 `memberId`가 없거나 양의 정수가 아니거나 지금 회원의 번호와 다르면 `null`을 돌려준다. 결제 결과 화면의 `reorder`를 읽는 함수도 같다.
3. `memberId`를 싣는 곳은 상품 상세의 주문하기, 장바구니의 주문하기, 결제 부품의 다시 주문하기와 결제 결과 화면으로 넘기는 `reorder`다. 결제 부품은 결제창을 연 회원의 번호를 싣는다.
4. 주문서는 상품이 없을 때 지금 있는 "주문할 상품이 없습니다."를 보이고, 결제 결과 화면은 다시 주문하기를 보이지 않는다. 새 문구를 만들지 않는다.
5. 방문 기록의 state를 확인하던 기존 단언에는 회원 번호만 더한다.
6. 설계에 없는 예외를 만나면 `docs/conventions/common-handling.md`의 '코드를 쓰다 만난 예외' 표 순서대로 처리한다. `blocked`로 멈출지는 그 표가 정하고, 공통 처리를 따른 것만 그때마다 `common-handling-checks.md`에 적는다.

## 주의사항

- 하지 마라: `memberId`를 선택 값으로 두거나 없을 때 지금 회원의 것으로 보기. 이유: 싣는 것을 빠뜨린 곳이 빌드에서 드러나지 않고, 앞 회원의 상품이 다른 회원의 주문이 된다.
- 하지 마라: 화면마다 누가 봤는지를 메모리에 기억해 막기. 이유: 새로고침하면 사라져 막지 못한다.
- 하지 마라: 회원 번호를 주소나 화면에 드러내기. 이유: 방문 기록의 state에만 있으면 된다.
- 하지 마라: 주문·결제의 멱등 키나 다시 보내는 규칙을 고치기. 이유: 이번 범위가 아니다.
- 하지 마라: 비밀번호, 토큰, 이메일을 console, 오류 메시지, 테스트의 스냅숏에 남기기. 이유: 남이 읽을 수 있는 곳에 비밀 값이 남는다. 테스트의 이메일은 `example.com` 주소만 쓴다.
- 하지 마라: `src/api/`, `src/hooks/`, `src/store/`에서 `window`·`document`·`navigator`를 쓰거나, `localStorage`를 `src/store/authStore.ts`와 이미 쓰고 있는 두 store 밖에서 쓰기. 이유: 세 폴더는 React Native에서 다시 쓴다.
- 하지 마라: 테스트 이름·주석에 spec·ADR 내부 ID(`F03-…`, `P-FR-…`, `P-SCN-…`, `ADR-L…`)를 쓰기. 이유: spec은 작업 뒤 `_archive`로 옮겨져 코드에서 뜻을 잃는다.
- 하지 마라: `docs/spec-harness/implementations/F03-v6-auth-api/upstream/`과 `src/mocks/`의 테스트 아닌 파일을 고치기. 이유: 가져온 기능 spec은 읽기만 하고, mock 화면은 전과 같이 동작해야 한다.
- 하지 마라: `docs/architecture.md`, `docs/conventions/`, `docs/adr/`를 고치기. 이유: 루트 문서는 모든 step이 끝난 뒤 한 번에 고친다.
- 하지 마라: 개발 서버나 백엔드 서버를 띄우거나 실제 서버로 요청을 보내기. 이유: 사용자의 로컬 데이터가 바뀐다. 브라우저 확인은 메인 에이전트가 한다.

## Acceptance Criteria

```bash
npm test -- src/components/order src/router src/pages/orders src/pages/payments src/pages/cart src/pages/products
npm test
npm run build
npm run lint
test -f src/components/order/orderSheet.test.ts
grep -n "memberId: number" src/components/order/orderSheet.ts
# expect: 1
grep -rnE '\b(window|document|navigator)\b' src/api src/hooks src/store --include='*.ts' --exclude='*.test.ts'
git diff --quiet "$(git merge-base develop HEAD)" -- src/mocks ':(exclude)src/mocks/*.test.ts'
```
