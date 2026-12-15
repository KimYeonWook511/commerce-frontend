# Plan: F07-v7-order-mock

- 상태: 확정. F07-v7의 계약 형태로 설계했다

## Summary

- 주문서 화면을 새로 만들고, 상품 상세 → 주문서 → 주문 생성 → 결제창 → 결제 결과 → 만료 뒤 다시 주문하기를 mock으로 잇는다.
- 주문 생성·진행 중인 주문·기존 주문 포기의 판정은 서버 역할을 하는 mock에 두고, 요청 규칙(주문 멱등 키, 재시도)은 hook과 주문서에 둔다. 서버를 연결할 때는 hook 안의 mock 호출을 바꾸고 mock 설정 component를 지운다.

## 기술 맥락

- **스택**: 이 저장소의 규칙 문서를 따른다.
- **새 의존성**: 없음. 주문 멱등 키는 이미 쓰는 `uuid`로 만든다.
- **성능·제약**: 화면은 만료 시간을 재지 않는다. mock 결제 기한은 1분·60분 가운데 고른다.
- **규모·범위**: 주문 경로는 이번에 `DIRECT`만 생긴다. 장바구니는 장바구니(F06) 구현 spec이 맡는다.
- **미해결 기술 선택**: 없음

## 원칙 점검

- **위험영역 점검**: 결제(주문 금액과 본 금액)와 서버 상태값 해석(주문 상태, 오류 코드)에 닿는다. `spec.md`에 미확정 마커가 없다.
- **참조 규약 위반 여부**: 위반 없음. 주문서의 mock 설정은 이번 PR에서 `code-structure.md` '데모 단계'의 예외에 더한다('복잡도·예외 기록').
  - `code-structure.md`: 화면은 hook으로만 데이터를 받고 `src/mocks/`를 가져오지 않는다. mock 설정의 목록과 고르기도 `useMockOrderOptions`로 받는다. 새 hook과 mock은 `window`·`document`·브라우저 저장소를 쓰지 않는다. mock 데이터와 mock 설정을 store에 두지 않는다. 방문 기록의 state는 웹 전용 레이어에서만 다룬다.
  - `spec-constitution.md`: 결제 금액은 결제 시작 응답을 그대로 쓰고, 주문 생성의 결과를 모르면 결제창을 열지 않고 단정하지 않는다. 결제하기를 연달아 눌러도 주문 생성과 결제 시작이 한 번씩만 나가고, 같은 주문서에서 다시 누르면 같은 주문 멱등 키로 보낸다. 계약에 없는 값은 짐작해 해석하지 않고 `common-handling.md`의 '그 밖'으로 처리한다.
  - `common-handling.md`: 공통 처리는 `spec.md`의 표를 따르고, 적지 않은 예외는 `common-handling-checks.md`에 적는다.
- **트랜잭션 경계 점검**: 해당 없음. 서버를 부르지 않는다.
- **시나리오 충족 점검**: `verification.md`의 시나리오를 mock 테스트, 화면 테스트, 브라우저 확인 가운데 적은 방법으로 확인할 수 있다. 1분 기한은 테스트에서 가짜 시계로 넘긴다. 서버·장바구니·로그인 필요 응답으로 확인하는 것은 `verification.md`에 적은 다른 플랫폼과 구현 spec이 맡는다.
- **설계가 드러낸 시나리오**: 결제 결과 화면이 주소의 결제 키를 지울 때 방문 기록의 state를 남겨야 다시 주문하기가 남는다. P-SCN-005의 "결제 결과 화면을 새로고침한 뒤에도 같다"가 이것을 확인한다.

## 구조 결정

