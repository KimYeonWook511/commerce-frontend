# Step 3 — product-list-view

> **헤더 문자열을 바꾸지 마라.** `## Acceptance Criteria`는 검증 스크립트가 정확히 이 문자열로 찾고,
> 코드블록은 ` ```bash ` 또는 ` ```sh `만 인정한다. 어긋나면 AC가 0개로 읽혀 검증이 실패로 처리된다.

## 목표

구매자 목록에서 검색·정렬·나눠 보기·상태별 안내를 `ProductListView`로 꺼낸다. 구매자에게 보이는 것과 동작은 바뀌지 않는다.

## 관련 문서

> 구현 전에 **읽을** 문서. 확인할 대상은 아래 `## 검증 대상`에 적는다. `<S>`는 `docs/spec-harness/implementations/F04-v5-admin-products`다.

- `<S>/common-handling-checks.md` — **먼저 읽는다.** 공통 처리를 따를 때마다 여기 적는다
- `docs/conventions/common-handling.md` — '유형', '코드를 쓰다 만난 예외'
- `docs/conventions/code-structure.md` — 상태 관리, API 호출, 플랫폼 독립 레이어, 테스트
- `<S>/verification.md` — 아래 검증 대상의 시나리오 전문과 확인 방법
- `<S>/plan.md` — '구조 결정'의 `ProductListView`, `productList.ts`, `ProductListPage.tsx`
- `<S>/screens.md` — '관리자 목록'. 이 화면이 다음 step에서 `ProductListView`를 쓴다
- `src/pages/products/ProductListPage.tsx`, `src/pages/products/ProductListPage.test.tsx`, `src/components/product/productList.ts`

## 검증 대상

> 이 step이 확인하는 시나리오. 괄호에 그 시나리오가 나온 요구사항·완료 기준을 적는다.

- 기존 동작 유지: 구매자 목록의 검색·정렬·페이지·안내가 그대로다. 기존 테스트가 확인한다. 다음 step의 관리자 목록이 이 화면을 쓴다 (F04-FR-002, F04-FR-003, F04-FR-004)

## 구현 지시

> 인터페이스와 핵심 제약 위주로 적고 내부 구현은 고정하지 않는다.

1. `src/components/product/ProductListView.tsx`를 만든다. 제목, 전체 상품 수, 검색 칸, 정렬, 상태별 안내, 페이지 이동, 페이지가 바뀔 때 맨 위로 올리는 것을 맡는다. 목록 주소, 제목, 조회 결과(`data`, `failure`, `reload`), 상품들을 그리는 방법을 받는다. 제목 줄에 둘 다른 것(다음 step의 "상품 등록" 링크)도 받는다.
2. `failure`의 타입은 `failed`와 `invalid`를 가르고 나머지는 "문제가 생겨 상품을 보여 주지 못했습니다."로 보인다. 관리자 목록은 `forbidden`과 `other`일 때 `ProductListView` 대신 다른 화면을 그린다.
3. 실패가 있으면 앞서 받은 상품이 있어도 실패를 보이는 지금 순서를 지킨다.
4. `productListPath`와 `listPathOf`가 목록 주소를 선택 인자로 받는다. 주지 않으면 지금처럼 `/`다. `ProductListPage`는 `ProductListView`에 구매자 상품 카드를 넘긴다.
5. 설계에 없는 예외를 만나면 `docs/conventions/common-handling.md`의 '코드를 쓰다 만난 예외' 표 순서대로 처리한다. `blocked`로 멈출지는 그 표가 정하고, 공통 처리를 따른 것만 그때마다 `common-handling-checks.md`에 적는다.

## 주의사항

- 하지 마라: `src/pages/products/`의 테스트를 고치기. 이유: 이 step은 동작을 바꾸지 않으며 그 테스트가 이를 확인한다.
- 하지 마라: `ProductListView`에서 조회 hook을 부르기. 이유: 두 목록은 서버도 권한도 다른 조회를 쓴다.
- 하지 마라: `ProductListView`에 구매자인지 관리자인지를 넘겨 안에서 가르기. 이유: 다른 점은 받은 값으로 정해져야 한 화면을 고칠 때 다른 화면이 바뀌지 않는다.
- 하지 마라: 테스트 이름·주석에 spec·ADR 내부 ID(`F04-…`, `P-FR-…`, `P-SCN-…`)를 쓰기. 이유: spec은 작업 뒤 `_archive`로 옮겨져 코드에서 뜻을 잃는다.
- 하지 마라: `src/api/`, `src/hooks/`, `src/store/`에서 `window`·`document`·`navigator`를 쓰기. 이유: 이 폴더들은 React Native에서 다시 쓴다.
- 하지 마라: `src/pages/admin/AdminStocksPage.tsx`, `<S>/upstream/`, `docs/architecture.md`, `docs/conventions/`, `docs/adr/`를 고치기. 이유: 재고 화면은 다른 작업이 맡고, 가져온 기능 spec은 읽기만 하며, 루트 문서는 모든 step이 끝난 뒤 한 번에 고친다.
- 하지 마라: 개발 서버나 백엔드 서버를 띄우거나 실제 서버로 요청을 보내기. 이유: 사용자의 로컬 데이터가 바뀐다. 브라우저 확인은 메인 에이전트가 한다.

## Acceptance Criteria

```bash
npm test -- src/pages/products
test -f src/components/product/ProductListView.tsx
git diff --quiet "$(git merge-base develop HEAD)" -- src/pages/products/ProductListPage.test.tsx src/pages/products/ProductDetailPage.test.tsx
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
