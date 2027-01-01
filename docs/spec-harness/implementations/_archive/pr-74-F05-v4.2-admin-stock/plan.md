# Plan: F05-v4.2-admin-stock

- 상태: 확정

## Summary

- 관리자 상세의 상품 정보 아래에 재고 영역을 둔다. 재고 조회, 늘리기, 줄이기, 이력 조회를 서버의 관리자 재고 API에 `requestAsMember`로 보낸다.
- 재고 멱등 키는 변경의 내용마다 화면의 메모리에 기억한다. 저절로 다시 보내지 않는다.
- 비어 있던 `/admin/stocks`와 그 화면을 없앤다.

## 기술 맥락

- **스택**: 이 저장소의 규칙 문서를 따른다.
- **새 의존성**: 없음. 재고 멱등 키는 이미 쓰는 `uuid`로 만든다
- **성능·제약**: 구매자가 받는 파일에 재고 화면의 코드가 들지 않는다
- **규모·범위**: 해당 없음
- **미해결 기술 선택**: 없음

## 원칙 점검

- **위험영역 점검**: 서버 상태값 해석(사유, 오류 코드)에 닿고, 가져온 요구의 데이터 모델(재고 멱등)에 닿는다. `spec.md`에 미확정 마커가 없다. 라우트 가드의 판정은 바꾸지 않는다.
- **참조 규약 위반 여부**
  - `code-structure.md`: 화면은 hook으로만 재고를 받는다. `src/api/`·`src/hooks/`에서 `window`·`document`·`localStorage`를 쓰지 않는다. 재고 화면은 mock으로 만들지 않고 바로 서버에 연결한다.
  - `spec-constitution.md`: 결제에 넘기는 금액과 닿지 않는다.
  - `common-handling.md`: 아래 '복잡도·예외 기록'의 셋이 다르다.
- **트랜잭션 경계 점검**: 해당 없음
- **시나리오 충족 점검**: `verification.md`의 시나리오를 적은 방법으로 확인할 수 있다. 확인 창은 이미 있는 `showModal()`의 대역으로 연다.

## 구조 결정

| 위치 | 생기거나 바뀌는 것 |
| --- | --- |
| `src/api/admin/stocks.ts` (새) | 계약의 타입, 요청 넷, 응답 검사, 실패 분류 |
| `src/hooks/admin/useAdminStock.ts` (새) | 재고 조회, 이력 조회, 재고 변경, 새로 조회를 각각 맡는 hook |
| `src/components/admin/useStockSection.ts` (새) | 재고 영역이 쓰는 조회, 이력의 페이지, 보낸 변경의 안내를 모은다. 관리자 상세가 부른다 |
| `src/components/admin/StockSection.tsx` (새) | 재고 수량, 재고를 바꾸는 폼, 안내, 이력을 놓는다 |
| `src/components/admin/StockChangeForm.tsx` (새) | 늘리기·줄이기 폼과 확인 창 |
| `src/components/admin/StockHistoryList.tsx` (새) | 이력 줄과 페이지 이동 |
| `src/components/admin/stockText.ts` (새) | 사유의 이름, 변경을 가리키는 말, 결과의 문구 |
| `src/components/admin/StockHistoryPagination.tsx` (새) | 주소를 바꾸지 않는 버튼식 페이지 이동 |
| `src/components/product/pageNumbers.ts` (새), `src/components/product/Pagination.tsx` | 보일 페이지 번호를 고르는 계산과 버튼의 모양을 `pageNumbers.ts`로 옮겨 상품 목록과 이력이 함께 쓴다. 상품 목록의 모양과 동작은 바뀌지 않는다 |
| `src/pages/admin/AdminProductDetailPage.tsx` | 재고 영역을 놓고, 재고 요청의 찾을 수 없음·권한 없음을 화면 전체에 보인다. 제목 옆의 "품절로 보임"을 나중에 받은 값으로 보인다. 저장에 성공하면 재고를 새로 조회한다 |
| `src/pages/admin/AdminStocksPage.tsx`, `src/pages/admin/index.ts`, `src/router/index.tsx` | 빈 재고 화면과 그 경로를 지운다 |
| `src/test/adminProducts.ts` | 가짜 상품 서버가 재고와 판매 상태를 가짜 재고 서버와 함께 쓴다 |
| `src/test/adminStocks.ts` (새) | 늘리기·줄이기를 반영하고 재고 멱등 키를 계약대로 다루는 가짜 재고 서버 |

- 조회와 안내를 재고 영역이 아니라 관리자 상세가 부르는 hook에 둔다. 재고 요청이 찾을 수 없음을 받으면 화면 전체가 바뀌어 재고 영역이 사라지는데, 그때도 결과를 모르는 변경의 안내를 보여야 한다.
- 이미 있는 관리자 상세의 테스트는 가짜 재고 서버를 켜고, "품절로 보임"이 두 곳이 되어 찾지 못하는 테스트만 찾는 범위를 제목 옆으로 좁힌다. 상품의 동작에 대한 기대값은 바꾸지 않는다. `/admin/stocks`만 보던 테스트와 항목은 지운다.

Root Sync에서 고칠 루트 문서는 `docs/architecture.md`(폴더 구조, 상태 관리, 라우팅, 다시 부르는 방법을 따로 정한 hook)와 `docs/conventions/code-structure.md`(데모 단계의 비어 있는 관리자 재고 화면)다.

## 설계 문서 구성

- [x] `screens.md`
- [x] `data-layer.md`
- [ ] `adr.md`: 되돌리면 사고가 나는 새 결정이 없다. 재고 멱등 키의 수명은 계약이 정했고, 회원 요청과 회원을 넣은 query key, 1분 제한은 이미 있는 ADR을 따른다

## Phase 구성

통합 지점이 하나라 나누지 않는다.

- **`1-main`**: 관리자 재고 요청과 hook, 관리자 상세의 재고 영역, 빈 재고 화면 삭제. 이 phase 끝에 "운영자가 관리자 상세에서 재고를 보고 늘리고 줄이고 이력을 보며, 결과를 모르거나 연달아 눌러도 같은 변경이 한 번만 반영되고, 상품의 저장과 삭제는 그대로다"가 검증된다.

## 복잡도·예외 기록

- 결과를 모르는 늘리기·줄이기를 저절로 다시 보내지 않는다. 계약은 같은 재고 멱등 키로 다시 보내는 것을 받아 주고 공통 처리는 그런 요청을 3번 다시 보낸다. 사용자가 저절로 다시 보내지 않기를 바랐다.
- 답을 기다리는 동안 버튼을 늘 막지는 않는다. 공통 처리는 처리하는 동안 버튼을 막지만, 기능 spec이 답을 받기 전에 수량을 바꿔 누른 것도 반영돼야 한다고 정했다. 내용이 같을 때만 막는다.
- 재고·이력 조회가 계약 밖의 응답을 받아도 오류 화면으로 바꾸지 않는다. 공통 처리는 오류 화면을 보이지만, 그러면 같은 화면에서 적던 상품 정보가 사라진다. 사용자가 재고를 불러오지 못해도 상품 정보는 고칠 수 있게 두기로 했다. 그 자리에 불러오지 못했다고 보이고 console에 남긴다.
