# Step 3 — admin-stock-view

> **헤더 문자열을 바꾸지 마라.** `## Acceptance Criteria`는 검증 스크립트가 정확히 이 문자열로 찾고,
> 코드블록은 ` ```bash ` 또는 ` ```sh `만 인정한다. 어긋나면 AC가 0개로 읽혀 검증이 실패로 처리된다.

## 목표

관리자 상세에서 재고 수량과 재고 변경 이력을 본다. 비어 있던 `/admin/stocks`를 없앤다.

## 관련 문서

> 구현 전에 **읽을** 문서. 확인할 대상은 아래 `## 검증 대상`에 적는다. `<S>`는 `docs/spec-harness/implementations/F05-v4.2-admin-stock`다.

- `<S>/common-handling-checks.md` — **먼저 읽는다.** 공통 처리를 따를 때마다 여기 적는다
- `docs/conventions/common-handling.md` — '유형', '코드를 쓰다 만난 예외'
- `docs/conventions/code-structure.md` — 상태 관리, API 호출, 플랫폼 독립 레이어, 관리자 코드, 테스트
- `<S>/verification.md` — 아래 검증 대상의 시나리오 전문과 확인 방법
- `<S>/spec.md` — '정상 흐름' 1, 5, 6, P-FR-005, P-FR-012 ~ P-FR-016, '공통 처리로 정한 상황', 'Edge Cases'
- `<S>/plan.md` — '구조 결정'
- `<S>/screens.md` — '관리자 상세에서 바뀌는 것', '재고 수량', '이력'
- `<S>/data-layer.md` — 'hook', '재고 영역의 상태'
- `src/hooks/admin/useAdminStock.ts`, `src/api/admin/stocks.ts` — 앞 step의 결과
- `src/pages/admin/AdminProductDetailPage.tsx`와 그 테스트, `src/components/admin/`, `src/components/product/Pagination.tsx` — 고치거나 다시 쓸 화면
- `src/test/adminProducts.ts`, `src/test/app.tsx`, `src/test/tab.ts`, `src/test/history.ts` — 가짜 서버와 앱의 실제 경로로 여는 방식
- `src/router/index.tsx`, `src/router/AdminLoading.test.tsx`, `src/router/guards/guards.test.tsx` — 지울 경로가 쓰이는 곳

## 검증 대상

> 이 step이 확인하는 시나리오. 괄호에 그 시나리오가 나온 요구사항·완료 기준을 적는다.

- F05-SCN-001 받은 재고가 보이고 `soldOut`이 `true`일 때만 "품절로 보임"이 보인다 (F05-FR-001, F05-FR-008, F05-SC-001)
- F05-SCN-008 일곱 사유의 줄이 보인다 (F05-FR-006, F05-FR-007, F05-SC-002)
- F05-SCN-009 운영자, 메모, 전체 이력 수가 보이고, 이력은 페이지로 나눠 본다. 이력이 없으면 없다고 보인다 (F05-FR-007, F05-SC-002)
- F05-SCN-010 받은 순서를 바꾸지 않는다 (F05-FR-007)
- F05-SCN-016 로그인하지 않았거나 운영자가 아니면 재고 요청을 보내지 않고, 조회가 `FORBIDDEN`을 받으면 권한이 없다는 화면이 보인다 (F05-FR-012, F05-SC-005)
- F05-SCN-021 재고·이력 조회가 `PRODUCT_NOT_FOUND`를 받으면 안내와 "목록으로"가 보인다 (F05-FR-008)
- P-SCN-006 조회가 계약 밖의 응답을 받으면 다시 부르지 않고 불러오지 못했다고 보인다 (P-FR-007, P-FR-016)
- P-SCN-011 상품 저장에 성공하면 재고를 새로 조회한다. 제목 옆의 "품절로 보임"은 상품과 재고 가운데 나중에 받은 값을, 재고 영역의 "품절로 보임"은 재고의 값을 따른다 (P-FR-012)
- P-SCN-012 재고·이력 조회가 응답 없음이나 서버 오류로 끝나면 3초 간격으로 3번 다시 부르고, 끝내 실패하면 그 자리에만 보이며 상품 정보는 고쳐 저장할 수 있다. "다시 불러오기"를 누르면 새로 조회한다. 한 번도 받지 못한 이력 페이지를 다시 불러오는 동안에도 앞 페이지의 줄과 전체 이력 수 없이 스피너만 보인다 (P-FR-013, P-FR-016)
- P-SCN-013 재고를 받은 뒤의 조회가 실패하면 옛 수량이 보이지 않고, 다시 불러오는 동안에는 스피너만 보인다 (P-FR-016)
- P-SCN-015 이력의 페이지를 넘겨도 주소, 방문 기록, 상품 정보에 적던 값이 그대로다 (P-FR-014)
- P-SCN-016 탭으로 돌아오면 재고와 이력을 새로 조회하고 상품 정보에 적던 값은 남는다 (P-FR-016)
- P-SCN-017 `/admin/stocks`를 열면 없는 페이지라는 화면이 보인다 (정상 흐름 6)
- P-SCN-018 구매자가 받는 파일에 재고 화면의 코드가 들지 않는다 (P-FR-015)

## 구현 지시

> 인터페이스와 핵심 제약 위주로 적고 내부 구현은 고정하지 않는다.

