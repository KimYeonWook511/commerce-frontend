# 데이터 층: F06-v6-cart-api

## API 클라이언트

- 생성 기준: `upstream/openapi.yaml` (F06-v6)

`src/api/cart.ts`의 함수가 `src/api/memberRequest.ts`를 거쳐 보낸다. 10초 제한을 걸고 `resend: true`를 준다.

| 함수 | 보내는 것 | 성공 상태 |
| --- | --- | --- |
| `getCart(memberId)` | `GET /cart` | 200 |
| `addCartItem(memberId, { productId, quantity })` | `POST /cart/items`, 본문 `{ productId, quantity }` | 201 |
| `changeCartItemQuantity(memberId, productId, quantity)` | `PATCH /cart/items/{productId}`, 본문 `{ quantity }` | 200 |
| `removeCartItems(memberId, productIds)` | `DELETE /cart/items?productIds=1,2,3` | 200 |

`resend: true`는 `UNAUTHORIZED`를 받았을 때만 한 번 다시 보낸다. 서버가 `UNAUTHORIZED`로 답한 요청은 장바구니를 바꾸지 않으므로, 다시 보낸 담기로 수량이 두 번 더해지지 않는다.

### 응답 검사

상태가 위 표와 같고 `code`가 `SUCCESS`이며 `data`가 아래를 만족할 때만 받아들인다. 이미 있는 `parseCart`·`parseCartItemChange`·`parseCartItemCount`가 검사한다. 어기면 `MalformedResponseError`를 던진다.

| 응답 | 조건 |
| --- | --- |
| 조회 | `items`가 배열이고 `itemCount`가 0 이상의 정수다. 같은 상품 번호가 두 번 없다 |
| 조회의 상품 | 상품 번호가 양의 정수, 이름이 문자열, 장바구니 수량이 1~99의 정수, 살 수 있는지가 계약의 네 값 가운데 하나, 사진 주소가 `null`이거나 문자열이다. `DISCONTINUED`가 아니면 가격과 줄 금액이 양의 정수다. `INSUFFICIENT_STOCK`이면 재고 수량이 0 이상의 정수다 |
| 담기·수량 변경 | 상품 번호가 보낸 것과 같고, 장바구니 수량이 1~99의 정수, `itemCount`가 0 이상의 정수다 |
| 삭제 | `itemCount`가 0 이상의 정수다 |

값끼리 맞는지는 보지 않고 받은 대로 쓴다. 담기·수량 변경의 응답은 장바구니 수량이 1 이상인데 `itemCount`가 0일 수 있다.

### 오류

| 받은 것 | 던지는 것 | 조회 | 담기·수량 변경·삭제 |
| --- | --- | --- | --- |
| 응답 없음, 10초 지남, `code`가 없는 오류 응답 | `NoResponseError` | 불러오기 실패. 3초 간격으로 3번 다시 부른다 | 결과를 모름. 다시 보내지 않는다 |
| `INTERNAL_ERROR` | `CartError(code)` | 위와 같다 | 위와 같다 |
| 계약의 나머지 거부 | `CartError(code)` | 해당 없음 | 거부 |
| 그 요청의 계약에 없는 `code`, 검사를 통과하지 못한 성공 응답 | `CartError(code)`, `MalformedResponseError` | 그 밖. 다시 부르지 않고 console에 남긴다 | 결과를 모름. console에 남긴다 |
| 로그인이 끝남 | `LoginError('ended')` | 로그인 화면으로 간다 | 로그인이 끝남. 담지 못했다 |
| 다른 로그인으로 바뀜, 재발급의 답을 받지 못함, 다시 보낸 뒤에도 `UNAUTHORIZED` | `LoginError('changed')`, `LoginError('unavailable')` | 불러오기 실패. 다시 부르지 않는다 | 결과를 모름. 다시 보내지 않는다 |

담기를 보낸 회원이 지금 회원과 다르면 이 분류와 상관없이 `screens.md`의 '담기의 결과를 보이는 조건'을 따른다.

console에는 오류의 stack만 남기고, 메시지에 `code`·토큰·이메일을 넣지 않는다.

## 요청 규칙 지키기

| 계약 규칙 | 웹에서 |
| --- | --- |
| 담기는 멱등 키가 없고 다시 온 담기는 새 담기로 처리된다 | 응답을 받지 못한 담기는 저절로 다시 보내지 않는다 |
| 수량 변경·삭제는 다시 오면 그사이 생긴 변경을 덮을 수 있다 | 응답을 받지 못한 수량 변경·삭제는 저절로 다시 보내지 않는다 |
| 겹치는 요청의 순서를 정하는 값이 없다 | 그 회원이 이 탭에서 보낸 담기·수량 변경·삭제가 남아 있으면 새로 보내지 않는다. 버튼이 막히기 전의 두 번째 누름도 보내지 않는다 |
| 변경의 성공 응답을 받은 뒤 보낸 조회부터 바뀐 것이 보인다 | 응답을 받은 뒤, 나가 있던 조회를 버리고 새로 조회한다 |
| 결제 완료로 빠지는 시간을 약속하지 않는다 | 완료를 본 뒤 한 번만 다시 조회하고 받은 대로 보인다 |

## hook (`src/hooks/useCart.ts`)

- 요청에는 누른 때의 회원 번호를 쓴다. 로그인하지 않은 호출은 서버로 보내지 않고 `LoginError('ended')`로 끝낸다.
- 담기·수량 변경·삭제의 결과는 성공, 거부, 로그인이 끝남, 결과를 모름 가운데 하나다. 앞서 보낸 요청이 남아 있을 때 부른 것은 보내지 않고 `notSent`로 끝난다.
- 결과가 무엇이든 보낸 회원의 장바구니 조회를 버리고 다시 조회한다. 담기·수량 변경·삭제는 이 조회가 끝나야(실패해 다시 부르는 것 포함) 끝난 것으로 본다. 결과는 다시 조회를 기다리지 않고 먼저 알린다.

## 캐시 · 오프라인

- 장바구니 조회의 query key는 회원 이메일을 넣은 하나이고 헤더와 장바구니 화면이 함께 쓴다.
- 담기·수량 변경·삭제의 성공 응답에 실린 수는 따로 두고 헤더에 보이다가, 다음 조회 결과를 받으면 버린다.
- 조회를 포함한 네 요청은 오프라인이어도 미루지 않고 바로 보낸다. 미룬 담기가 나중에 저절로 나가지 않게 한다.

## 기기 저장

해당 없음
