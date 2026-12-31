# 데이터 층: F04-v5-admin-products

## API 클라이언트

- 생성 기준: `upstream/openapi.yaml` (F04-v5)

`src/api/admin/products.ts`가 아래 요청을 `requestData`로 보낸다. 10초 제한은 `requestData`에 있다. 계약에서 `UNAUTHORIZED`를 받은 요청은 상품을 바꾸지 않으므로 다섯 모두 `resend: true`다.

| 함수 | 보내는 것 | 성공 상태 |
| --- | --- | --- |
| `getAdminProducts(memberId, { keyword, sort, page })` | `GET /admin/products`. 세 값은 주소에서 읽은 문자열 그대로이고, 없으면 싣지 않는다 | 200 |
| `getAdminProduct(memberId, productId)` | `GET /admin/products/{productId}` | 200 |
| `createAdminProduct(memberId, input, options)` | `POST /admin/products` | 201 |
| `updateAdminProduct(memberId, productId, input, options)` | `PUT /admin/products/{productId}` | 200 |
| `deleteAdminProduct(memberId, productId, options)` | `DELETE /admin/products/{productId}` | 200 |

- `input`은 `name`·`price`·`status`와, 값이 있을 때만 있는 `description`·`imageUrl`이다.
- `options`는 `requestAsMember`의 `isWanted`다. 누른 지 1분이 지났으면 보내지 않게 한다.

### 응답 검사

`requestData`가 상태와 `code: 'SUCCESS'`를 보고, 이 파일이 `data`의 모양을 본다. 어긋나면 `MalformedResponseError`다. 받은 객체를 그대로 넘기지 않고 아래 항목만 옮겨 담는다.

| 값 | 조건 |
| --- | --- |
| `productId`, `name`, `price`, `imageUrl`, `soldOut` | `src/api/products.ts`의 상품 검사와 같다. 그 검사를 내보내 함께 쓴다 |
| `description` | 문자열이거나 `null` |
| `status` | `ON_SALE`·`SOLD_OUT`·`STOPPED` 가운데 하나 |
| `totalCount`, `totalPages` | 0 이상의 정수 |
| 삭제의 `data` | 보지 않는다. 받아서 쓰는 값이 없다 |

상세와 수정의 `productId`는 요청한 번호와 같아야 한다. 등록의 응답은 상품의 모양만 본다. 보낸 값과 같은지는 따지지 않는다.

### 실패 분류

서버가 `code`를 실어 거절하면 `AdminProductError`를 던진다. `code`와, `INVALID_REQUEST`일 때 `data`를 담는다. 메시지에는 `code`도 `data`도 넣지 않는다. 지금 `requestData`의 `toError`는 `code`만 받으므로 응답의 `data`도 넘기게 넓힌다. `data`를 받지 않는 다른 기능은 바뀌지 않는다.

조회 실패(`classifyAdminProductQueryError`):

| `kind` | 언제 |
| --- | --- |
| `failed` | 응답 없음, `INTERNAL_ERROR`, `LoginError` |
| `notFound` | 상세가 `PRODUCT_NOT_FOUND`를 받음 |
| `forbidden` | `FORBIDDEN` |
| `invalid` | 목록이 `INVALID_REQUEST`를 받음. `keywordReason`은 구매자 목록과 같은 규칙으로 담는다 |
| `other` | 그 요청의 계약에 없는 `code`, 검사를 통과하지 못한 성공 응답 |

등록·수정·삭제 실패(`classifyAdminProductChangeError`):

| `kind` | 언제 |
| --- | --- |
| `rejected` | 등록·수정이 `INVALID_REQUEST`를 받음. `reasons`에 폼의 다섯 칸 가운데 이유가 문자열인 것만 담는다 |
| `notFound` | 수정·삭제가 `PRODUCT_NOT_FOUND`를 받음 |
| `forbidden` | `FORBIDDEN` |
| `loginEnded` | `LoginError`의 `ended`. 로그인 화면으로 바뀌므로 화면은 알리지 않는다 |
| `unknown` | 응답 없음, `INTERNAL_ERROR`, 그 밖의 `LoginError`, 누른 지 1분이 지나 보내지 않은 것(`RequestAbandonedError`), 그 요청의 계약에 없는 `code`, 검사를 통과하지 못한 성공 응답. 계약에 없는 `code`와 검사를 통과하지 못한 성공 응답은 `outsideContract`가 `true`다 |

## 요청 규칙 지키기