| 위치 | 생기거나 바뀌는 것 |
| --- | --- |
| `src/api/orders.ts` | 주문 생성·기존 주문 포기의 타입, `OrderError`, 요청별 계약 오류 목록, 응답 검사와 오류 분류. 쓰이지 않는 `createOrder`를 지운다 |
| `src/mocks/orders.ts` | 서버 역할: 주문의 회원, 판정 순서, 주문 멱등 키, 주문 상태와 만료, 재고 줄이기·돌려주기, 포기, 회원별 주문 내역, mock 설정 |
| `src/mocks/products.ts` | 재고·판매 상태·가격·삭제됨 표시를 바꿀 수 있게 하고, 상품 조회가 복사본을 돌려준다 |
| `src/mocks/payments.ts` | 만료가 시간으로 정해지는 주문 mock에 맞추고, 요청한 회원의 주문·결제만 다룬다. 경우별 끝 상태는 그대로다 |
| `src/hooks/useOrders.ts` | `useCreateOrder`를 계약대로 바꾸고 `useAbandonOrder`, `useMockOrderOptions`를 더한다. `useInProgressOrder`에 재시도 선택을 더한다. 주문·결제 hook은 모두 로그인한 이메일을 mock에 넘긴다 |
| `src/hooks/usePayments.ts` | 결제 hook이 로그인한 이메일을 mock에 넘긴다 |
| `src/hooks/useProducts.ts` | `useProductsByIds`를 더하고 상품 목록이 복사본을 돌려준다 |
| `src/components/payment/` | `PaymentStarter`의 결제 시작·결제창 처리를 `usePaymentStarter`로 나눠 주문서도 쓴다. 결제 결과 화면으로 갈 때 다시 주문할 상품을 state에 싣는다. 결제할 수 없는 주문 안내에 다시 주문하기를 둔다 |
| `src/components/order/` | 진행 중인 주문 안내, mock 설정, 다시 주문하기 링크 |
| `src/pages/orders/OrderSheetPage.tsx` | 주문서 |
| `src/pages/orders/OrdersPage.tsx` | 주문 내역. mock 주문 모양이 바뀌어 필요할 때만 맞추고, 지금처럼 보이는지 화면 테스트를 더한다 |
| `src/pages/products/ProductDetailPage.tsx` | 주문하기가 주문서를 연다. 수량은 99를 넘지 않는다 |
| `src/pages/payments/PaymentResultPage.tsx` | state의 다시 주문할 상품을 읽고, 주소의 결제 키를 지울 때 state를 남긴다 |
| `src/router/index.tsx` | `/order-sheet`. 로그인 필요 |
| `docs/conventions/code-structure.md` | '데모 단계'의 예외에 주문서의 mock 설정 component와 `useMockOrderOptions`를 더한다 |

결제 화면, 다시 결제하는 부분, 주문서는 결제 부품의 같은 처리(`usePaymentStarter`)를 쓴다. 따로 만들면 결제 멱등 키와 결제 시작 거부의 처리가 갈라진다.

## 설계 문서 구성

- [x] `screens.md`: 화면 흐름, 주문서의 상태, 오류별 반응, 다시 주문하기
- [x] `data-layer.md`: 타입, hook, 요청 규칙, 기기 저장, mock
- [x] `adr.md`

## Phase 구성

계약에 닿는 판정을 먼저 검증하고 그 위에 화면을 올린다.

- **`1-data`**: 계약 타입, 주문·결제·상품 mock, hook(`useMockOrderOptions` 제외). 이 phase 끝에 "계약의 판정 순서와 오류, 주문 멱등 키, 회원별 주문과 결제, 주문 상태와 만료, 재고가 한 번만 돌아오는 것, 재시도가 mock·hook 테스트로 검증된다".
- **`2-screens`**: 결제 부품 나누기, 주문서, 진행 중인 주문 안내, mock 설정과 `useMockOrderOptions`(같은 step에서 `code-structure.md`의 예외를 더한다), 다시 주문하기, 상품 상세, 라우팅. 이 phase 끝에 "상품 상세부터 결제·만료·다시 주문하기까지와 뒤로 가기·새로고침이 화면 테스트와 브라우저로 검증된다".

## 계약이 바뀌면 고칠 곳

| 바뀌는 것 | 고칠 곳 |
| --- | --- |
| 주문 API의 주소나 필드 | `src/api/orders.ts`, `src/mocks/orders.ts`, `data-layer.md` |
| 주문 상태·주문 경로나 오류 코드 | 위와 `screens.md`의 '계약 오류 → 화면 반응', 주문서의 응답 처리 |
| 주문 멱등 키를 새로 만드는 조건 | 주문서의 키 고르기, `screens.md` '결제하기를 누르면' |

## 복잡도·예외 기록

- `code-structure.md` '데모 단계'는 API를 연결할 때 화면 코드를 고치지 않게 한다. 주문서의 mock 설정 component와 `useMockOrderOptions`는 예외다(`adr.md` ADR-L2). 이 둘을 만드는 step이 같은 커밋에서 그 절의 예외에 더한다.
- P-FR-012(적지 않은 예외는 공통 처리를 따르고 `common-handling-checks.md`에 적는다)는 작업 규칙이라 시나리오가 없다. 각 step이 지시로 지키고, 사용자에게 보이는 때는 `common-handling.md` '기록하고 확인받기'를 따른다.
