# 데이터 층: F08-v5-order-history-api

## API 클라이언트

- 생성 기준: `upstream/openapi.yaml` (F08-v5)

`src/api/orders.ts`의 두 함수가 `src/api/memberRequest.ts`를 거쳐 보낸다. 둘 다 10초 제한을 걸고 `resend: true`를 준다. 조회는 서버의 아무것도 바꾸지 않는다.

| 함수 | 보내는 것 | 성공 상태 |
| --- | --- | --- |
| `getOrderHistory(memberId, cursor)` | `GET /orders`. `cursor`가 `null`이면 싣지 않고, 아니면 `cursor` 쿼리로 싣는다. `size`는 싣지 않는다 | 200 |
| `getOrderDetail(memberId, orderId)` | `GET /orders/{orderId}`. `orderId`가 양의 안전한 정수가 아니면 보내지 않고 `OrderError('INVALID_REQUEST')`를 던진다 | 200 |

### 응답 검사

상태가 200이고 `code`가 `SUCCESS`이며 `data`가 아래를 만족할 때만 받아들인다. 이미 있는 `parseOrderHistoryPage`·`parseOrderHistoryDetail`이 검사하고 아래 항목만 옮겨 담는다. 어기면 `MalformedResponseError`를 던진다.

| 응답 | 조건 |
| --- | --- |
| 목록 | `orders`가 배열이고, `nextCursor`가 `null`이거나 양의 정수 |
| 목록의 주문, 주문 상세 | 주문 번호·주문 금액·품목 수가 양의 정수, `orderedAt`이 읽을 수 있는 시각, 상품 이름이 문자열, 구분이 `PENDING`·`PAID`·`CANCELED`·`REJECTED` 가운데 하나 |
| 취소 환불, 불성립 환불 | `null`이거나, 금액이 양의 정수이고 상태가 `PENDING`·`SUCCEEDED` 가운데 하나 |
| 주문 상세 | 주문 번호가 요청한 번호이고 품목이 하나 이상. 품목의 번호·단가·주문 수량은 양의 정수, 취소된 수량은 0 이상의 정수, 상품 이름은 문자열 |

값끼리 맞는지(취소 환불 금액과 취소된 수량 등)는 보지 않고 받은 대로 보인다.

### 오류

| 받은 것 | 던지는 것 | `orderFailureOf`의 분류 |
| --- | --- | --- |
| 로그인이 이어지지 않음, 다시 보낸 뒤에도 `UNAUTHORIZED` | `LoginError` | `retryable`. 저절로 다시 부르지 않는다 |
| `code`가 있는 오류 응답 | `OrderError(code)` | 계약의 거부는 `rejected`, `INTERNAL_ERROR`는 `retryable`, 계약에 없는 `code`는 `other` |
| 응답 없음, 10초 지남, `code`가 없는 오류 응답 | `NoResponseError` | `retryable` |
| 검사를 통과하지 못한 성공 응답 | `MalformedResponseError` | `other` |

## 요청 규칙 지키기

| 계약 규칙 | 웹에서 |
| --- | --- |
| 나눠 조회하기 | 처음 조회에는 `cursor`를 싣지 않고, 더 보기에는 앞 응답의 `nextCursor`를 그대로 싣는다. `null`이면 더 보기를 보이지 않는다 |
| 개수 | 싣지 않아 20개씩 받는다 |
| 반영 지연 없음 | 승인 요청이나 취소의 응답을 받으면 그 회원의 목록과 주문 상세 가운데 돌고 있던 조회를 버리고 새로 조회한다. 버리지 않으면 응답 전에 나간 첫 조회의 옛 값이 늦게 와 화면에 남는다. 장바구니 query가 이미 이렇게 한다. 주문서의 진행 중인 주문 조회(`GET /orders/in-progress`)는 버리지 않고 지금처럼 무효로만 만든다 |

## hook (`src/hooks/useOrders.ts`)

- 요청에는 회원 번호를, query key에는 지금처럼 이메일을 쓴다. 둘 다 같은 시점의 `authStore`에서 읽는다.
- `useOrderHistory`·`useOrderDetail`·`useCancelResultDetail`은 조회 실패가 `retryable`이고 `LoginError`가 아닐 때 3초 간격으로 3번 다시 부르고, 오프라인이어도 미루지 않는다. 지금의 `requeryOptions`가 이미 이렇게 한다. 기다리는 동안 탭이 가려지면 멈췄다가 탭으로 돌아오면 이어서 부른다.
- 화면이 쓰는 반환값(`rejectedCode`, `isOther`)은 그대로다.

## 캐시 · 오프라인

`src/queryClient.ts`의 기본값을 그대로 쓴다. 화면이 닫히면 받은 목록을 남기지 않아, 돌아온 목록은 처음 20개부터 다시 조회한다.

## 기기 저장

없음
