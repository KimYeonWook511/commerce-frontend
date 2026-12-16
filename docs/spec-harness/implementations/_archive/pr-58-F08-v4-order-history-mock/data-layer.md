# 데이터 층: F08-v4-order-history-mock

## API 클라이언트

- 생성 기준: `upstream/openapi.yaml` (F08-v4). 타입은 손으로 쓴다.
- `src/api/orders.ts`에 둔다.
  - `OrderHistoryStatus`: `PENDING`·`PAID`·`CANCELED`·`REJECTED`
  - `RefundStatus`: `PENDING`·`SUCCEEDED`
  - `RefundSummary`: `amount`, `status`
  - `OrderHistoryEntry`: `orderId`, `orderedAt`, `totalPrice`, `productName`, `itemCount`, `historyStatus`, `cancelRefund`, `rejectedRefund`. 두 환불은 없으면 `null`
  - `OrderHistoryPage`: `orders`, `nextCursor`(더 없으면 `null`)
  - `OrderHistoryDetail`: `OrderHistoryEntry`와 `items`(`orderItemId`, `productId`, `productName`, `unitPrice`, `quantity`, `cancelledQuantity`)
  - `OrderCancelResult`: `orderId`, `status`(`PAID`·`CANCELED`), `refundStatus`, `refundedAmount`, `remainingAmount`
  - 요청마다 계약 오류 목록에 `history`·`detail`·`cancel`을 더한다.
    - `history`: `UNAUTHORIZED`, `INVALID_REQUEST`, `INTERNAL_ERROR`
    - `detail`: 위와 `ORDER_NOT_FOUND`
    - `cancel`: `UNAUTHORIZED`, `INVALID_REQUEST`, `ORDER_NOT_FOUND`, `CANCEL_IDEMPOTENCY_KEY_CONFLICT`, `ORDER_NOT_CANCELLABLE`, `CANCEL_ITEMS_INVALID`, `CANCEL_QUANTITY_EXCEEDED`, `INTERNAL_ERROR`
- 지금의 `OrderStatus`·`OrderPaymentStatus`·`OrderSummary`·`OrderList`·`CancelOrderResult`와 쓰이지 않는 `cancelOrder`를 지운다.
- 성공 응답은 쓰기 전에 모양을 검사한다. 어긋나면 그 요청은 그 밖이다. 값끼리 맞는지(취소 환불 금액과 취소된 수량 등)는 검사하지 않고 받은 대로 보인다.
  - 주문 한 건: 주문 번호·주문 금액이 양의 정수, 주문한 때가 시각으로 읽히는 문자열, 상품 이름이 문자열, 품목 수가 양의 정수, 구분이 네 값 가운데 하나, 두 환불이 `null`이거나 금액이 양의 정수이고 상태가 두 값 가운데 하나
  - 목록: `orders`가 배열이고 모든 주문이 위를 만족하며, `nextCursor`가 `null`이거나 양의 정수
  - 주문 상세: 주문 한 건을 만족하고 주문 번호가 요청한 것과 같으며, `items`가 1개 이상이고 품목마다 주문 품목 번호·상품 번호·단가·주문 수량이 양의 정수, 취소된 수량이 0 이상의 정수, 상품 이름이 문자열
  - 취소: 주문 번호가 요청한 것과 같고, 상태와 환불 상태가 계약 값 가운데 하나이며, 환불 금액이 양의 정수, 더 취소할 수 있는 금액이 0 이상의 정수
- 오류는 지금의 `classifyOrderError`로 나눈다. 응답을 못 받은 것과 `INTERNAL_ERROR`는 다시 보낼 수 있음, 그 요청의 계약 오류 목록에 있는 `code`는 거절, 없는 `code`는 그 밖이다. 취소는 그 밖(없는 `code`, 모양이 어긋난 응답)도 결과를 모르는 것으로 다뤄 다시 보낼 수 있음과 같이 처리하고, `src/logError.ts`의 `logError`로 stack만 console에 남긴다.
- 서버를 부르는 함수는 주문 서버 연결 구현 spec에서 만든다.

