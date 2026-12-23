# 데이터 층: F04-v5-product-api

## API 클라이언트

- 생성 기준: `upstream/openapi.yaml` (F04-v5)

`src/api/products.ts`가 아래 두 요청을 토큰도 쿠키도 싣지 않는 `apiClient`로 보낸다. 10초 제한은 이 두 요청에만 건다. `apiClient`의 기본값으로 두면 `requestAsMember`로 보내는 다른 기능의 요청에도 걸린다.

| 함수 | 보내는 것 |
| --- | --- |
| `getProducts({ keyword, sort, page })` | `GET /products`. 세 값은 주소에서 읽은 문자열 그대로이고, 없으면 싣지 않는다 |
| `getProduct(productId)` | `GET /products/{productId}` |

### 응답 검사

상태 200이고 `code`가 `SUCCESS`이고 `data`가 아래를 모두 만족할 때만 받아들인다. 받은 객체를 그대로 넘기지 않고 아래 항목만 옮겨 담는다.

| 값 | 조건 |
| --- | --- |
| `productId`, `price` | 양의 정수. 상세의 `productId`는 요청한 번호와 같다 |
| `name` | 빈 문자열이 아니다 |
| `imageUrl`, `description` | 문자열이거나 `null` |
| `soldOut` | boolean |
| `stockQuantity`, `totalCount`, `totalPages` | 0 이상의 정수 |
| `products` | 배열이고 모든 상품이 위 조건에 맞는다 |

화면을 그리는 데 필요한 것만 검사한다. 상품 이름·설명의 길이, 가격의 상한, 사진 주소의 모양, 상품의 개수, 재고 수량과 `soldOut`이 서로 맞는지는 보지 않고 받은 대로 쓴다.

### 실패 분류

실패는 모두 `ProductQueryError`로 바꿔 던지고, 화면은 그 안의 `failure`만 본다.

| `failure.kind` | 언제 |
| --- | --- |
| `failed` | 응답 없음, `INTERNAL_ERROR`, `code`가 없는 오류 응답 |
| `notFound` | 상세가 `PRODUCT_NOT_FOUND`를 받음 |
| `invalid` | 목록이 `INVALID_REQUEST`를 받음. `keywordReason`에 `data.keyword`의 이유를 담는다. `keyword` 키가 없으면 `null`, 있는데 문자열이 아니면 "검색어가 너무 깁니다."다 |
| `other` | 그 요청의 계약에 없는 `code`, 검사를 통과하지 못한 성공 응답 |

HTTP 상태가 아니라 `code`로 가른다. 서버 앞단이 준 404를 없는 상품으로 읽지 않으려는 것이다.

## 요청 규칙 지키기

| 계약 규칙 | 웹에서 |
| --- | --- |
| 한 페이지는 20개 | 개수를 보내지 않고, 페이지 수를 셈하지 않고 받은 `totalPages`를 쓴다 |
| 검색어·정렬·페이지 번호의 제약 | 웹이 따지지 않고 서버의 거부를 보인다 |
| 품절로 보이는지는 서버가 정한다 | `soldOut`만 쓴다. 재고 수량은 고를 수 있는 수량의 상한에만 쓴다 |

## hook (`src/hooks/useProducts.ts`)

| hook | query key | 돌려주는 것 |
| --- | --- | --- |
| `useProducts(conditions)` | `['products', conditions]` | query와 `failure` |
| `useProduct(productId)` | `['product', productId]` | query와 `failure`. 번호가 `NaN`이면 보내지 않고 `failure`가 `notFound`다 |
| `useProductsByIds(productIds)` | 상품마다 `useProduct`와 같다 | 지금의 모양에 `otherError`를 더한다. `otherError`는 `other`로 실패한 상품의 오류이고, 그런 상품이 없으면 `null`이다 |

- 세 hook은 재시도 규칙을 함께 쓴다. `failed`만 3초 간격으로 3번 다시 부른다. 오프라인이어도 미루지 않는다(`networkMode: 'always'`). 미루면 연결될 때까지 로딩에 머문다.
- `other`는 hook이 `logError`로 남긴다. 목록이나 결제하는 동안의 주문서처럼 오류 화면으로 바뀌지 않는 때에도 남기려는 것이다.
- `useProducts`와 `useProduct`는 `reload`도 돌려준다. 구매자가 다시 불러오기를 누르거나 같은 조건으로 다시 검색할 때 쓰고, 받은 값을 비워 불러오는 중부터 시작한다. 저절로 하는 재조회는 받은 값을 그대로 둔다. `useProductsByIds`는 주문서의 안내가 가려지지 않도록 받은 값을 두고 조회하는 지금의 `refetch`를 쓰고, 조회하는 중인지(`isFetching`)도 돌려준다.
- 조건이 바뀌면 key가 달라져, 앞 조건의 늦은 응답은 화면에 쓰이지 않는다. 앞 조건의 상품을 새 조건의 결과처럼 보이지 않도록 `placeholderData`를 쓰지 않는다.

## 캐시 · 오프라인

`src/queryClient.ts`의 기본값을 그대로 쓴다. 화면을 열 때마다 새로 묻고, 탭으로 돌아오면 다시 묻는다.

## 기기 저장

없음
