# Step 2 — product-list

> **헤더 문자열을 바꾸지 마라.** `## Acceptance Criteria`는 검증 스크립트가 정확히 이 문자열로 찾고,
> 코드블록은 ` ```bash ` 또는 ` ```sh `만 인정한다. 어긋나면 AC가 0개로 읽혀 검증이 실패로 처리된다.

## 목표

상품 목록이 서버의 상품을 검색·정렬·페이지로 보인다. 조건은 주소에 담기고, 품절 표시와 상태마다의 안내가 보인다. 상세와 주문서는 아직 mock 상품 그대로다.

## 관련 문서

> 구현 전에 **읽을** 문서. 확인할 대상은 아래 `## 검증 대상`에 적는다.

- `docs/spec-harness/implementations/F04-v5-product-api/common-handling-checks.md` — **먼저 읽는다.** 공통 처리를 따를 때마다 여기 적는다
- `docs/conventions/common-handling.md` — '유형', '코드를 쓰다 만난 예외'
- `docs/conventions/code-structure.md` — 상태 관리, API 호출, 데모 단계, 플랫폼 독립 레이어, 테스트
- `docs/spec-harness/implementations/F04-v5-product-api/verification.md` — 아래 검증 대상의 시나리오 전문과 확인 방법
- `docs/spec-harness/implementations/F04-v5-product-api/spec.md` — '정상 흐름' 1~5·8, P-FR-003, P-FR-006, P-FR-007, '공통 처리로 정한 상황', Edge Cases
- `docs/spec-harness/implementations/F04-v5-product-api/screens.md` — '목록의 조건과 돌아갈 목록', '상품 목록', '대표 사진', '계약 오류 → 화면 반응'
- `docs/spec-harness/implementations/F04-v5-product-api/data-layer.md` — '실패 분류', 'hook', '캐시 · 오프라인'
- `src/api/products.ts` — 앞 step이 만든 것
- `src/hooks/useProducts.ts`, `src/hooks/useCart.ts`, `src/queryClient.ts`, `src/logError.ts` — query를 만들고 `other`를 남기는 방식
- `src/pages/products/ProductListPage.tsx`, `src/components/layout/Header.tsx`, `src/components/ui/`
- `src/pages/orders/OrdersPage.tsx` — 불러오는 중과 "다시 불러오기"의 모양
- `src/pages/auth/LoginPage.tsx` — React Hook Form을 쓰고 칸 아래에 이유를 보이는 방식
- `src/test/authServer.ts`, `src/test/app.tsx`, `src/test/render.tsx` — 테스트 도우미

## 검증 대상

> 이 step이 확인하는 시나리오. 괄호에 그 시나리오가 나온 요구사항·완료 기준을 적는다.

