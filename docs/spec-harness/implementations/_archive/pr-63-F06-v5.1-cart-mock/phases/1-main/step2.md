# Step 2 — remove-paid-items

> **헤더 문자열을 바꾸지 마라.** `## Acceptance Criteria`는 검증 스크립트가 정확히 이 문자열로 찾고,
> 코드블록은 ` ```bash ` 또는 ` ```sh `만 인정한다. 어긋나면 AC가 0개로 읽혀 검증이 실패로 처리된다.

## 목표

결제 mock이 결제 시도를 완료로 바꿀 때, 장바구니에서 연 주문이면 주문한 상품을 주문 수량만큼 장바구니 mock에서 한 번만 뺀다.

## 관련 문서

> 구현 전에 **읽을** 문서. 확인할 대상은 아래 `## 검증 대상`에 적는다.

- `docs/spec-harness/implementations/F06-v5.1-cart-mock/common-handling-checks.md` — 먼저 읽는다. 공통 처리를 따를 때마다 여기 적는다
- `docs/spec-harness/implementations/F06-v5.1-cart-mock/spec.md` — P-FR-003, Clarifications의 장바구니에서 빼는 자리
- `docs/spec-harness/implementations/F06-v5.1-cart-mock/data-layer.md` — 'mock'의 결제 완료 항목
- `docs/spec-harness/implementations/F06-v5.1-cart-mock/plan.md` — '구조 결정'의 의존 방향
- `docs/spec-harness/implementations/F06-v5.1-cart-mock/verification.md` — 아래 검증 대상의 확인 방법
- `docs/spec-harness/implementations/_archive/pr-62-F01-v5-payment-mock/upstream/scenarios.md`, `docs/spec-harness/implementations/_archive/pr-62-F01-v5-payment-mock/upstream/spec.md` — F01-SCN-056~060·063·064, F01-FR-019·020 전문
- `docs/spec-harness/implementations/_archive/pr-54-F07-v7-order-mock/upstream/scenarios.md` — F07-SCN-029·052 전문
- `src/mocks/payments.ts`, `src/mocks/payments.test.ts` — `revealApproval`, 확인 중을 확정하는 타이머, 늦게 처리되는 승인
- `src/mocks/orders.ts` — `MockOrder`의 회원·품목·주문 경로, 주문 만들기·포기·취소·만료
- `src/mocks/cart.ts`, `src/mocks/cart.test.ts` — 앞 step이 만든 장바구니 mock
- `docs/conventions/common-handling.md` — 유형 표와 '코드를 쓰다 만난 예외'
- `docs/conventions/code-structure.md` — 레이어, 상태 관리, '데모 단계'
- `docs/conventions/spec-constitution.md` — 서버 상태값 해석, 금전 안전, 비밀 값

## 검증 대상

> 이 step이 확인하는 시나리오. 괄호에 그 시나리오가 나온 요구사항·완료 기준을 적는다.

- F01-SCN-056 주문 수량만큼 빠지고 주문하지 않은 상품은 그대로다 (F01-FR-019, F01-SC-011)
- F01-SCN-057 결제하는 동안 더 담은 경우 (F01-FR-019, F01-SC-011)
- F01-SCN-058 빠질 상품이 장바구니에 없는 경우 (F01-FR-019)
- F01-SCN-059 확인 중을 거친 완료, 늦게 처리된 완료, 여러 번 보낸 승인 요청과 조회에도 한 번만 빠진다 (F01-FR-019, F01-SC-011)
- F01-SCN-060 실패·받아들이지 않음·중단·확인 중·주문 만료·기존 주문 포기면 그대로고, 완료 뒤 취소해도 다시 담기지 않는다 (F01-FR-020, F01-SC-011)
- F01-SCN-063 두 주문이 잇달아 완료된 경우 (F01-FR-019, F01-SC-011)
- F01-SCN-064 바로 주문이면 그대로다 (F01-FR-020, F01-SC-011)
- F07-SCN-029 주문을 만든 직후에는 장바구니가 그대로다 (F07-FR-014, F07-SC-011)
- F07-SCN-052 장바구니에 없는 상품도 장바구니 주문으로 주문된다 (F07-FR-001)
- P-SCN-020 빌드·lint·전체 테스트

## 구현 지시

> 인터페이스와 핵심 제약 위주로 적고 내부 구현은 고정하지 않는다.

1. 위 검증 대상을 `src/mocks/cart.test.ts`나 `src/mocks/payments.test.ts`로 먼저 옮긴다. 주문·결제·장바구니 mock을 실제로 이어 확인한다. F01-SCN-059에는 회원 A와 B가 같은 상품을 담은 채 A의 결제가 확인 중일 때 B로 로그인하고, 완료되면 A의 장바구니에서만 빠지는 경우를 넣는다. 테스트는 대상 파일 옆 `*.test.ts(x)`에 두고 `src/test/render.tsx`의 도우미로 그린다. 앱 테스트는 `src/router/index.test.tsx`의 방식(앱의 `routes`, `StrictMode`, 새 QueryClient)을 쓴다. 시간은 fake timer로 흘리고, 요청은 mock 함수가 불린 횟수와 인자로 확인한다.
2. `src/mocks/cart.ts`에 회원과 품목(상품 번호·주문 수량)을 받아 장바구니에서 빼는 함수를 둔다. 장바구니 수량이 주문 수량 이하면 그 상품이 없어지고, 없는 상품은 건너뛴다.
3. `src/mocks/payments.ts`의 `revealApproval`에서 시도를 `SUCCEEDED`로 바꾸는 바로 그 자리에서, 주문 경로가 `CART`면 그 주문의 회원과 품목으로 위 함수를 부른다.

## 주의사항

- 하지 마라: 지금 로그인한 회원의 장바구니에서 빼기. 이유: 확인 중에 회원이 바뀔 수 있다. 주문의 회원으로 뺀다.
- 하지 마라: 결제 상태 조회나 화면에서 빼기. 이유: 여러 번 불려 두 번 빠질 수 있다(F01-SCN-059).
- 하지 마라: 주문을 만들 때 빼기. 이유: 결제하지 않은 주문은 장바구니를 바꾸지 않는다(F07-FR-014).
- 하지 마라: 주문·상품 mock이 장바구니 mock을 가져오기. 이유: 의존 방향은 결제 → 장바구니 → 주문·상품이다(`plan.md`).
- 하지 마라: 테스트 이름·주석에 spec 내부 ID(`P-FR-…`, `P-SCN-…`, `F01-…`, `F06-…`, `F07-…`)를 쓰기. 이유: spec은 작업 뒤 `_archive`로 옮겨져 코드에서 뜻을 잃는다.
- 하지 마라: `plan.md` '구조 결정'에 없는 파일(테스트 파일, `src/test/`의 도우미, `common-handling-checks.md` 제외)을 고치기. 꼭 고쳐야 하면 `blocked`로 멈춘다. 이유: 설계에서 검사하지 않은 변경이다.
- 하지 마라: 설계에 없는 예외를 임의로 처리하기. 이유: `common-handling.md` '코드를 쓰다 만난 예외' 표가 처리와 멈출 조건을 정한다. 공통 처리를 따른 것만 `common-handling-checks.md`에 적는다.

## Acceptance Criteria

```bash
npm run build
npm run lint
npm test
```
