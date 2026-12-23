# Plan: F04-v5-product-api

- 상태: 확정

## Summary

- 상품 목록·상세·주문서의 상품 조회를 `apiClient`로 서버에 보낸다. 응답 검사와 실패 분류는 `src/api/products.ts`에 모은다.
- 목록의 조건은 주소에 담고, 상세에는 돌아갈 목록의 조건을 방문 기록의 state로 넘긴다.
- mock 상품은 mock 장바구니·주문만 쓰는 데이터로 남긴다.

## 기술 맥락

- **스택**: 이 저장소의 규칙 문서를 따른다.
- **새 의존성**: 없음
- **성능·제약**: 해당 없음
- **규모·범위**: 해당 없음
- **미해결 기술 선택**: 없음

## 원칙 점검

- **위험영역 점검**: 서버 상태값 해석(`soldOut`, 오류 코드)과 주문서의 금액에 닿는다. `spec.md`에 미확정 마커가 없다.
- **참조 규약 위반 여부**
  - `code-structure.md`: 화면은 hook으로만 상품을 받는다. `src/api/`·`src/hooks/`에서 `window`·`document`를 쓰지 않는다. 주소와 방문 기록은 `src/pages/`·`src/components/`에서만 다룬다. "API를 연결할 때 화면 코드는 고치지 않는다"의 예외는 아래 '복잡도·예외 기록'에 적는다.
  - `spec-constitution.md`: 결제창의 금액은 지금처럼 결제 시작 응답의 것을 쓴다. 주문서의 합계는 서버가 준 가격으로 셈해 `expectedAmount`로 보내고, 서버의 가격과 다르면 주문 생성이 거부된다.
  - `common-handling.md`: 공통 처리는 `spec.md`의 표를 따르고, 적지 않은 예외는 `common-handling-checks.md`에 적는다.
- **트랜잭션 경계 점검**: 해당 없음
- **시나리오 충족 점검**: `verification.md`의 시나리오를 적은 방법으로 확인할 수 있다. 실제 사진, 줄바꿈, 화면 폭은 jsdom에서 볼 수 없어 브라우저에서 본다.

## 구조 결정

| 위치 | 생기거나 바뀌는 것 |
| --- | --- |
| `src/api/products.ts` | 계약의 타입, 목록·상세 요청, 응답 검사, 실패 분류 |
| `src/hooks/useProducts.ts` | `useProducts`·`useProduct`·`useProductsByIds`가 서버를 부른다. 재고로 품절을 판단하던 코드를 지운다 |
| `src/components/product/` (새) | 대표 사진(`ProductImage`), 검색 칸(`ProductSearchForm`), 페이지 이동(`Pagination`), 목록 주소와 돌아갈 목록을 다루는 파일(`productList.ts`) |
| `src/pages/products/ProductListPage.tsx` | 검색, 정렬, 페이지, 품절 표시, 상태별 안내. 카테고리 탭을 지운다 |
| `src/pages/products/ProductDetailPage.tsx` | 품절로 보이면 주문하기도 막기, 설명, 사진, 돌아갈 목록, 다시 불러오기, 상품 조회가 실패해도 담기의 안내 보이기 |
| `src/pages/orders/OrderSheetPage.tsx` | 상품 조회가 계약 밖 응답을 받으면 오류 화면으로 넘긴다. 진행 중인 주문·결제·안내를 가리지 않게 `screens.md`의 차례를 따른다 |
| `src/components/layout/Header.tsx` | 카테고리 메뉴를 지운다 |
| `src/mocks/products.ts` | mock 장바구니·주문이 쓰는 상품만 남긴다. 타입을 이 파일에 두고, 쓰는 곳이 없어지는 조회 함수(`getMockProducts`·`getMockProduct`·`onBeforeMockProductRead`)와 카테고리를 지운다. `src/mocks/orders.ts`에서 `onBeforeMockProductRead`를 부르는 줄도 지운다 |
| `src/api/errors.ts` | 쓰는 곳이 없어지는 `isNotFoundResponse`를 지운다 |
| `src/test/products.ts` (새)와 기존 테스트 | mock 상품의 지금 상태를 계약의 상세 응답으로 바꿔 주는 도우미. 주문서처럼 mock 주문과 함께 도는 테스트가 쓴다. 가짜 서버(`src/test/authServer.ts`)는 요청에 따라 다르게 답하도록 넓힐 수 있다 |

Root Sync에서 고칠 루트 문서는 `docs/architecture.md`(폴더 구조, 상태 관리 표의 목록 조건과 돌아갈 목록, 다시 부르는 방법을 따로 정한 hook)와 `docs/conventions/code-structure.md`의 데모 단계(서버에 연결된 것, 다른 mock이 쓰는 데이터는 자기 타입으로 남길 수 있다는 것)다.

## 설계 문서 구성

- [x] `screens.md`
- [x] `data-layer.md`
- [ ] `adr.md` — 되돌리면 사고가 나는 새 결정이 없다. 조회 결과를 다시 쓰지 않는 것, 토큰 없는 `apiClient`, 방문 기록의 state는 이미 있는 ADR을 따른다

## Phase 구성

통합 지점이 하나라 나누지 않는다.

- **`1-main`**: 상품 요청과 hook, 목록·상세·주문서 화면, mock 정리. 이 phase 끝에 "서버의 상품을 검색·정렬·페이지로 찾아 상세를 보고 같은 목록으로 돌아오며, 품절로 보이는 상품은 주문하거나 담을 수 없고, 주문서에 고른 상품이 보인다"가 검증된다.

## 복잡도·예외 기록

- 목록·상세 화면은 API를 연결하면서 고친다. 검색, 페이지, 품절 표시, 실패 안내가 mock 화면에 없어 hook만 바꿔서는 가져온 요구를 채울 수 없다.
- 목록·상세·헤더에서 카테고리를 뺀다. 계약에 카테고리가 없어 서버에 연결하면 보일 값이 없다.
- mock 상품 파일을 남기고 타입을 그 파일에 둔다. mock 장바구니·주문이 쓰고 있어 두 기능을 서버에 연결할 때 지운다. mock 주문의 판정에는 계약의 구매자 응답에 없는 판매 상태가 필요해 `src/api/`의 응답 타입을 쓸 수 없다.
