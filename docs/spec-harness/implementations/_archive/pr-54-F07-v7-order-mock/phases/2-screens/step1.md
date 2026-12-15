# Step 1 — order-sheet

> **헤더 문자열을 바꾸지 마라.** `## Acceptance Criteria`는 검증 스크립트가 정확히 이 문자열로 찾고,
> 코드블록은 ` ```bash ` 또는 ` ```sh `만 인정한다. 어긋나면 AC가 0개로 읽혀 검증이 실패로 처리된다.

## 목표

주문서 화면을 만들고 상품 상세의 주문하기가 주문서를 연다. 결제하기는 주문 생성 → 결제 시작 → mock 결제창을 잇고, mock 설정을 둔다.

## 관련 문서

> 구현 전에 **읽을** 문서. 확인할 대상은 아래 `## 검증 대상`에 적는다.

- `docs/spec-harness/implementations/F07-v7-order-mock/screens.md` — '화면 흐름', '주문서', '결제하기를 누르면', '화면별 상태'(진행 중인 주문 안내 제외), '계약 오류 → 화면 반응'의 주문 생성
- `docs/spec-harness/implementations/F07-v7-order-mock/spec.md` — '정상 흐름', P-FR-002~005, P-FR-007, P-FR-010, P-FR-013, 공통 처리 표
- `docs/spec-harness/implementations/F07-v7-order-mock/data-layer.md` — 'hook'의 `useMockOrderOptions`, '요청 규칙 지키기', '기기 저장', '## mock'의 'mock 설정 저장'
- `docs/spec-harness/implementations/F07-v7-order-mock/adr.md` — ADR-L1, ADR-L2
- `src/components/payment/PaymentStarter.tsx`, `src/components/payment/MockCheckout.tsx`, `src/pages/products/ProductDetailPage.tsx`, `src/router/index.tsx`, `src/pages/ErrorPage.tsx`, `src/test/` — 지금 결제 부품, 상품 상세, 라우팅
- `docs/conventions/code-structure.md` — '데모 단계'
- `docs/spec-harness/implementations/F07-v7-order-mock/verification.md` — 위쪽 확인 방법과 아래 검증 대상의 시나리오 전문
- `docs/spec-harness/implementations/F07-v7-order-mock/upstream/contract.md` — 판정 순서, 입력 제약, 식별, 요청 규칙, 오류 코드
- `docs/conventions/common-handling.md` — '코드를 쓰다 만난 예외'
- `docs/spec-harness/implementations/F07-v7-order-mock/common-handling-checks.md` — 먼저 읽는다. 공통 처리를 따랐으면 여기 적는다

## 검증 대상

> 이 step이 확인하는 시나리오. 괄호에 그 시나리오가 나온 요구사항·완료 기준을 적는다.
> 시나리오로 표현되지 않는 step(순수 리팩터·마이그레이션)은 요구를 직접 적거나 "기존 동작 유지"를 쓴다.

- F07-SCN-001 주문서에서 결제하기를 누르면 결제창에 주문 금액이 보인다 (F07-FR-001)
- F07-SCN-002 주문서를 열고 나가면 주문 생성을 보내지 않는다 (F07-FR-002, F07-SC-001)
- F07-SCN-003 결제창을 닫거나 실패한 뒤 다시 결제하면 같은 주문이다 (F07-FR-002, F07-SC-004)
- F07-SCN-011 금액이 바뀌었다는 거부 뒤 바뀐 합계가 보이고 다시 누르면 주문된다 (F07-FR-005)
- F07-SCN-019 상품 상세의 수량은 1~99 안에서만 고른다 (F07-FR-008)
- F07-SCN-032 응답을 못 받은 뒤 다시 누르거나 연달아 눌러도 같은 키로 보낸다 (F07-FR-007, F07-SC-004)
- F07-SCN-034 결제 완료·결제할 수 없는 주문이라는 응답 뒤 다시 누르면 새 키로 새 주문 (F07-FR-007)
- F07-SCN-050 상품 상세에서 연 주문서가 `DIRECT`를 싣고 새로고침·뒤로 가기에도 같다 (F07-FR-019)
- F07-SCN-053 주문 생성의 `INVALID_REQUEST` 안내 (F07-FR-008)
- F07-SCN-054 `ORDER_IDEMPOTENCY_KEY_CONFLICT` 안내 (F07-FR-007)
- F07-SCN-055 `ORDER_PRODUCT_NOT_ORDERABLE`·`ORDER_OUT_OF_STOCK` 안내 (F07-FR-003, F07-FR-004)
- F07-SCN-059 주문 생성의 거부마다 결제창이 열리지 않는다 (F07-FR-001)
- F07-SCN-060 다시 보낸 주문 생성이 `PAID`면 이미 결제된 주문 안내 (F07-FR-007)
- P-SCN-002 새로고침·뒤로 가기로 같은 내용과 새 키, 같은 화면은 같은 키, 수량 조작이 없다 (P-FR-002, P-FR-003, P-FR-013)
- P-SCN-003 state 없이 열면 주문할 상품이 없다는 안내, 로그인하지 않으면 로그인 화면 (P-FR-002)
- P-SCN-004 상품 상세의 주문하기는 주문을 만들지 않고 주문서를 연다 (P-FR-005)
- P-SCN-006 주문서에서 mock 결제 기한을 고른다 (P-FR-010)
- P-SCN-007 mock 주문 결과를 고르면 각 거부가 보이고, 가격 바뀜 뒤 정상으로 다시 누르면 주문된다 (P-FR-007)
- P-SCN-008 주문 생성의 계약에 없는 값이면 오류 화면이고 결제창이 열리지 않는다 (P-FR-008)
- P-SCN-010 주문 생성 결과를 끝내 모르면 안내와 주문 내역 링크, 다시 누르면 같은 키 (P-FR-011)
- P-SCN-012 없는 상품, 상품 불러오기 실패 (P-FR-011)
- P-SCN-013 결제하기를 연달아 눌러도 한 번만 나간다 (P-FR-011)
- P-SCN-014 결제창을 닫으면 안내 없이 주문서, 인증 실패는 안내 (P-FR-011)
- P-SCN-017 결제 시작의 결과를 모르면 결제 화면과 같은 안내(`screens.md` '결제하기를 누르면' 4)가 보이고 다시 누르면 같은 주문 멱등 키로 보내며, 결제할 주문이 바뀌면 새 결제 멱등 키 (P-FR-003)