## hook

`src/hooks/useOrders.ts`에 둔다. query key 앞에 회원 이메일을 넣는다(`ordersQueryKey`).

| hook | 인자 | 돌려주는 것 |
| --- | --- | --- |
| `useOrderHistory` (지금 `useOrders`를 바꾼다) | 없음 | 나눠 받은 목록(`useInfiniteQuery`), 거절 코드, 그 밖인지 |
| `useOrderDetail` | 주문 번호. 주소의 번호 칸이 1~9로 시작하는 숫자 문자만이면 그 수, 아니면 `NaN`이라 mock이 `INVALID_REQUEST`로 거절한다 | 주문 상세, 거절 코드, 그 밖인지 |
| `useCancelOrder` | 없음. `cancel(orderId)`로 보낸다 | 취소 결과, 거절 코드, 결과를 모르는지, 보내는 중인지 |

- 목록과 주문 상세는 응답을 못 받았거나 `INTERNAL_ERROR`면 3초 간격으로 3번 다시 부른다. 거절과 그 밖은 다시 부르지 않는다. `staleTime`·`gcTime`은 앱 기본값(0)이라 화면을 열 때마다 새로 묻는다.
- 목록은 처음 조회에 이어 볼 위치를 싣지 않고, 다음 조회에 앞 응답의 `nextCursor`를 싣는다. 개수는 싣지 않아 20개다.
- `useCancelOrder`는 목록 페이지와 주문 상세 페이지가 한 번씩 부르고, 취소 component에는 `cancel`과 보내는 중인지만 내려준다. 한 번에 한 취소만 보내고, 보내는 중이면 그 페이지의 취소를 모두 막는다. 보내는 중인지는 렌더된 값이 아니라 hook의 ref로 따져, 응답 전에 `cancel`을 다시 부르면 요청 없이 끝내고, 보내지 않았음을 뜻하는 값을 돌려준다.
- 주문 상세의 query key는 `[...ordersQueryKey(email), 'detail', orderId]`, 목록은 `[...ordersQueryKey(email), 'history']`다. 결제·취소 hook이 `ordersQueryKey(email)`를 무효화하면 둘 다 다시 조회된다.

## 요청 규칙 지키기

| 계약 규칙 | 앱에서 |
| --- | --- |
| F08 '나눠 조회하기' | 이어 볼 위치는 앞 응답의 값만 싣는다. 더 보기는 `nextCursor`가 `null`이 아닐 때만 보인다 |
| F08 '개수' | 싣지 않는다 |
| F08 '반영 지연' | 결제·취소 응답 뒤 `ordersQueryKey(email)`를 무효화한다. 화면을 열 때마다 새로 조회한다 |
| F02 '취소 멱등' | `useCancelOrder`가 취소를 보낼 때 그 취소 멱등 키를 주문 번호마다 hook 안에 기억한다. `cancel(orderId)`는 기억한 취소 멱등 키가 있으면 그것을, 없으면 `uuid`로 새로 만들어 쓴다. 성공 응답이나 `UNAUTHORIZED`·`INTERNAL_ERROR`를 뺀 계약 거절을 받으면 그 주문의 취소 멱등 키를 지우고, 응답을 못 받았거나 `INTERNAL_ERROR`이거나 계약에 없는 응답이면 남긴다. 다시 조회 실패처럼 화면 상태가 바뀌어도 지우지 않는다. 기억은 hook을 부른 페이지가 떠 있는 동안만이다 |
| F02 '품목을 고르지 않은 취소' | 본문을 싣지 않는다 |
| 결과를 모르는 취소 | 같은 취소 멱등 키로 3초 간격으로 최대 3번 다시 보낸다. 오프라인이어도 미루지 않고, 화면이 사라지면 남은 재시도를 보내지 않는다(지금 `useCreateOrder`와 같다). 끝나면 받아들여졌든 아니든 `ordersQueryKey(email)`를 무효화한다 |

## 캐시 · 오프라인