- F04-SCN-002 로그인하지 않아도 사진·상품 이름·가격이 보이고 사진이 없는 상품도 보인다 (F04-FR-001, F04-SC-001)
- F04-SCN-005 검색어를 비우거나 공백만 적으면 검색어 없이 조회한다 (F04-FR-002)
- F04-SCN-006 고른 정렬의 계약 값을 보내고, 고르지 않으면 보내지 않으며, 받은 순서대로 보인다 (F04-FR-003, F04-SC-001)
- F04-SCN-029 잘못된 정렬과 페이지의 거부를 화면에 보인다 (F04-FR-003, F04-FR-004)
- F04-SCN-007 전체 상품 수와 받은 페이지 수만큼의 페이지를 보이고, 빈 결과를 보인다 (F04-FR-004, F04-SC-001)
- F04-SCN-008 페이지를 넘겨도 검색어와 정렬을 함께 보낸다 (F04-FR-002, F04-FR-003, F04-FR-004, F04-SC-001)
- 페이지를 옮기면 화면이 맨 위부터 보인다 (F04-FR-004)
- F04-SCN-013, F04-SCN-015, F04-SCN-016 목록의 품절 표시가 `soldOut`을 따른다 (F04-FR-006, F04-SC-002)
- F04-SCN-014 목록에 품절 표시가 있고 눌러서 상세로 갈 수 있다 (F04-FR-006, F04-SC-002)
- F04-SCN-017 hook: 목록을 다시 열면 새로 조회한다 (F04-FR-007, F04-SC-005)
- F04-SCN-031 검색 칸 아래에 이유가 보이고 적은 검색어가 남는다 (F04-FR-002)
- P-SCN-001 목록 쪽: 상품 링크가 지금 조건을 `listSearch`로 싣고, 상세에서 뒤로 가면 같은 조건의 목록이 보인다. "목록으로"는 다음 step에서 확인한다 (P-FR-003)
- P-SCN-002 새로고침, 뒤로 가기, 앞으로 가기에 조건과 검색 칸·정렬이 맞고 로딩이 끝난다 (P-FR-003)
- P-SCN-003 검색하거나 정렬을 바꾸면 1페이지로 가고 나머지 조건은 남는다 (F04-FR-002, F04-FR-003)
- P-SCN-004 앞 조건의 응답이 늦게 와도 마지막으로 고른 조건의 상품만 보인다 (P-FR-003)
- P-SCN-005 주소 거부, 빈 페이지, 잘못된 정렬 주소에서의 검색 (P-FR-010)
- P-SCN-006 목록: 3초 간격으로 3번 다시 부른 뒤 안내와 "다시 불러오기"가 보이고, 누르거나 같은 검색어로 다시 검색하면 불러오는 중부터 새로 조회한다. 오프라인이어도 같다 (P-FR-008, P-FR-010)
- 탭으로 돌아와 저절로 다시 조회하는 동안 보던 상품이 남고, 그 조회가 끝내 실패하면 실패 안내로 바뀐다. 응답을 늦춰 둔 동안의 화면도 확인한다 (P-FR-010)
- P-SCN-007 목록: 로그인 확인이 늦거나 재발급이 실패해도 상품이 보인다 (P-FR-004)
- P-SCN-008 목록: 계약 밖 응답이면 다시 부르지 않고 console에 남으며, 머리글·검색 칸·정렬이 남고 상품 자리에 오류 안내가 보인다. 다른 조건으로 검색할 수 있다 (P-FR-005, P-FR-010)
- P-SCN-009 목록: 사진이 없거나 불러오지 못한 상품에 빈 사진 표시가 보이고 누를 수 있다 (P-FR-006)

## 구현 지시

> 인터페이스와 핵심 제약 위주로 적고 내부 구현은 고정하지 않는다.

1. 위 검증 대상을 `src/pages/products/ProductListPage.test.tsx`, `src/components/product/ProductImage.test.tsx`, `src/hooks/useProducts.test.ts`에 테스트로 먼저 옮긴다. 주소·방문 기록·머리글이 걸린 것은 `src/test/app.tsx`의 `openApp`으로 실제 경로를 그려 확인한다. 응답을 늦추거나 조건마다 다르게 답해야 하면 가짜 서버의 handler가 받은 요청을 볼 수 있게 넓혀도 된다.
2. `src/hooks/useProducts.ts`의 `useProducts(conditions)`를 서버 조회로 바꾸고 `failure`와 `reload`를 돌려주게 한다. query key, 재시도, `networkMode`, `other`를 남기는 것은 `data-layer.md`의 'hook'을 따른다. 재시도 규칙, `networkMode`, `other`를 남기는 부분은 다음 step의 상세 조회도 함께 쓴다. mock 목록을 거르고 정렬하던 코드는 지운다.
3. `src/components/product/`에 `ProductImage`, `ProductSearchForm`, `Pagination`과, 목록 주소와 `listSearch`를 다루는 `productList.ts`를 만든다. 검색 칸은 React Hook Form으로 다루고, 주소의 검색어가 바뀌면 칸도 바뀐다.
4. `ProductListPage.tsx`를 `screens.md`의 '상품 목록' 상태 표대로 다시 만든다. 검색 칸과 정렬은 어느 상태에서나 남는다. 받은 값이 남아 있어도 `failure`가 있으면 실패를 먼저 보인다.
5. 목록의 카테고리 탭과 표시, `Header.tsx`의 카테고리 메뉴를 지운다.
6. 앱의 실제 경로를 그리는 기존 테스트(`src/components/auth/`, `src/components/layout/`, `src/pages/auth/`, `src/router/`)는 이제 목록을 열 때 상품 요청을 보낸다. 가짜 서버가 답하게 한다. 기존 단언은 목록 제목이나 카테고리에 기댄 것만 새 화면에 맞추고 나머지는 바꾸지 않는다.
7. 설계에 없는 예외를 만나면 `docs/conventions/common-handling.md`의 '코드를 쓰다 만난 예외' 표 순서대로 처리한다. `blocked`로 멈출지는 그 표가 정하고, 공통 처리를 따른 것만 그때마다 `common-handling-checks.md`에 적는다.

