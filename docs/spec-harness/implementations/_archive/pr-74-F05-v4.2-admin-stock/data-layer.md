# 데이터 층: F05-v4.2-admin-stock

## API 클라이언트

- 생성 기준: `upstream/openapi.yaml` (F05-v4.2)

`src/api/admin/stocks.ts`가 아래 요청을 `requestData`로 보낸다. 10초 제한은 `requestData`에 있다. 계약상 `UNAUTHORIZED`를 받은 요청은 재고를 바꾸지 않으므로 넷 모두 `resend: true`다.

| 함수 | 보내는 것 | 성공 상태 |
| --- | --- | --- |
| `getAdminStock(memberId, productId)` | `GET /admin/products/{productId}/stock` | 200 |
| `getAdminStockHistories(memberId, productId, page)` | `GET /admin/products/{productId}/stock/histories?page=` | 200 |
| `changeAdminStock(memberId, productId, change, idempotencyKey, options)` | `POST /admin/products/{productId}/stock/increase`나 `/decrease`. 헤더 `Idempotency-Key`, 본문 `reason`·`quantity`와 있을 때만 `memo` | 200 |

- `change`는 `direction`(`increase`·`decrease`), `reason`, `quantity`, 있을 때만 있는 `memo`다. `reason`의 타입은 `direction`마다 계약이 허락한 값만 받는다.
- `options`는 `requestAsMember`의 `isWanted`다. 확인한 지 1분이 지났으면 보내지 않게 한다.

### 응답 검사

`requestData`가 상태와 `code: 'SUCCESS'`를 보고, 이 파일이 `data`의 모양을 본다. 어긋나면 `MalformedResponseError`다. 받은 객체를 그대로 넘기지 않고 아래 항목만 옮겨 담는다.

| 값 | 조건 |
| --- | --- |
| 재고의 `productId` | 요청한 번호와 같다 |
| `stockQuantity`, `totalCount`, `totalPages` | 0 이상의 정수 |
| `soldOut` | 불리언 |
| `changedAt` | `Date`로 읽을 수 있는 문자열 |
| `changeQuantity` | 0이 아닌 정수 |
| `reason` | 계약의 일곱 값 가운데 하나 |
| `memo` | 문자열이거나 `null` |
| `operator` | `null`이거나, `memberId`가 양의 정수이고 `username`이 문자열인 객체 |
| `orderId` | `null`이거나 양의 정수 |

운영자 사유면 `operator`가, 주문 사유면 `orderId`가 있어야 한다. 늘리기·줄이기의 응답은 `stockQuantity`만 본다. 화면에는 쓰지 않는다.

### 실패 분류

서버가 `code`를 실어 거절하면 `AdminStockError`를 던진다. `AdminProductError`와 같이 받은 값을 메시지에 넣지 않고, 오류 객체를 펼쳐도 받은 값이 보이지 않게 둔다.

조회 실패(`classifyAdminStockQueryError`):

| `kind` | 언제 |
| --- | --- |
| `failed` | 응답 없음, `INTERNAL_ERROR`, `LoginError` |
| `notFound` | `PRODUCT_NOT_FOUND` |
| `forbidden` | `FORBIDDEN` |
| `other` | 그 밖의 `code`, 검사를 통과하지 못한 성공 응답 |

늘리기·줄이기 실패(`classifyAdminStockChangeError`):

| `kind` | 언제 |
| --- | --- |
| `rejected` | `INVALID_REQUEST`. `reasons`에 `quantity`·`memo` 가운데 이유가 문자열인 것만 담는다 |
| `notEnough` | 줄이기가 `STOCK_NOT_ENOUGH`를 받음 |
| `limitExceeded` | 늘리기가 `STOCK_LIMIT_EXCEEDED`를 받음 |
| `keyConflict` | `STOCK_IDEMPOTENCY_KEY_CONFLICT` |
| `notFound` | `PRODUCT_NOT_FOUND` |
| `forbidden` | `FORBIDDEN` |
| `loginEnded` | `LoginError`의 `ended` |
| `unknown` | 응답 없음, `INTERNAL_ERROR`, 그 밖의 `LoginError`, 확인한 지 1분이 지나 보내지 않은 것(`RequestAbandonedError`), 그 요청의 계약에 없는 `code`, 검사를 통과하지 못한 성공 응답. 뒤의 둘은 `outsideContract`가 `true`다 |

## 요청 규칙 지키기

| 계약 규칙 | 웹에서 |
| --- | --- |
| 결과를 모르는 변경과 같은 내용을 같은 화면에서 다시 보내면 그 키를 쓴다 | 내용마다 키를 화면의 ref에 기억한다. 아래 표대로 지운다 |
| 그 밖의 변경은 새 키로 보낸다 | 기억한 키가 없으면 `uuid`로 만든다 |
| 같은 내용은 상품, 늘리기인지 줄이기인지, 사유, 변경 수량, 다듬은 메모가 모두 같은 것이다 | 상품은 화면마다 하나다. 나머지 넷을 묶은 문자열로 견준다. 메모는 앞뒤의 U+0020만 뗀 것을 견주고 그 값을 보낸다. 견준 값과 보낸 값이 같아야 웹이 같다고 본 것을 서버도 같다고 본다 |
| 성공 응답을 받은 뒤 보낸 조회부터 보인다 | 늘리기·줄이기가 끝나면 결과와 상관없이 그 상품의 재고·이력 조회 가운데 먼저 나간 것을 버리고 새로 조회한다. 답이 오기 전에 상품 목록으로 나갔어도 품절 표시가 맞도록 관리자 상품 목록도 그렇게 한다 |
| 한 페이지는 20줄 | 개수를 보내지 않고 받은 `totalPages`를 쓴다 |