## 구현 지시

> 인터페이스와 핵심 제약 위주로 적고 내부 구현은 고정하지 않는다.

1. 위 검증 대상을 테스트로 먼저 옮긴다. 테스트는 대상 파일 옆 `*.test.ts(x)`에 둔다. (`src/pages/orders/OrderSheetPage.test.tsx`, 상품 상세는 `src/pages/products/ProductDetailPage.test.tsx`). `src/test/`의 도우미로 그린다. 새로고침은 같은 mock 상태로 새 QueryClient를 만들어 다시 그린다. 시간은 가짜 시계로 흘린다.
2. `PaymentStarter`의 결제 시작·결제창 처리를 `src/components/payment/`의 `usePaymentStarter`로 나눠 결제 부품이 그것을 쓰게 하고, 결제 시작에 싣는 주문 번호가 앞과 다르면 결제 멱등 키를 새로 만들게 한다. 결제 화면과 결제 결과 화면의 기존 테스트는 그대로 통과해야 한다.
3. `src/pages/orders/OrderSheetPage.tsx`를 `/order-sheet`(로그인 필요)에 두고 `screens.md` '주문서'·'결제하기를 누르면'·'화면별 상태'대로 만든다. 방문 기록 항목마다 다시 그리고(`location.key`), 그때 주문 멱등 키를 새로 만든다. 진행 중인 주문이 있을 때의 안내는 `2-screens` step2가 만든다. 이 step에서는 진행 중인 주문 조회와 `ORDER_IN_PROGRESS`를 받으면 보일 자리만 둔다.
4. `src/hooks/useOrders.ts`에 `useMockOrderOptions`를 만들고(`data-layer.md` 'hook'·'mock 설정 저장'), `src/components/order/`에 mock 설정 component를 두어 그것으로 받는다. 같은 커밋에서 `docs/conventions/code-structure.md` '데모 단계'의 예외에 이 component와 `useMockOrderOptions`를 더한다.
5. 상품 상세의 주문하기가 주문 생성 없이 `{ items, orderSource: 'DIRECT' }`를 state에 담아 주문서를 열게 하고, 수량은 1에서 재고와 99 가운데 작은 값까지 고르게 한다.
6. 계약에 없는 값이나 모양이 어긋난 응답은 오류를 던져 `ErrorPage`가 보이게 하고 console에 남긴다(`src/logError.ts`).
7. 설계에 없는 예외를 만나면 `common-handling.md` '코드를 쓰다 만난 예외' 표 순서대로 처리한다. `blocked`로 멈출지는 그 표가 정하고, 공통 처리를 따른 것만 `common-handling-checks.md`에 적는다.

## 주의사항

- 하지 마라: 화면 component(테스트 파일 제외)에서 `src/mocks/`를 가져오기. 이유: 서버를 연결할 때 hook 안만 바꾸기로 했다(`code-structure.md` '데모 단계').
- 하지 마라: 화면에서 결제 금액을 상품 가격으로 계산해 결제 시작이나 결제창에 쓰기. 이유: 결제 금액은 결제 시작 응답을 쓴다(`spec-constitution.md`).
- 하지 마라: 주문 생성 결과를 모를 때 결제창을 열거나 성공·실패로 단정하기. 이유: 공통 처리 '보낸 요청의 결과를 모름'.
- 하지 마라: 주문서의 상품·수량을 `localStorage`나 주소에 두기. 이유: ADR-L1.
- 하지 마라: 테스트 이름·주석에 spec·ADR 내부 ID(`P-FR-…`, `P-SCN-…`, `F07-…`, `ADR-L…`)를 쓰기. 이유: spec은 작업 뒤 `_archive`로 옮겨져 코드에서 뜻을 잃는다.
- 하지 마라: `docs/spec-harness/implementations/F07-v7-order-mock/upstream/`을 고치기. 이유: 가져온 기능 spec은 읽기만 한다.

## Acceptance Criteria

```bash
npm test -- src/pages/orders/OrderSheetPage.test.tsx src/pages/products/ProductDetailPage.test.tsx src/pages/payments
npm test
npm run build
npm run lint
# expect: 1
grep -rq --exclude='*.test.ts' --exclude='*.test.tsx' "mocks/" src/pages src/components
grep -q "useMockOrderOptions" docs/conventions/code-structure.md
```
