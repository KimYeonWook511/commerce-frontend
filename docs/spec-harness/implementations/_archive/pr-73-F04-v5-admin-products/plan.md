# Plan: F04-v5-admin-products

- 상태: 확정

## Summary

- 관리자 상품의 목록·상세·등록·수정·삭제를 서버의 관리자 API에 `requestAsMember`로 보낸다.
- 목록은 구매자 목록과 화면의 뼈대를 함께 쓰고, 등록과 상세는 상품 폼을 함께 쓴다.
- 관리자 코드는 `admin` 폴더에 모으고 `AdminRoute` 안쪽에서 내려받는다.

## 기술 맥락

- **스택**: 이 저장소의 규칙 문서를 따른다.
- **새 의존성**: 없음
- **성능·제약**: 구매자가 받는 파일에 관리자 화면의 코드가 들지 않는다
- **규모·범위**: 해당 없음
- **미해결 기술 선택**: 없음

## 원칙 점검

- **위험영역 점검**: 라우트 가드(관리자)와 서버 상태값 해석(판매 상태, 오류 코드)에 닿는다. `spec.md`에 미확정 마커가 없다. 가드의 판정은 바꾸지 않는다.
- **참조 규약 위반 여부**
  - `code-structure.md`: 화면은 hook으로만 상품을 받는다. `src/api/`·`src/hooks/`에서 `window`·`document`를 쓰지 않는다.
  - `spec-constitution.md`: 결제에 넘기는 금액과 닿지 않는다. 상품의 가격은 운영자가 적은 값을 보내고 화면에는 서버가 준 값을 보인다.
  - `common-handling.md`: 등록의 결과를 모를 때 버튼을 다시 여는 것과, 화면을 떠나면 저장·삭제를 다시 보내지 않는 것이 다르다. 공통 처리는 멈춘 탭을 다루지 않아, 누른 지 1분이 지나면 보내지 않는 규칙을 더했다. 아래 '복잡도·예외 기록'에 적는다.
- **트랜잭션 경계 점검**: 해당 없음
- **시나리오 충족 점검**: `verification.md`의 시나리오를 적은 방법으로 확인할 수 있다. jsdom에는 `showModal()`이 없어 테스트 준비 파일에 창을 여닫는 대역을 두고, 초점과 Esc, 어두워지는 뒤는 브라우저에서 본다.

## 구조 결정

| 위치 | 생기거나 바뀌는 것 |
| --- | --- |
| `src/api/admin/products.ts` (새) | 계약의 타입, 요청 다섯, 응답 검사, 실패 분류 |
| `src/api/products.ts` | 상품 하나의 검사와 검색어가 거부된 이유를 읽는 함수를 내보낸다 |
| `src/api/memberRequest.ts` | `toError`에 거절 응답의 `data`도 넘긴다 |
| `src/hooks/admin/useAdminProducts.ts` (새) | 조회 hook 둘, 변경 hook 셋, 목록을 새로 조회하는 hook 하나 |
| `src/hooks/useMountedRef.ts` (새) | 화면이 떠 있는지 보는 hook. `useOrders.ts`에 있던 것을 옮겨 두 곳이 함께 쓴다 |
| `src/components/product/ProductListView.tsx` (새) | 구매자 목록에서 제목·수·검색·정렬·상태별 안내·페이지 이동을 꺼낸 것. 목록 주소와 상품을 그리는 방법을 받는다 |
| `src/components/product/productList.ts` | `productListPath`·`listPathOf`가 목록 주소를 받는다. 주지 않으면 지금처럼 `/`다 |
| `src/pages/products/ProductListPage.tsx` | `ProductListView`를 쓴다. 보이는 것과 동작은 바뀌지 않는다 |
| `src/components/ui/` | `Textarea`, `Select`, `ConfirmDialog`를 더한다 |
| `src/components/admin/` (새) | 상품 폼, 판매 상태 표시, 결과를 모른다는 안내, 화면을 떠난 뒤의 알림, 관리자 주소 |
| `src/pages/admin/` | 목록 화면을 채우고 등록·상세 화면을 더한다. 내려받을 파일의 입구(`index.ts`)를 둔다. `AdminStocksPage.tsx`는 고치지 않는다 |
| `src/router/` | 관리자 화면을 `React.lazy`로 가져오고, 내려받는 동안과 실패했을 때의 화면을 둔다 |
| `src/components/layout/Header.tsx` | 운영자에게만 "상품 관리"를 보인다 |
| `src/test/` | 관리자 상품의 가짜 응답, `showModal()`·`close()`의 대역 |

- 관리자 화면 넷은 파일 하나로 내려받는다. 화면마다 나누면 상품을 고치러 가다가 내려받기에 실패할 수 있다.
- 내려받기는 `AdminRoute` 안쪽의 `React.lazy`로 한다. 라우터의 `lazy`는 가드가 판정하기 전에 내려받는다.
- 내려받기 실패만 다른 오류와 구분되는 종류로 던지고, 관리자 화면의 다른 오류는 지금처럼 `ErrorPage`가 받는다.
- 머리글은 관리자 폴더를 가져오지 않고 주소를 글자로 적는다.

Root Sync에서 고칠 루트 문서는 `docs/architecture.md`(폴더 구조, 상태 관리, 라우팅, 다시 부르는 방법을 따로 정한 hook)와 `docs/conventions/code-structure.md`(관리자 코드를 모으는 규칙, 데모 단계의 비어 있는 관리자 화면)다.

## 설계 문서 구성

- [x] `screens.md`
- [x] `data-layer.md`
- [ ] `adr.md`: 되돌리면 사고가 나는 새 결정이 없다. 회원 요청, 회원을 넣은 query key, 조회 결과를 남기지 않는 것은 이미 있는 ADR을 따른다

## Phase 구성

통합 지점이 하나라 나누지 않는다.

- **`1-main`**: 관리자 상품 요청과 hook, 목록·등록·상세 화면, 나눠 내려받기, 머리글. 이 phase 끝에 "운영자가 판매 중지까지 포함한 상품을 찾아 등록·수정·삭제하고, 실패하거나 결과를 모를 때 맞는 안내를 보며, 구매자 화면은 그대로다"가 검증된다.

## 복잡도·예외 기록

- 등록의 결과를 모를 때 등록 버튼을 다시 연다. 공통 처리는 다시 보내도 된다고 정하지 않은 요청의 버튼을 다시 열지 않는다. 그래도 여는 것은 사용자가 정했다. 상품이 둘 생겨도 돈이 나가지 않고 하나를 삭제하면 되지만, 버튼을 막으면 적은 값을 다시 적어야 한다.
- 처리하는 동안 화면을 떠나면 저장·삭제의 남은 다시 보내기를 하지 않는다. 떠난 뒤에는 같은 상품을 다시 열어 고칠 수 있어, 옛 값을 다시 보내면 새 값을 덮는다. 사용자가 정했다.
- 구매자 목록 화면을 고친다. 검색·정렬·나눠 보기가 같아야 하는 두 화면이 따로 바뀌지 않게 하려는 것이다.
