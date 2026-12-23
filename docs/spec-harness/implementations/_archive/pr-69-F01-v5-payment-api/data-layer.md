# 데이터 층: F01-v5-payment-api

## API 클라이언트

- 생성 기준: `upstream/openapi.yaml` (F01-v5)

`src/api/payments.ts`의 세 함수가 `src/api/memberRequest.ts`를 거쳐 `requestAsMember`로 보낸다. 셋 다 10초 제한을 건다. 성공 상태는 모두 200이다.

| 함수 | 보내는 것 | `resend` |
| --- | --- | --- |
| `startPayment(memberId, body, idempotencyKey)` | `POST /payments`, `Idempotency-Key` 헤더. `provider`는 `TOSSPAYMENTS`다 | `true` |
| `approvePayment(memberId, paymentNumber, body)` | `POST /payments/{paymentNumber}/approve` | `false` |
| `getPayment(memberId, paymentNumber)` | `GET /payments/{paymentNumber}` | `true` |

결제 번호는 `encodeURIComponent`로 경로에 넣는다. 주소에서 읽은 값이기 때문이다.

### 응답 검사

`data`를 이미 있는 `parsePaymentStart`와 `parsePayment`로 검사한다. 모르는 `status`, 요청한 것과 다른 결제 번호, 양의 정수가 아닌 결제 금액, 돌려줄 금액이 없는 `REJECTED`는 모양이 어긋난 응답으로 본다. 승인 요청의 응답이 `READY`여도 같다.

### 오류

던지는 것은 `F07-v7-order-api/data-layer.md`의 '오류' 표와 같고, `OrderError` 자리에 `PaymentError`를 쓴다.

| 던진 것 | 결제 시작 | 승인 요청 | 결제 상태 조회 |
| --- | --- | --- | --- |
| `LoginError` | 결과를 모름. 저절로 다시 보내지 않고, 다음 결제하기는 같은 결제 멱등 키를 쓴다 | `notProcessed` | 실패. 그 조회 안에서 3번 다시 부르지 않는다. `PENDING`의 계속 조회와 `READY`의 30초 조회는 이어 간다 |
| `PaymentError` | 지금의 분류 그대로 | 지금의 분류 그대로 | 지금의 분류 그대로 |
| `NoResponseError` | 결과를 모름. 다시 보낸다 | 결과를 모름 | 실패. 다시 부른다 |
| `MalformedResponseError` | 결과를 모름. 다시 보낸다 | 결과를 모름 | 앞서 보인 상태를 두고, 보인 것이 없으면 오류 화면 |

`RequestAbandonedError`는 결제 시작에서만 나온다. 결과를 모름으로 보고 다시 보내지 않는다.

승인 요청의 `LoginError`가 모두 `notProcessed`인 것은, 보내지 않았거나 서버가 `UNAUTHORIZED`로 답한 때에만 나오기 때문이다. 서버는 `UNAUTHORIZED`로 답한 승인 요청으로 결제사를 부르지 않는다.

## 요청 규칙 지키기

| 계약 규칙 | 웹에서 |
| --- | --- |
| 결제 시작 멱등 | 결제하기를 누를 때마다 새 결제 멱등 키를 만든다. 저절로 다시 보내는 것, 재발급 뒤 다시 보내는 것, 결과를 모른 뒤 다시 누른 것은 같은 키다 |
| 결제창 열기 | `READY`인 결제 시작 응답으로만 연다. 결제사의 `orderId`에 결제 번호를, 금액에 결제 금액을 넣는다 |
| 승인 요청 | 주소의 `paymentKey`와 `amount`를 고치거나 계산하지 않고 싣는다. 금액은 숫자로만 바꾼다. 결제 번호는 주소의 경로에서 읽고 결제사가 붙인 `orderId`는 쓰지 않는다 |
| 확인 중인 결제의 확정 | `PENDING`이면 3초 간격으로 계속 조회한다. `READY`이고 결과를 모르거나 처리되지 않았으면 30초 동안 조회한다. 로그인을 확인하지 못해 조회가 실패해도 둘 다 이어 간다 |

## hook (`src/hooks/usePayments.ts`)