- 조회 결과를 cache로 다시 쓰지 않는다(루트 ADR "조회 결과를 cache로 다시 쓰지 않는다"). 뒤로 가기로 목록에 돌아오면 처음 20개부터 다시 받는다.
- 오프라인 처리는 따로 두지 않는다. 응답을 못 받은 것으로 다룬다.
- mock 환불이 10초 뒤 완료돼도 화면은 다시 조회할 때만 바뀐다. 주기 재조회는 두지 않는다.

## 기기 저장

| 무엇을 | 어디에 | 보호 (암호화 등) | 지우는 때 |
| --- | --- | --- | --- |
| 보낸 취소의 취소 멱등 키 | `useCancelOrder`의 ref(메모리) | 없음. 비밀 값이 아니다 | 성공 응답이나 지우는 거절을 받을 때, hook을 부른 페이지가 사라질 때 |

## mock

`src/mocks/orders.ts`가 서버 역할을 한다. 응답은 위 타입 모양이고, 로그인 확인은 하지 않는다(hook이 로그인하지 않은 호출을 `UNAUTHORIZED`로 거절한다).

### mock 주문

- 품목에 주문 품목 번호(mock 전체에서 늘어나는 수)와 취소된 수량을 더한다.
- 결제 시도에 환불 목록을 더한다. 환불은 금액, 연 시각, 사람이 처리해야 하는지, 취소로 열렸으면 묶인 취소 멱등 키를 갖는다. 사람이 처리해야 하는 환불은 늘 환불 진행 중, 아니면 연 뒤 10초가 지나면 환불 완료다. 상태는 요청을 받을 때 지금 시각으로 계산한다.
- 결제 완료 주문 취소를 나타내던 표시(`canceledAfterPayment`)를 없앤다. 주문 상태는 기존 주문 포기면 `CANCELED`, 완료 시도가 있으면 모든 품목이 다 취소됐을 때 `CANCELED` 아니면 `PAID`, 그 밖은 지금처럼 만료로 정한다.
- 결제 전에 취소된 주문의 재고 돌려주기는 지금처럼 한 번만이다. 완료 시도가 있는 주문은 이 길로 돌려주지 않는다.
- 처음부터 있는 주문을 만든 뒤 시도를 받아들이지 않음으로 두는 것은 돌려줄 금액의 환불을 함께 여는 mock 함수 하나로만 한다. 이 함수는 확인 중·실패·중단인 시도만 받고, 완료나 받아들이지 않음인 시도면 아무것도 바꾸지 않고 오류를 던진다. 결제 mock과 테스트가 모두 그 함수를 써서, 환불 없는 받아들이지 않음 시도는 생기지 않는다. 테스트는 시도와 환불을 이 함수와 결제 mock의 다른 함수, 가짜 시계로 만든다.

### 주문 내역 구분과 환불 요약

- 구분은 계약 '상태값'의 표를 위에서부터 따진다. 확인 중 시도가 있으면 `PENDING`, 주문이 `PAID`면 `PAID`, 완료 시도가 있고 주문이 `CANCELED`면 `CANCELED`, 받아들이지 않음 시도가 있으면 `REJECTED`, 그 밖은 보이지 않는다.
- 취소 환불은 완료 시도의 환불 합, 불성립 환불은 받아들이지 않음 시도들의 환불 합이다. 상태는 하나라도 진행 중이면 `PENDING`이다. 환불이 없으면 `null`이다.
- 상품 이름은 조회할 때 상품 mock의 이름이다(삭제된 상품 포함). 상품 mock에 없으면 주문할 때의 이름이다. 상품 mock이 이름도 바꿀 수 있게 한다.
- 주문한 때는 시간대가 붙은 ISO 8601 문자열(`2026-11-18T10:05:00+09:00`)이다.

### 조회

