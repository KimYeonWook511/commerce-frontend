# Step 4 — admin-product-list

> **헤더 문자열을 바꾸지 마라.** `## Acceptance Criteria`는 검증 스크립트가 정확히 이 문자열로 찾고,
> 코드블록은 ` ```bash ` 또는 ` ```sh `만 인정한다. 어긋나면 AC가 0개로 읽혀 검증이 실패로 처리된다.

## 목표

운영자가 머리글에서 관리자 목록으로 가 판매 중지까지 포함한 상품을 검색·정렬하고 나눠 본다.

## 관련 문서

> 구현 전에 **읽을** 문서. 확인할 대상은 아래 `## 검증 대상`에 적는다. `<S>`는 `docs/spec-harness/implementations/F04-v5-admin-products`다.

- `<S>/common-handling-checks.md` — **먼저 읽는다.** 공통 처리를 따를 때마다 여기 적는다
- `docs/conventions/common-handling.md` — '유형', '코드를 쓰다 만난 예외'
- `docs/conventions/code-structure.md` — 상태 관리, API 호출, 플랫폼 독립 레이어, 테스트
- `<S>/verification.md` — 아래 검증 대상의 시나리오 전문과 확인 방법
- `<S>/spec.md` — '정상 흐름' 1 ~ 3, P-FR-003, '공통 처리로 정한 상황'
- `<S>/screens.md` — '화면 흐름', '머리글', '관리자 목록', '계약 오류 → 화면 반응'
- `src/components/product/ProductListView.tsx`, `src/components/product/productList.ts`, `src/hooks/admin/useAdminProducts.ts`, `src/test/adminProducts.ts` — 앞 step의 결과
- `src/components/layout/Header.tsx`, `src/components/layout/Header.test.tsx`, `src/router/guards/guards.test.tsx`, `src/router/index.tsx`
- `src/pages/products/ProductListPage.test.tsx` — 목록 화면을 확인하는 방식

## 검증 대상

> 이 step이 확인하는 시나리오. 괄호에 그 시나리오가 나온 요구사항·완료 기준을 적는다.

- F04-SCN-003, F04-SCN-004 적은 검색어를 기호까지 그대로 보낸다 (F04-FR-002, F04-SC-003)
- F04-SCN-005 검색어를 비우거나 공백만 적으면 검색어 없이 조회한다 (F04-FR-002)
- F04-SCN-006 고른 정렬의 계약 값을 보내고, 고르지 않으면 보내지 않으며, 받은 순서대로 보인다 (F04-FR-003)
- F04-SCN-007 전체 상품 수와 받은 페이지 수만큼의 페이지를 보이고, 검색 결과가 없는 것과 상품이 없는 것을 다르게 보인다 (F04-FR-004)
- F04-SCN-008 페이지를 넘겨도 검색어와 정렬을 함께 보낸다 (F04-FR-004)
- F04-SCN-015, F04-SCN-016 판매 중인데 품절로 보이는 상품에 둘을 함께 보인다 (F04-FR-011, F04-FR-012)
- F04-SCN-022, F04-SCN-024 세 판매 상태의 상품이 모두 보이고 상태가 구분된다 (F04-FR-011, F04-SC-003)
- F04-SCN-026 로그인하지 않았거나 운영자가 아니면 요청을 보내지 않는다. 목록 조회가 `FORBIDDEN`을 받으면 권한 없음 화면을 보인다 (F04-FR-013)
- F04-SCN-029, P-SCN-004 거부된 주소와 상품이 없는 페이지의 안내와 링크가 관리자 목록으로 간다 (P-FR-011)
- F04-SCN-031 검색어가 거부된 이유가 검색 칸 아래에 보이고 적은 검색어가 남는다 (F04-FR-002)
- P-SCN-001 머리글의 "상품 관리"가 운영자에게만 보인다 (F04-FR-013)
- P-SCN-003 새로고침과 뒤로 가기, 앞으로 가기에도 같은 조건으로 조회한다 (P-FR-003)
- P-SCN-005 목록 조회가 끝내 실패하면 안내와 "다시 불러오기"가 보이고 검색과 정렬을 쓸 수 있다 (P-FR-010, P-FR-011)
- P-SCN-013 로그인이 끝나면 로그인 화면으로 가고, 로그인하면 보던 관리자 목록으로 돌아온다 (P-FR-004, P-FR-011)
- P-SCN-014 목록이 계약 밖의 응답을 받으면 오류 화면을 보인다 (P-FR-005, P-FR-011)