- 요청에는 회원 번호를, query key와 mutation key에는 지금처럼 이메일을 쓴다. 승인 요청의 변수에 보낸 때의 회원 번호를 더한다.
- 결제 상태 조회는 오프라인이어도 미루지 않는다(`networkMode: 'always'`). 미루면 결제 결과 화면이 연결될 때까지 확인하는 중에 머문다.
- 결제 시작은 `F07-v7-order-api`의 주문 생성처럼 보내기 직전마다 화면이 남았는지 확인한다. 승인 요청은 확인하지 않는다.
- 승인 요청을 저절로 보내는 조건은 그대로다. 기록이 `TO_SEND`일 때만 한 번이고, 보내기 직전에 `UNKNOWN`으로 바꾼다. 재발급은 `requestAsMember`가 승인 요청을 보내기 전에 끝낸다.
- 기록이 `NOT_PROCESSED`면 `isResultUnknown`이 아니다. 조회는 결과를 모를 때와 같이 30초 동안 이어 간다.
- 완료를 처음 봤을 때 장바구니를 다시 조회하는 것은 그대로 둔다. 장바구니에서 빼는 것은 서버가 한다.

## 캐시 · 오프라인

`src/queryClient.ts`의 기본값을 그대로 쓴다. 결제창에서 돌아오면 페이지가 새로 열려 cache가 비어 있다.

## 기기 저장

| 무엇을 | 어디에 | 보호 (암호화 등) | 지우는 때 |
| --- | --- | --- | --- |
| 결제 번호별 승인 요청 기록 | `localStorage`의 `paymentApprovalRecords` | 없음. 결제 키는 시크릿 키 없이 승인에 쓸 수 없다 | `READY`가 아닌 상태나 거절을 받았을 때, `TO_SEND`인 채 결제창이 닫히거나 화면을 떠나거나 결제사가 실패로 돌려보냈을 때, 24시간이 지났을 때 |

기록 값의 전이다. `NOT_PROCESSED`만 새로 더하고 나머지는 지금과 같다. `NOT_PROCESSED`도 `UNKNOWN`처럼 요청 id, 결제 키, 결제창 금액을 갖는다. `TO_SEND`에는 주문 번호를 더한다. 이 주문 번호는 결제사가 실패로 돌려보냈을 때 결제 화면이 자기 주문의 `TO_SEND`를 찾아 지우는 데 쓴다. 결제사가 돌려준 `orderId`는 쓰지 않는다. 구매자가 그만두면 오지 않기 때문이다.

| 지금 값 | 일어난 일 | 다음 값 |
| --- | --- | --- |
| 없음 | 결제창을 엶 | `TO_SEND` |
| `TO_SEND` | 페이지가 넘어가기 전에 결제창이 닫히거나 화면을 떠남 | 없음 |
| `TO_SEND` | 결제창을 연 화면이 뒤로 가기로 되살아남 | 없음 |
| `TO_SEND` | 결제사가 `failUrl`로 돌려보냄 | 없음 |
| `TO_SEND`, `PG_UNAVAILABLE`, `NOT_PROCESSED`, `UNKNOWN`, 없음 | 승인 요청을 보냄 | `UNKNOWN` |
| `UNKNOWN` | 응답을 받지 못함 | `UNKNOWN` |
| `UNKNOWN` | `PAYMENT_PG_UNAVAILABLE`을 받음. 보내기 직전 값이 `TO_SEND`·`PG_UNAVAILABLE`·`NOT_PROCESSED`였음 | `PG_UNAVAILABLE` |
| `UNKNOWN` | `notProcessed`. 보내기 직전 값이 `TO_SEND`·`PG_UNAVAILABLE`·`NOT_PROCESSED`였음 | `NOT_PROCESSED` |
| `UNKNOWN` | 위 두 결과를 받았지만 보내기 직전 값이 `UNKNOWN`이거나 없었음 | `UNKNOWN` |
| 모든 값 | `READY`가 아닌 상태나 거절을 받음 | 없음. 결제를 찾을 수 없다는 거절이면 그대로 |

보내기 직전 값이 `UNKNOWN`이거나 없었으면 앞서 보낸 승인 요청이 늦게 처리될 수 있어, 결제되지 않았다고 보이지 않는다.

## 클라이언트 키

- 환경 변수는 `VITE_TOSSPAYMENTS_CLIENT_KEY`다. `.env.development`와 `.env.production`에는 빈 값을 두고, 테스트 키는 git이 무시하는 `.env.development.local`에 둔다.
- `vite.config.ts`가 `loadEnv`로 `VITE_`로 시작하는 값을 읽어 아래를 검사하고, 어기면 환경 변수의 이름만 적은 오류로 멈춘다. 값은 적지 않는다.

| 언제 | 막는 것 |
| --- | --- |
| 개발 서버, 테스트, 모든 빌드 | 어느 `VITE_` 변수든 `test_sk_`·`live_sk_`·`test_gsk_`·`live_gsk_`로 시작하는 값 |
| `development`가 아닌 mode의 빌드 | `VITE_TOSSPAYMENTS_CLIENT_KEY`가 비어 있지도 않고 `live_gck_`로 시작하지도 않음 |