1. `src/test/adminStocks.ts`에 가짜 재고 서버를 만든다. 재고와 이력을 갖고 두 조회에 답한다. 정한 오류로 답하거나 늦게 답하게 할 수 있고, 늦은 답에는 요청이 온 때의 값을 싣는다. `soldOut`이 상품과 어긋나지 않게 `src/test/adminProducts.ts`와 재고·판매 상태를 함께 쓴다. 늘리기·줄이기는 다음 step이 더한다.
2. 위 검증 대상을 `src/pages/admin/AdminProductStock.test.tsx`에 테스트로 먼저 옮긴다. 앱의 실제 경로로 관리자 상세를 연다.
3. `src/components/product/Pagination.tsx`의 번호 계산과 버튼 모양을 `pageNumbers.ts`로 옮겨 함께 쓰고, `StockHistoryPagination.tsx`를 버튼으로 만든다.
4. `useStockSection.ts`를 관리자 상세가 부르고, `StockSection.tsx`가 저장·삭제 버튼 아래에 재고 수량과 이력을 놓는다. 이 step에서는 재고를 바꾸는 폼을 두지 않는다.
5. 상품 저장에 성공하면 `useRefreshAdminStock`으로 재고를 새로 조회한다. 제목 옆의 "품절로 보임"은 상품과 재고 가운데 나중에 받은 값을 쓴다.
6. `AdminStocksPage.tsx`와 그 export, `/admin/stocks` 경로를 지우고, `src/router/AdminLoading.test.tsx`와 `src/router/guards/guards.test.tsx`에서 이 주소만 보던 테스트와 항목을 지운다. 이미 있는 관리자 상세의 테스트에는 가짜 재고 서버를 켜고, "품절로 보임"이 두 곳에 생겨 하나를 찾지 못하는 테스트만, 찾는 범위를 제목 옆으로 좁힌다.
7. 설계에 없는 예외를 만나면 `docs/conventions/common-handling.md`의 '코드를 쓰다 만난 예외' 표 순서대로 처리한다. `blocked`로 멈출지는 그 표가 정하고, 공통 처리를 따른 것만 그때마다 `common-handling-checks.md`에 적는다(P-FR-017).

## 주의사항

- 하지 마라: 재고 조회의 `failed`나 `other`로 화면 전체를 바꾸기. 이유: 적던 상품 정보가 사라진다. 화면 전체를 바꾸는 것은 `notFound`와 `forbidden`뿐이다.
- 하지 마라: 마지막 조회가 실패했는데 옛 수량이나 옛 줄을 보이기. 이유: 방금 한 변경이 반영되지 않은 것처럼 보인다. 받은 값이 없는 이력 페이지를 다시 조회하면 TanStack Query가 `placeholderData`를 다시 보이므로 그것도 막는다.
- 하지 마라: `src/components/product/`에 재고용 코드를 두기. 이유: 구매자가 받는 파일에 든다. 함께 쓰는 번호 계산과 모양만 둔다.
- 하지 마라: 상품 목록의 페이지 이동 모양과 동작을 바꾸기. 이유: 옮기기만 하는 일이다.
- 하지 마라: 테스트 이름·주석에 spec·ADR 내부 ID(`F05-…`, `P-FR-…`, `P-SCN-…`)를 쓰기. 이유: spec은 작업 뒤 `_archive`로 옮겨져 코드에서 뜻을 잃는다.
- 하지 마라: `src/api/`, `src/hooks/`, `src/store/`에서 `window`·`document`·`navigator`를 쓰기. 이유: 이 폴더들은 React Native에서 다시 쓴다.
- 하지 마라: `<S>/upstream/`, `docs/architecture.md`, `docs/conventions/`, `docs/adr/`를 고치기. 이유: 가져온 기능 spec은 읽기만 하고, 루트 문서는 모든 step이 끝난 뒤 한 번에 고친다.
- 하지 마라: 관리자 상품의 목록·등록·수정·삭제 동작을 바꾸기. 이유: 이번 작업의 범위가 아니다. 이 동작을 보는 이미 있는 테스트의 기대값도 그대로 둔다.
- 하지 마라: 개발 서버나 백엔드 서버를 띄우거나 실제 서버로 요청을 보내기. 이유: 사용자의 로컬 데이터가 바뀐다. 브라우저 확인은 메인 에이전트가 한다.

## Acceptance Criteria

```bash
npm test -- src/pages/admin src/router src/components/product src/pages/products
test -f src/pages/admin/AdminProductStock.test.tsx
test ! -e src/pages/admin/AdminStocksPage.tsx
# expect: 1
grep -rn 'AdminStocksPage' src
npm test
npm run lint
npm run build
git diff --quiet "$(git merge-base develop HEAD)" -- docs/architecture.md docs/conventions docs/adr
# expect: 1
grep -rnE '\b(window|document|navigator)\b' src/api src/hooks src/store --include='*.ts' --exclude='*.test.ts'
# expect: 1
grep -rnE 'F05-|P-FR-|P-SCN-' src
# expect: 1
grep -rnE "(from |import\()'[^']*/admin(/|')" src --include='*.ts' --include='*.tsx' --exclude='*.test.ts' --exclude='*.test.tsx' --exclude-dir=admin --exclude-dir=test | grep -v '^src/router/index.tsx:'
```
