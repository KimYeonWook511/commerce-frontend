# Step 2 — order-create-mock

> **헤더 문자열을 바꾸지 마라.** `## Acceptance Criteria`는 검증 스크립트가 정확히 이 문자열로 찾고,
> 코드블록은 ` ```bash ` 또는 ` ```sh `만 인정한다. 어긋나면 AC가 0개로 읽혀 검증이 실패로 처리된다.

## 목표

상품 mock을 바꿀 수 있는 데이터로 만들고, 주문 mock이 회원별로 계약의 판정 순서대로 주문을 만들고 진행 중인 주문과 주문 내역을 돌려준다.

## 관련 문서

> 구현 전에 **읽을** 문서. 확인할 대상은 아래 `## 검증 대상`에 적는다.

- `docs/spec-harness/implementations/F07-v7-order-mock/data-layer.md` — '## mock'의 '회원'(주문·결제 mock 함수의 회원 인자는 생략할 수 없고, 주문·결제 hook은 모두 로그인한 이메일을 넘긴다)·'상품'·'판정'·'mock 주문 결과'·'mock 설정 저장'
- `docs/spec-harness/implementations/F07-v7-order-mock/spec.md` — P-FR-001, P-FR-007
- `src/mocks/orders.ts`, `src/mocks/products.ts`, `src/hooks/useOrders.ts`, `src/hooks/useProducts.ts`, `src/hooks/useOrders.test.ts` — 지금 mock과 그것을 부르는 hook
- `docs/spec-harness/implementations/F07-v7-order-mock/verification.md` — 위쪽 확인 방법과 아래 검증 대상의 시나리오 전문
- `docs/spec-harness/implementations/F07-v7-order-mock/upstream/contract.md` — 판정 순서, 입력 제약, 식별, 요청 규칙, 오류 코드
- `docs/conventions/common-handling.md` — '코드를 쓰다 만난 예외'
- `docs/spec-harness/implementations/F07-v7-order-mock/common-handling-checks.md` — 먼저 읽는다. 공통 처리를 따랐으면 여기 적는다

## 검증 대상

> 이 step이 확인하는 시나리오. 괄호에 그 시나리오가 나온 요구사항·완료 기준을 적는다.
> 시나리오로 표현되지 않는 step(순수 리팩터·마이그레이션)은 요구를 직접 적거나 "기존 동작 유지"를 쓴다.

- F07-SCN-001 주문 생성이 본 금액과 같은 주문 금액과 `INIT`을 돌려준다 (F07-FR-001, F07-SC-001)
- F07-SCN-004 여러 상품을 주문하면 상품마다 재고가 준다 (F07-FR-003)
- F07-SCN-005 재고가 모자라거나 재고 정보가 없으면 `ORDER_OUT_OF_STOCK`이고 재고가 그대로다 (F07-FR-003, F07-FR-009)
- F07-SCN-007 없는 상품·삭제된 상품·판매 중지 상품은 `ORDER_PRODUCT_NOT_ORDERABLE` (F07-FR-004, F07-FR-009)
- F07-SCN-008 품절 상태 상품은 재고가 남아도 `ORDER_OUT_OF_STOCK` (F07-FR-004)
- F07-SCN-010 본 금액이 지금 합계와 다르면 `ORDER_AMOUNT_CHANGED` (F07-FR-005, F07-FR-009)
- F07-SCN-012 가격이 바뀌어도 합계가 같으면 주문된다 (F07-FR-005)
- F07-SCN-014 같은 키·같은 내용이면 같은 주문이고 재고가 더 줄지 않는다 (F07-FR-007)
- F07-SCN-017 묶인 키에 다른 내용이 오면 `ORDER_IDEMPOTENCY_KEY_CONFLICT` (F07-FR-007, F07-FR-009)
- F07-SCN-018 거부된 키로 재고가 생긴 뒤 보내면 주문된다 (F07-FR-007)
- F07-SCN-019 주문 생성의 입력 제약을 어기면 `INVALID_REQUEST`, 수량 1과 99는 주문된다 (F07-FR-008)
- F07-SCN-028 진행 중인 주문이 있으면 새 키의 주문 생성이 `ORDER_IN_PROGRESS`. 확인 중인 결제가 있을 때는 다음 step이 확인한다 (F07-FR-013, F07-SC-008)
- F07-SCN-031 남의 주문에 묶인 키로 보내면 자기 주문이 새로 생긴다 (F07-FR-007, F07-FR-015)
- F07-SCN-047 진행 중인 주문 조회에 남의 주문이 없다 (F07-FR-015)
- P-SCN-007 mock 주문 결과가 상품을 판정할 차례가 된 요청에서만 첫 상품을 바꾸고 재고 수량은 그대로다 (P-FR-007)
- P-SCN-009 회원이 바뀌면 앞 회원의 진행 중인 주문과 주문 내역의 주문이 없다 (P-FR-001)
- P-SCN-015 주문 내역에 자기 주문만 있고 처음 결제 완료 주문 두 건은 회원마다 있다 (P-FR-001)

