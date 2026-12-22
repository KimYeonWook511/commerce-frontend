# Step 1 — cart-mock

> **헤더 문자열을 바꾸지 마라.** `## Acceptance Criteria`는 검증 스크립트가 정확히 이 문자열로 찾고,
> 코드블록은 ` ```bash ` 또는 ` ```sh `만 인정한다. 어긋나면 AC가 0개로 읽혀 검증이 실패로 처리된다.

## 목표

회원마다 나뉜 장바구니 mock과, 장바구니 응답의 타입·모양 검사·오류 분류를 만든다. 화면과 hook은 아직 없다.

## 관련 문서

> 구현 전에 **읽을** 문서. 확인할 대상은 아래 `## 검증 대상`에 적는다.

- `docs/spec-harness/implementations/F06-v5.1-cart-mock/common-handling-checks.md` — 먼저 읽는다. 공통 처리를 따를 때마다 여기 적는다
- `docs/spec-harness/implementations/F06-v5.1-cart-mock/spec.md` — P-FR-001, P-FR-002, P-FR-009, Edge Cases
- `docs/spec-harness/implementations/F06-v5.1-cart-mock/data-layer.md` — '응답 분류'(정본), 'mock'
- `docs/spec-harness/implementations/F06-v5.1-cart-mock/plan.md` — '구조 결정'
- `docs/spec-harness/implementations/F06-v5.1-cart-mock/verification.md`와 `docs/spec-harness/implementations/F06-v5.1-cart-mock/upstream/scenarios.md` — 아래 검증 대상 시나리오 전문
- `docs/spec-harness/implementations/F06-v5.1-cart-mock/upstream/contract.md` — '입력 제약', '판정 순서', '반영 지연'
- `docs/spec-harness/implementations/F06-v5.1-cart-mock/upstream/openapi.yaml` — `/cart` 경로의 요청·응답 모양
- `src/api/orders.ts`, `src/api/payments.ts`, `src/hooks/useOrders.ts` — 오류 class, 오류 분류, `parse…` 함수의 방식. `MalformedResponseError`가 두 곳에 있다
- `src/mocks/orders.ts`, `src/mocks/products.ts` — `settleMockOrders`, `findMockProduct`, `changeMockProduct`, `resetMockProducts`, 재고 정보가 없는 상품을 재고 0으로 보는 판정
- `docs/conventions/common-handling.md` — 유형 표와 '코드를 쓰다 만난 예외'
- `docs/conventions/code-structure.md` — 레이어, 상태 관리, '데모 단계'
- `docs/conventions/spec-constitution.md` — 서버 상태값 해석, 금전 안전, 비밀 값

## 검증 대상

> 이 step이 확인하는 시나리오. 괄호에 그 시나리오가 나온 요구사항·완료 기준을 적는다.

- F06-SCN-001 빈 장바구니에 담기 (F06-FR-001, F06-SC-001)
- F06-SCN-002 담긴 상품을 또 담으면 수량이 더해진다 (F06-FR-001, F06-SC-001)
- F06-SCN-003 수량 범위 (F06-FR-001, F06-SC-005)
- F06-SCN-004 품절·판매하지 않는 상품 거부. 품절은 판매 상태가 품절인 것과 재고 수량이 0인 것을 모두 본다 (F06-FR-002, F06-SC-005)
- F06-SCN-005 재고보다 많이 담으면 재고 부족으로 보인다 (F06-FR-002, F06-FR-004, F06-FR-005, F06-SC-002)
- F06-SCN-006 가득 찬 장바구니와 25개짜리 장바구니 (F06-FR-003, F06-SC-005)
- F06-SCN-007 조회의 순서와 값 (F06-FR-004, F06-SC-001)
- F06-SCN-008 바뀐 가격 (F06-FR-004, F06-FR-011, F06-FR-013, F06-SC-001)
- F06-SCN-009 살 수 있는지 네 값 (F06-FR-005, F06-FR-011, F06-FR-013, F06-SC-002)
- F06-SCN-010 판매 종료인 상품을 다시 담기 (F06-FR-002, F06-FR-005)
- F06-SCN-011 수량 변경 (F06-FR-006, F06-SC-001)
- F06-SCN-012 없는 상품의 수량 변경 (F06-FR-006)
- F06-SCN-013 한 번에 지우기 (F06-FR-007, F06-SC-001)
- F06-SCN-017 회원 A·B의 장바구니가 나뉜다. 로그인하지 않은 요청은 `cart-screen` step이 hook 테스트로 확인한다 (F06-FR-010)
- F06-SCN-020 두 담기를 기다리지 않고 잇달아 보낸 결과 (F06-FR-001, F06-FR-003)
- F06-SCN-022 거부가 겹칠 때의 순서 (F06-FR-001, F06-FR-002, F06-FR-003, F06-FR-006)
- F06-SCN-023 여러 번 조회해도 같은 순서 (F06-FR-004)
- F06-SCN-024 다른 곳에서 지운 상품이 다음 조회에 없다. 화면은 `cart-screen` step이 확인한다 (F06-FR-011)
- P-SCN-020 빌드·lint·전체 테스트