## 주의사항

- 하지 마라: `placeholderData`로 앞 조건의 상품을 남기기. 이유: 앞 조건의 상품이 새 조건의 결과처럼 보인다.
- 하지 마라: 목록의 오류를 `ErrorPage`로 넘기기. 이유: 그 화면의 홈 링크가 이 목록이라 같은 오류로 돌아온다.
- 하지 마라: 주소의 잘못된 페이지나 정렬을 몰래 바꿔 보내기. 이유: 서버의 거부를 받아 주소가 잘못됐다고 알리기로 정했다. 검색할 때 잘못된 정렬을 버리는 것만 예외다.
- 하지 마라: 페이지 수를 상품 수로 셈하거나 재고로 품절을 판단하기. 이유: 둘 다 서버가 정한 `totalPages`와 `soldOut`을 쓴다.
- 하지 마라: `useProduct`와 `useProductsByIds`의 동작을 바꾸기. 이유: 상세와 주문서는 뒤의 step이 바꾼다.
- 하지 마라: `src/`의 새 테스트에 `category`나 '카테고리'를 쓰기. 이유: 마지막 step이 `src/` 전체에서 이 말이 없어졌는지 검색한다.
- 하지 마라: `src/api/`, `src/hooks/`, `src/store/`, `src/mocks/`에서 `window`·`document`·`navigator`를 쓰기. 이유: 이 폴더들은 React Native에서 다시 쓴다.
- 하지 마라: 테스트 이름·주석에 spec·ADR 내부 ID(`F04-…`, `P-FR-…`, `P-SCN-…`)를 쓰기. 이유: spec은 작업 뒤 `_archive`로 옮겨져 코드에서 뜻을 잃는다.
- 하지 마라: `docs/spec-harness/implementations/F04-v5-product-api/upstream/`을 고치기. 이유: 가져온 기능 spec은 읽기만 한다.
- 하지 마라: `docs/architecture.md`, `docs/conventions/`, `docs/adr/`를 고치기. 이유: 루트 문서는 모든 step이 끝난 뒤 한 번에 고친다.
- 하지 마라: 개발 서버나 백엔드 서버를 띄우거나 실제 서버로 요청을 보내기. 이유: 사용자의 로컬 데이터가 바뀐다. 브라우저 확인은 메인 에이전트가 한다.

## Acceptance Criteria

```bash
npm test -- src/pages/products/ProductListPage.test.tsx src/components/product src/hooks/useProducts.test.ts
npm test
npm run build
npm run lint
test -f src/pages/products/ProductListPage.test.tsx
test -f src/components/product/ProductImage.test.tsx
# expect: 1
grep -rniE "categor|카테고리" src/components src/pages/products/ProductListPage.tsx
# expect: 1
grep -rn "placeholderData" src/hooks/useProducts.ts
# expect: 1
grep -rnE "from 'react-router-dom'" src/hooks/useProducts.ts
git diff --quiet "$(git merge-base develop HEAD)" -- src/mocks/cart.ts src/mocks/orders.ts src/mocks/payments.ts
# expect: 1
grep -rnE "from '.*/mocks/" src/pages src/components --include='*.tsx' --include='*.ts' --exclude='*.test.tsx' --exclude='*.test.ts'
# expect: 1
grep -rnE '\b(window|document|navigator)\b' src/api src/hooks src/store src/mocks --include='*.ts' --exclude='*.test.ts'
# expect: 1
grep -rnE 'F04-|P-FR-|P-SCN-' src
```