- 주문 번호는 만든 순서로 늘어나므로 주문 번호가 큰 것이 늦게 만든 주문이다.
- 목록: 이어 볼 위치가 있는데 양의 정수가 아니거나, 개수가 있는데 1~50의 정수가 아니면 `INVALID_REQUEST`. 요청한 회원의 보이는 주문을 주문 번호가 큰 것부터 고르고, 이어 볼 위치가 있으면 그보다 작은 것만 본다. 개수만큼 돌려주고, 그 뒤에 보이는 주문이 더 있을 때만 마지막 주문 번호를 `nextCursor`로 준다.
- 주문 상세: 주문 번호가 양의 정수가 아니면 `INVALID_REQUEST`, 요청한 회원의 보이는 주문이 아니면 `ORDER_NOT_FOUND`.
- 한 응답의 값은 한 번 정한 지금 시각으로 만든다.

### 취소

F02-v7 계약 '판정 순서'로 따진다.

1. 취소 멱등 키가 1~64자가 아니거나 주문 번호가 양의 정수가 아니면 `INVALID_REQUEST`
2. 요청한 회원의 주문이 아니면 `ORDER_NOT_FOUND`
3. 그 회원의 어느 환불에 묶인 취소 멱등 키면, 같은 주문이면 그 취소의 결과(환불 금액은 받아들일 때의 값, 나머지는 지금 값)를, 다른 주문이면 `CANCEL_IDEMPOTENCY_KEY_CONFLICT`
4. 주문이 `PAID`가 아니면 `ORDER_NOT_CANCELLABLE`
5. 남은 수량 전부를 취소한다. 품목마다 취소된 수량을 주문 수량으로 두고, 단가 × 취소한 수량의 합으로 환불을 열어 취소 멱등 키를 묶고, 상품 mock의 재고를 취소한 수량만큼 돌려준다(삭제된 상품 포함). 처음부터 있는 주문은 재고를 줄이지 않았으므로 돌려주지 않는다

응답의 환불 금액은 그 취소로 연 환불의 금액, 환불 상태는 그 취소 멱등 키에 묶인 환불의 지금 상태, 더 취소할 수 있는 금액은 완료 시도의 승인 금액에서 그 시도의 환불 금액 합을 뺀 값이다(F02 '금액').

판정부터 반영까지 한 호출 안에서 기다림 없이 끝난다.

mock은 품목을 고른 취소를 받지 않는다. 화면이 보내지 않기 때문이다. 그래서 `CANCEL_ITEMS_INVALID`·`CANCEL_QUANTITY_EXCEEDED`는 mock이 내지 않고, 화면의 반응은 테스트에서 mock을 바꿔 확인한다.

### 처음부터 있는 주문

회원이 주문 mock을 처음 부를 때 만든다. 모두 만료 시점이 지났고 확인 중 시도가 없다. 재고를 줄이지 않은 주문으로 표시해, 만료 처리와 취소 어느 쪽도 재고를 돌려주지 않는다. 주문한 때는 순서대로 늦어지고 모두 지금보다 이르다(순서 1이 7일 전, 순서마다 하루씩 늦게). 결제 시도와 환불은 표대로 직접 만들고, 환불을 연 시각은 그 주문의 주문한 때로 두어 사람이 처리해야 하는 환불이 아니면 처음부터 환불 완료다.

| 순서 | 주문 | 결제 시도와 환불 | 보이는 구분 |
| --- | --- | --- | --- |
| 1 | 상품 1 × 1 | 완료 | 결제 완료 |
| 2 | 상품 2 × 1, 상품 3 × 1 | 완료 | 결제 완료 |
| 3 | 상품 4 × 2, 상품 6 × 1 | 받아들이지 않음(환불 완료) → 완료, 상품 4 한 개 취소(환불 완료) | 결제 완료, 불성립 환불 완료 |
| 4 | 상품 5 × 2 | 완료, 한 개 취소(환불 완료) 뒤 남은 한 개 취소(사람이 처리해야 하는 환불) | 전부 취소, 취소 환불 진행 중 |
| 5 | 상품 7 × 1 | 받아들이지 않음(환불 완료), 주문은 만료로 취소 | 결제 불성립, 불성립 환불 완료 |
