# 데이터 층: F07-v7-order-api

## API 클라이언트

- 생성 기준: `upstream/openapi.yaml` (F07-v7)

`src/api/orders.ts`의 세 함수가 `src/api/memberRequest.ts`를 거쳐 `requestAsMember`로 보낸다. 셋 다 10초 제한을 걸고 `resend: true`를 준다.

| 함수 | 보내는 것 | 성공 상태 |
| --- | --- | --- |
| `createOrder(memberId, body, idempotencyKey)` | `POST /orders`, `Idempotency-Key` 헤더 | 201 |
| `getInProgressOrder(memberId)` | `GET /orders/in-progress` | 200 |
| `abandonOrder(memberId, orderId)` | `POST /orders/{orderId}/abandon` | 200 |

`resend: true`여도 되는 이유는, 서버가 `UNAUTHORIZED`로 답한 요청은 주문과 재고를 바꾸지 않기 때문이다.

### 응답 검사

상태가 위 표와 같고 `code`가 `SUCCESS`이며 `data`가 아래를 만족할 때만 받아들인다. 받은 객체를 그대로 넘기지 않고 아래 항목만 옮겨 담는다. 이미 있는 `parseCreatedOrder`·`parseInProgressOrder`·`parseAbandonedOrder`가 `data`를 검사한다.

| 응답 | 조건 |
| --- | --- |
| 주문 생성 | `orderId`와 `totalPrice`가 양의 정수, `status`가 `INIT`·`PAID`·`CANCELED` 가운데 하나 |
| 진행 중인 주문 | `data.order`가 `null`이거나, 번호·금액·수량이 양의 정수이고 `orderSource`가 `CART`·`DIRECT` 가운데 하나이며 품목이 하나 이상인 주문. `pendingPaymentNumber`는 없어도 되고, 있으면 빈 문자열이 아니어야 한다 |
| 포기 | `orderId`가 요청한 번호이고 `status`가 `CANCELED` |

### 오류

axios의 오류에는 요청 헤더의 토큰이 들어 있어, `src/api/memberRequest.ts`는 그 오류를 그대로 던지지 않는다.

| 받은 것 | 던지는 것 | `orderFailureOf`의 분류 |
| --- | --- | --- |
| `requestAsMember`의 `LoginError` | 그대로 | `retryable`. 저절로 다시 보내지 않는다 |
| `requestAsMember`가 끝내 던진 `UNAUTHORIZED`. 다시 보낸 뒤에 받은 것과 `resend: false`인 요청이 처음 받은 것이 모두 해당한다 | `LoginError('unavailable')` | 위와 같다 |
| `code`가 있는 오류 응답 | `OrderError(code)` | 지금의 `classifyOrderError`를 따른다 |
| 요청한 화면이 사라져 보내지 않음 | `RequestAbandonedError` | `retryable`. 화면이 없어 다시 보내지 않는다 |
| 응답 없음, 10초 지남, `code`가 없거나 빈 문자열인 오류 응답 | `NoResponseError` | `retryable` |
| 검사를 통과하지 못한 성공 응답 | `MalformedResponseError` | `other` |

`LoginError`에 저절로 다시 보내지 않는 것은, 재발급 요청을 이미 3초 간격으로 3번 다시 보냈거나 재발급 뒤 요청을 다시 보낸 뒤의 결과이기 때문이다.

## 요청 규칙 지키기

| 계약 규칙 | 웹에서 |
| --- | --- |
| 주문 생성 멱등 | 주문서 화면이 열릴 때 주문 멱등 키를 만들고, 저절로 다시 보내는 것과 재발급 뒤 다시 보내는 것까지 같은 주문 멱등 키와 본문을 싣는다. 되살아난 주문서도 새로 연 것으로 보고 새 주문 멱등 키를 만든다. 그 밖에 새 주문 멱등 키를 쓰는 때는 지금 주문서의 규칙을 그대로 둔다 |
| 본 금액 | 주문서에 보이는 합계를 싣는다 |
| 주문 경로 | 주문서의 방문 기록에 있는 값을 싣는다 |
| 기존 주문 포기가 다시 올 때 | 멱등 키를 싣지 않고 같은 주문 번호로 다시 보낸다 |

## hook (`src/hooks/useOrders.ts`)

- 요청에는 회원 번호를, query key에는 지금처럼 이메일을 쓴다. 둘 다 같은 시점의 `authStore`에서 읽는다.
- 주문 생성과 포기는 `retryable`이고 `LoginError`가 아닐 때 3초 간격으로 3번까지 다시 보낸다. 화면이 사라지면 남은 재시도를 보내지 않는다. 재발급을 기다리는 동안 화면이 사라져도 보내지 않도록 `requestAsMember`가 보내기 직전마다 화면이 남았는지 확인한다. 이미 나간 요청은 취소하지 않는다.
- `useInProgressOrder`의 다시 부르기는 `none`(주문서를 열 때)과 `requery`(그 밖의 모든 곳, 기본값) 둘이다. 앱의 기본 재시도를 쓰던 `default`를 없앤다. 앱의 기본 재시도는 axios 오류를 보고 거부를 가려내므로, 오류를 바꿔 던지면 거부된 조회도 다시 부르게 된다.
- `requery`는 `retryable`이고 `LoginError`가 아닐 때 3초 간격으로 3번 다시 부르고, 오프라인이어도 미루지 않는다. 미루면 결제 화면이 네트워크에 연결될 때까지 로딩에 머문다.

## 캐시 · 오프라인

`src/queryClient.ts`의 기본값을 그대로 쓴다.

## 기기 저장

없음