## 구현 지시

> 인터페이스와 핵심 제약 위주로 적고 내부 구현은 고정하지 않는다.

1. 위 검증 대상을 테스트로 먼저 옮긴다. 테스트는 대상 파일 옆 `*.test.ts(x)`에 둔다. (`src/mocks/orders.test.ts`, 상품 mock은 `src/mocks/products.test.ts`)
2. `src/mocks/products.ts`를 `data-layer.md` '상품' 표대로 바꾼다. 테스트가 상품 상태를 바꾸는 함수와 처음 상태로 되돌리는 함수를 둔다. 상품 조회·목록은 복사본을 돌려준다.
3. `src/mocks/orders.ts`에 회원(이메일)별 주문 생성, 진행 중인 주문 조회, 주문 내역을 만든다. 판정은 계약 '판정 순서'·'입력 제약'대로, 주문 멱등 키는 '판정'대로 한다. 주문을 만들 때 mock 결제 기한과 밀리초 단위 시각을 주문에 적는다. 응답은 `1-data` step1의 타입을 쓰고 거부는 `OrderError`로 던진다.
4. mock 결제 기한과 mock 주문 결과의 선택을 모듈 변수와 구독 함수로 둔다(`data-layer.md` 'mock 설정 저장'). 이것을 받는 hook(`useMockOrderOptions`)은 `2-screens` step1이 만든다.
5. 바뀐 mock 함수를 부르는 hook(`useOrders`, `useInProgressOrder`, 주문 내역의 `useCancelOrder` 등)은 로그인한 이메일을 넘기도록 맞추고, mock 함수의 회원 인자는 생략할 수 없게 둔다. 화면은 빌드와 기존 테스트가 통과할 만큼만 맞추고, 주문 내역 화면(`src/pages/orders/OrdersPage.tsx`) 밖은 고치지 않는다. 새 hook은 `1-data` step4가, 화면 동작은 `2-screens`가 만든다.
6. 설계에 없는 예외를 만나면 `common-handling.md` '코드를 쓰다 만난 예외' 표 순서대로 처리한다. `blocked`로 멈출지는 그 표가 정하고, 공통 처리를 따른 것만 `common-handling-checks.md`에 적는다.

## 주의사항

- 하지 마라: 거부된 주문 생성에서 재고나 주문 멱등 키를 바꾸기. 이유: 거부된 요청은 아무것도 바꾸지 않는다(F07-FR-009).
- 하지 마라: mock 데이터나 mock 설정을 store에 두기. 이유: `code-structure.md` '데모 단계'.
- 하지 마라: `src/api/`, `src/hooks/`, `src/store/`, `src/mocks/`에서 `window`·`document`·브라우저 저장소를 쓰기. 이유: 플랫폼 독립 레이어다(`code-structure.md`).
- 하지 마라: 테스트 이름·주석에 spec·ADR 내부 ID(`P-FR-…`, `P-SCN-…`, `F07-…`, `ADR-L…`)를 쓰기. 이유: spec은 작업 뒤 `_archive`로 옮겨져 코드에서 뜻을 잃는다.
- 하지 마라: `docs/spec-harness/implementations/F07-v7-order-mock/upstream/`을 고치기. 이유: 가져온 기능 spec은 읽기만 한다.

## Acceptance Criteria

```bash
npm test -- src/mocks/orders.test.ts src/mocks/products.test.ts
npm test
npm run build
npm run lint
```