## 구현 지시

> 인터페이스와 핵심 제약 위주로 적고 내부 구현은 고정하지 않는다.

1. 위 검증 대상을 `src/pages/admin/AdminProductsPage.test.tsx`와 `src/components/layout/Header.test.tsx`에 테스트로 먼저 옮긴다. 로그인과 가드를 지나는 것은 앱의 실제 경로로 연다.
2. `src/components/admin/`에 관리자 화면의 주소와, 판매 상태를 보이는 부품을 둔다. 판매 상태의 문구는 `screens.md`의 표대로다. 다음 step의 상세도 같은 부품을 쓴다.
3. `AdminProductsPage`를 채운다. `ProductListView`에 관리자 목록의 주소와 한 줄짜리 상품을 넘기고, 상품과 "상품 등록" 링크에는 지금 주소의 `?` 뒤를 `listSearch`로 싣는다. `forbidden`이면 `ForbiddenPage`, `other`면 `ErrorPage`를 그린다.
4. `Header`의 넓은 화면 메뉴와 좁은 화면 계정 메뉴에서 "주문내역" 앞에 "상품 관리"를 둔다. 주소는 글자로 적는다.
5. `guards.test.tsx`에서 빈 화면의 문구를 보던 단언을 새 화면에 맞게 바꾸고, 관리자 목록을 여는 테스트에 `src/test/adminProducts.ts`의 목록 응답을 더한다. 다른 단언은 바꾸지 않는다.
6. 설계에 없는 예외를 만나면 `docs/conventions/common-handling.md`의 '코드를 쓰다 만난 예외' 표 순서대로 처리한다. `blocked`로 멈출지는 그 표가 정하고, 공통 처리를 따른 것만 그때마다 `common-handling-checks.md`에 적는다.

## 주의사항

- 하지 마라: 재고 화면이나 아직 없는 화면으로 가는 링크를 머리글에 두기. 이유: 재고 화면은 비어 있다.
- 하지 마라: 관리자 폴더의 것을 `Header`에서 가져오기. 이유: 구매자가 받는 파일에 관리자 코드가 들어간다.
- 하지 마라: `soldOut`을 판매 상태로 바꿔 읽기. 이유: 판매 상태는 운영자가 고른 값이고 `soldOut`은 재고까지 본 결과다.
- 하지 마라: 테스트 이름·주석에 spec·ADR 내부 ID(`F04-…`, `P-FR-…`, `P-SCN-…`)를 쓰기. 이유: spec은 작업 뒤 `_archive`로 옮겨져 코드에서 뜻을 잃는다.
- 하지 마라: `src/api/`, `src/hooks/`, `src/store/`에서 `window`·`document`·`navigator`를 쓰기. 이유: 이 폴더들은 React Native에서 다시 쓴다.
- 하지 마라: `src/pages/admin/AdminStocksPage.tsx`, `<S>/upstream/`, `docs/architecture.md`, `docs/conventions/`, `docs/adr/`를 고치기. 이유: 재고 화면은 다른 작업이 맡고, 가져온 기능 spec은 읽기만 하며, 루트 문서는 모든 step이 끝난 뒤 한 번에 고친다.
- 하지 마라: 개발 서버나 백엔드 서버를 띄우거나 실제 서버로 요청을 보내기. 이유: 사용자의 로컬 데이터가 바뀐다. 브라우저 확인은 메인 에이전트가 한다.

## Acceptance Criteria

```bash
npm test -- src/pages/admin/AdminProductsPage.test.tsx src/components/layout/Header.test.tsx src/router/guards/guards.test.tsx src/pages/products
test -f src/pages/admin/AdminProductsPage.test.tsx
# expect: 1
grep -rn '구현 예정' src/pages/admin/AdminProductsPage.tsx
npm test
npm run lint
npm run build
git diff --quiet "$(git merge-base develop HEAD)" -- src/pages/admin/AdminStocksPage.tsx docs/architecture.md docs/conventions docs/adr
# expect: 1
grep -rnE '\b(window|document|navigator)\b' src/api src/hooks src/store --include='*.ts' --exclude='*.test.ts'
# expect: 1
grep -rnE 'F04-|P-FR-|P-SCN-' src
# expect: 1
grep -rnE "(from |import\()'[^']*/admin(/|')" src --include='*.ts' --include='*.tsx' --exclude='*.test.ts' --exclude='*.test.tsx' --exclude-dir=admin --exclude-dir=test | grep -v '^src/router/index.tsx:'
```