| 계약 규칙 | 웹에서 |
| --- | --- |
| 한 페이지는 20개 | 개수를 보내지 않고 받은 `totalPages`를 쓴다 |
| 수정은 모든 값을 싣는다 | 폼의 다섯 값을 모두 읽어 싣는다. 비운 설명과 사진 주소는 싣지 않아 서버가 비우게 한다 |
| 등록이 다시 오면 상품이 둘 생긴다 | 결과를 모르는 등록은 저절로 다시 보내지 않는다 |
| 같은 수정은 결과가 같다. 삭제된 상품의 삭제는 `PRODUCT_NOT_FOUND`다 | `unknown`이고 `LoginError`가 아니면 같은 내용으로 3초 간격으로 3번 다시 보낸다. 화면이 사라졌거나 누른 지 1분이 지났으면 보내지 않는다 |
| 성공 응답을 받은 뒤 보낸 조회부터 보인다 | 등록·수정·삭제가 끝나면 결과와 상관없이 그 전에 나간 관리자 목록 조회를 버리고, 보고 있는 목록은 새로 조회한다. 버리지 않으면 새 조회가 아직 끝나지 않은 옛 조회에 합쳐져 삭제한 상품이 목록에 보일 수 있다. 저장한 상세는 응답의 상품을 쓴다 |

## hook (`src/hooks/admin/useAdminProducts.ts`)

query key는 `['adminProducts', <회원 이메일>, …]`로 시작한다. 목록을 새로 조회할 때는 목록의 key만 고른다. 앞부분 전체를 고르면 고치던 상세까지 다시 조회된다.

| hook | 하는 일 |
| --- | --- |
| `useAdminProducts(conditions)` | 목록. query와 `failure`, `reload`를 돌려준다 |
| `useAdminProduct(productId)` | 상세. 번호가 `NaN`이면 보내지 않고 `failure`가 `notFound`다. 탭으로 돌아올 때와 인터넷이 이어질 때 다시 조회하지 않는다 |
| `useCreateAdminProduct()` | 등록. 다시 보내지 않는다 |
| `useUpdateAdminProduct(productId)` | 수정. 성공했을 때 화면이 떠 있으면 상세의 cache를 응답의 상품으로 바꾼다. 떠난 뒤에는 바꾸지 않는다 |
| `useRefreshAdminProducts()` | 앞서 나간 관리자 목록 조회를 버리고 보고 있는 목록을 새로 조회하는 함수를 돌려준다. 떠난 뒤 뜬 알림의 "상품 목록"이 쓴다. 구매자 목록의 `reload`처럼 불러오는 중부터 보여, 옛 목록을 새 목록으로 잘못 보지 않게 한다 |
| `useDeleteAdminProduct(productId)` | 삭제. 성공해도 상세를 다시 조회하지 않는다. 화면이 목록으로 가기 전에 찾을 수 없다는 안내가 스치지 않게 하려는 것이다 |

- 조회는 `failed`이고 `LoginError`가 아닐 때만 3초 간격으로 3번 다시 부른다. 다섯 모두 오프라인이어도 미루지 않는다(`networkMode: 'always'`).
- 조회의 `other`와 변경의 `outsideContract`는 hook이 `logError`로 남긴다.
- 변경 hook은 `useCancelOrder`와 같은 모양이다. 부르면 결과(`succeeded`, 위 표의 실패, 앞 요청이 남아 있어 보내지 않은 `notSent`)를 promise로 돌려주고 던지지 않는다. 화면이 떠난 뒤에도 결과를 알릴 수 있게 하려는 것이다. 보낸 회원이 지금도 로그인해 있는지를 함께 돌려준다.
- 1분은 누른 때부터 재고, 보내기 직전마다 확인한다. 탭이 가려지면 TanStack Query의 재시도가 멈췄다가 돌아오면 이어지기 때문이다.
- 화면이 사라지면 남은 재시도만 멈춘다. 재발급을 기다리던 첫 요청과 로그인 필요 응답 뒤의 한 번은 그대로 보낸다. access token의 만료 여부에 따라 저장 결과가 달라지지 않게 하려는 것이다.
- 폼은 저장에 성공하면 응답의 값으로 다시 채운다. 서버가 이름의 앞뒤 공백 등을 다듬은 값이 cache의 값과 같으면 화면이 바뀌지 않는다. 그때도 칸을 맞추려면 cache가 아니라 응답으로 채워야 한다.

## 캐시 · 오프라인

`src/queryClient.ts`의 기본값을 그대로 쓴다. 화면을 열 때마다 새로 묻고 화면이 닫히면 남기지 않는다.

## 기기 저장

없음