내용마다 기억하는 것은 키와, 결과를 모르고 끝난 적이 있는지다.

| 그 내용의 결과 | 결과를 모르고 끝난 적이 없다 | 결과를 모르고 끝난 적이 있다 |
| --- | --- | --- |
| 성공 | 지운다 | 지운다 |
| `unknown` | 남기고 결과를 모르고 끝난 적이 있다고 적는다 | 남긴다 |
| 그 밖의 실패 | 지운다 | 남긴다 |

## hook (`src/hooks/admin/useAdminStock.ts`)

query key는 `['adminStock', <회원 이메일>, <상품 번호>, …]`로 시작한다. 재고는 그 뒤에 `'quantity'`, 이력은 `'histories'`와 페이지 번호를 붙인다.

| hook | 하는 일 |
| --- | --- |
| `useAdminStock(productId)` | 재고. query와 `failure`, `reload`를 돌려준다. 번호가 `NaN`이면 보내지 않는다 |
| `useAdminStockHistories(productId, page)` | 이력 한 페이지. 페이지를 넘기는 동안 앞 페이지를 `placeholderData`로 둔다 |
| `useRefreshAdminStock(productId)` | 먼저 나간 재고·이력 조회를 버리고 보고 있는 것을 새로 조회하는 함수를 돌려준다 |
| `useChangeAdminStock(productId)` | `change(change)`, `isSending(change)`, 결과를 모르고 끝났고 그 뒤 성공한 적이 없는 내용이 있는지 알려 주는 `hasUnknown()`을 돌려준다 |

- 조회는 `failed`이고 `LoginError`가 아닐 때만 3초 간격으로 3번 다시 부른다. 네 요청 모두 오프라인이어도 미루지 않는다(`networkMode: 'always'`).
- 조회는 탭으로 돌아오거나 인터넷이 이어지면 다시 조회한다. `networkMode`가 `always`면 인터넷이 이어져도 다시 조회하지 않는 것이 기본이라 `refetchOnReconnect`를 `true`로 준다. 조회한 값으로 칸을 채우지 않으므로 적던 값이 사라지지 않는다.
- `reload`는 받은 값을 비우지 않고 다시 조회한다. 비우면 적던 폼이 사라진다.
- 조회의 `other`와 변경의 `outsideContract`는 hook이 `logError`로 남긴다.
- `change`는 저절로 다시 보내지 않는다. 같은 내용이 답을 기다리고 있으면 보내지 않고 `notSent`로 끝난다. 내용이 다르면 앞의 답을 기다리지 않고 보낸다.
- `change`의 결과는 던지지 않고 promise로 준다. `succeeded`나 위 표의 실패에 아래를 더한다.

| 값 | 뜻 |
| --- | --- |
| `bySignedInMember` | 보낸 회원이 지금도 로그인해 있는지 |
| `isOnScreen` | 보낸 화면이 아직 떠 있는지 |
| `isEarlierUnknown` | 이번에 보내기 전에 같은 내용이 결과를 모르고 끝난 적이 있는지 |

- 먼저 나간 조회를 버리고 새 조회를 시작한 뒤에 결과를 돌려준다. 새 조회가 끝나기를 기다리지는 않는다.
- 1분은 `change`를 부른 때부터 세고, 보내기 직전마다 확인한다. 화면을 떠났다고 해서 보내기를 그만두지는 않는다.

## 재고 영역의 상태 (`src/components/admin/useStockSection.ts`)

- 이력의 페이지 번호와 안내 목록을 화면의 state로 둔다. `change`가 끝나면 결과와 상관없이 1페이지로 돌아간다.
- 재고·이력 조회가 찾을 수 없음이나 권한 없음을 한 번 받으면 화면을 다시 열 때까지 그 화면을 둔다. 탭으로 돌아와 다시 조회하는 동안 상품 화면이 되살아나지 않게 한다.
- 안내는 변경의 내용마다 하나이고, 그 내용이 결과를 모르고 끝난 적이 있는지를 함께 둔다. 지우는 때는 `screens.md`의 '안내'를 따른다.
- `isOnScreen`이면 안내로, 아니면 toast로 보인다. 어떤 toast인지는 `screens.md`의 '답을 기다리는 동안 화면을 떠났을 때'와 '화면이 바뀌어 안내를 놓을 자리가 없을 때'를 따른다.
- 관리자 상세가 사라질 때 로그인한 회원이 없는지와 보낸 회원이 아직 운영자인지는 `authStore`의 `user`로 가른다. 다른 회원이 로그인해 사라진 것이면 `user`가 있다.

## 캐시 · 오프라인

`src/queryClient.ts`의 기본값을 그대로 쓴다. 화면을 열 때마다 새로 묻고 화면이 닫히면 남기지 않는다.

## 기기 저장

없음. 재고 멱등 키는 계약대로 관리자 상세를 다시 열면 쓰지 않으므로 저장하지 않는다.