## 구현 지시

> 인터페이스와 핵심 제약 위주로 적고 내부 구현은 고정하지 않는다.

1. 위 검증 대상을 새로 만드는 `src/mocks/cart.test.ts`로 먼저 옮긴다. 모양 검사와 오류 분류는 `src/api/cart.test.ts`에서 `data-layer.md` '응답 분류'의 두 표와 '모양이 어긋났다고 보는 것'의 항목마다 확인한다. 테스트는 대상 파일 옆 `*.test.ts(x)`에 두고 `src/test/render.tsx`의 도우미로 그린다. 앱 테스트는 `src/router/index.test.tsx`의 방식(앱의 `routes`, `StrictMode`, 새 QueryClient)을 쓴다. 시간은 fake timer로 흘리고, 요청은 mock 함수가 불린 횟수와 인자로 확인한다.
2. `src/api/errors.ts`로 `MalformedResponseError`를 옮기고 `src/api/payments.ts`와 `src/hooks/useOrders.ts`의 것은 지운다. 결제·주문의 동작은 바꾸지 않는다.
3. `src/api/cart.ts`에 요청·응답 타입, 요청별 계약 오류 `code`, `CartError`, 오류 분류, 응답 검사를 둔다. 분류 결과는 조회면 조회 실패·로그인 필요·그 밖, 담기·수량 변경·삭제면 거부(계약 오류 `code`)·로그인 필요·결과를 모름으로 갈린다. 계약에 없는 `code`와 어긋난 모양은 console에 남길 수 있게 구분한다.
4. `src/mocks/products.ts`에 상품을 더하는 테스트용 함수를 둔다. `resetMockProducts`를 부르면 더한 상품이 없어진다.
5. `src/mocks/cart.ts`에 조회, 담기, 수량 변경, 삭제와, 테스트용으로 모두 비우는 함수, 담기 제한을 거치지 않고 채우는 함수를 둔다. 규칙은 `data-layer.md` 'mock'을 따른다. 거부할 때는 주문 mock이 `OrderError`를 던지는 것처럼 `CartError`를 던진다.

## 주의사항

- 하지 마라: 판정과 반영 사이에 `await`나 타이머를 두기. 이유: 잇달아 보낸 요청이 겹쳐 20개나 99개를 넘게 담길 수 있다.
- 하지 마라: 장바구니에 상품 이름·가격·재고를 복사해 두기. 이유: 조회할 때의 상품 값이 보여야 한다(F06-FR-011).
- 하지 마라: 장바구니를 `localStorage`나 `sessionStorage`에 저장하기. 이유: 다른 mock처럼 새로고침하면 처음 상태로 돌아간다(P-FR-002).
- 하지 마라: mock에 로그인 확인을 넣기. 이유: hook이 한다. 주문·결제 mock과 같다.
- 하지 마라: 이 step에서 결제 mock을 고치기. 이유: `remove-paid-items` step이 한다.
- 하지 마라: 테스트 이름·주석에 spec 내부 ID(`P-FR-…`, `P-SCN-…`, `F01-…`, `F06-…`, `F07-…`)를 쓰기. 이유: spec은 작업 뒤 `_archive`로 옮겨져 코드에서 뜻을 잃는다.
- 하지 마라: `plan.md` '구조 결정'에 없는 파일(테스트 파일, `src/test/`의 도우미, `common-handling-checks.md` 제외)을 고치기. 꼭 고쳐야 하면 `blocked`로 멈춘다. 이유: 설계에서 검사하지 않은 변경이다.
- 하지 마라: 설계에 없는 예외를 임의로 처리하기. 이유: `common-handling.md` '코드를 쓰다 만난 예외' 표가 처리와 멈출 조건을 정한다. 공통 처리를 따른 것만 `common-handling-checks.md`에 적는다.

## Acceptance Criteria

```bash
npm run build
npm run lint
npm test
```
