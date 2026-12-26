# 데이터 층: F02-v8-cancel-api

## API 클라이언트

- 생성 기준: `upstream/openapi.yaml` (F02-v8)

`src/api/orders.ts`의 함수가 `src/api/memberRequest.ts`를 거쳐 보낸다. 10초 제한을 걸고 `resend: true`와 `isWanted`를 준다.

| 함수 | 보내는 것 | 성공 상태 |
| --- | --- | --- |
| `cancelOrder(memberId, orderId, cancelIdempotencyKey, { isWanted })` | `POST /orders/{orderId}/cancel`, `Idempotency-Key` 헤더. 본문은 없다 | 200 |

`resend: true`여도 되는 이유는, 서버가 `UNAUTHORIZED`로 답한 취소는 환불을 만들지 않고, 다시 보낸 취소도 같은 취소 멱등 키라 환불이 많아야 하나 생기기 때문이다.

### 응답 검사

상태가 200이고 `code`가 `SUCCESS`이며 `data`가 아래를 만족할 때만 받아들인다. 이미 있는 `parseOrderCancelResult`가 검사한다. 어기면 `MalformedResponseError`를 던진다.

| 응답 | 조건 |
| --- | --- |
| 취소 | 주문 번호가 요청한 번호, 주문 상태가 `PAID`·`CANCELED` 가운데 하나, 환불 상태가 `PENDING`·`SUCCEEDED` 가운데 하나, 환불 금액이 양의 정수, 더 취소할 수 있는 금액이 0 이상의 정수 |

### 오류

| 받은 것 | 던지는 것 | 저절로 다시 보내나 | 취소 멱등 키의 기록 |
| --- | --- | --- | --- |
| 계약의 거부(`UNAUTHORIZED`·`INTERNAL_ERROR` 제외) | `OrderError(code)` | 보내지 않는다 | 지운다 |
| `INTERNAL_ERROR`, 계약에 없는 `code` | `OrderError(code)` | 3초 간격으로 3번 | 남긴다 |
| 응답 없음, 10초 지남, `code`가 없는 오류 응답 | `NoResponseError` | 3초 간격으로 3번 | 남긴다 |
| 검사를 통과하지 못한 성공 응답 | `MalformedResponseError` | 3초 간격으로 3번 | 남긴다 |
| 로그인이 이어지지 않음, 다시 보낸 뒤에도 `UNAUTHORIZED` | `LoginError` | 보내지 않는다 | 남긴다 |
| 요청한 화면이 사라졌거나 누른 지 1분이 지나 보내지 않음 | `RequestAbandonedError` | 보내지 않는다 | 남긴다 |

계약에 없는 `code`와 모양이 어긋난 성공 응답은 console에 오류의 stack만 남긴다.

## 요청 규칙 지키기

| 계약 규칙 | 웹에서 |
| --- | --- |
| 취소 멱등 | 취소를 보내기 전에 주문 번호와 취소 멱등 키를 기록한다. 그 주문의 기록이 있으면 그 키로 보내고, 없으면 새 키를 만든다. 저절로 다시 보낼 때와 재발급 뒤 다시 보낼 때도 처음과 같은 키를 쓴다. 위 표에서 지운다고 한 응답이나 성공 응답을 받았을 때만 기록을 지운다 |
| 품목을 고르지 않은 취소 | 본문을 싣지 않는다. 다시 보내는 취소에도 본문이 없어 품목·수량이 앞 취소와 같다 |

## hook (`src/hooks/useOrders.ts`)

- 요청에는 취소하기를 누른 때의 회원 번호를 쓴다. 다시 보낼 때도 그 번호다.
- `isWanted`는 취소를 누른 페이지가 떠 있고 취소하기를 누른 지 1분이 지나지 않았는지다. 1분이 지났는지는 타이머가 아니라 누른 시각과 지금 시각을 견줘 판단한다. 저절로 다시 보내기 직전에도 같은 것을 본다. 이미 나간 요청은 중단하지 않는다.
- 한 페이지는 한 번에 한 취소만 보낸다. 보내는 중에 부른 취소는 보내지 않고 `notSent`로 끝난다.
- 성공, 거부, 결과를 모름 가운데 무엇으로 끝나도 보낸 회원의 목록과 주문 상세 가운데 돌고 있던 조회를 버리고 새로 조회한다. 이유는 `F08-v5-order-history-api/data-layer.md`의 '요청 규칙 지키기'에 있다.

## 캐시 · 오프라인

취소는 오프라인이어도 미루지 않고 바로 보낸다. 미루면 네트워크에 연결됐을 때 구매자가 잊은 취소가 나간다.

TanStack Query의 재시도는 탭이 가려지면 멈췄다가 탭으로 돌아오면 이어진다. 그때 누른 지 1분이 지났으면 보내지 않고 결과를 모름으로 끝낸다.

## 기기 저장

| 무엇을 | 어디에 | 보호 (암호화 등) | 지우는 때 |
| --- | --- | --- | --- |
| 주문 번호와 취소 멱등 키 | `localStorage`의 `orderCancelKey:<주문 번호>:<키>`. 이미 있는 `src/store/cancelKeyStore.ts`를 그대로 쓴다 | 없음. 이메일과 토큰은 담지 않는다 | 그 취소의 성공 응답이나 거부를 받은 때 |
