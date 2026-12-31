# Step 7 — admin-product-create

> **헤더 문자열을 바꾸지 마라.** `## Acceptance Criteria`는 검증 스크립트가 정확히 이 문자열로 찾고,
> 코드블록은 ` ```bash ` 또는 ` ```sh `만 인정한다. 어긋나면 AC가 0개로 읽혀 검증이 실패로 처리된다.

## 목표

운영자가 등록 화면에서 새 상품을 등록하고 그 상품의 관리자 상세로 간다.

## 관련 문서

> 구현 전에 **읽을** 문서. 확인할 대상은 아래 `## 검증 대상`에 적는다. `<S>`는 `docs/spec-harness/implementations/F04-v5-admin-products`다.

- `<S>/common-handling-checks.md` — **먼저 읽는다.** 공통 처리를 따를 때마다 여기 적는다
- `docs/conventions/common-handling.md` — '유형', '코드를 쓰다 만난 예외'
- `docs/conventions/code-structure.md` — 상태 관리, API 호출, 플랫폼 독립 레이어, 테스트
- `<S>/verification.md` — 아래 검증 대상의 시나리오 전문과 확인 방법
- `<S>/spec.md` — '정상 흐름' 4, 7, 8, P-FR-006, P-FR-007, P-FR-009, P-FR-011, P-FR-013, P-FR-014
- `<S>/screens.md` — '화면 흐름', '상품 폼', '상품 등록', '처리하는 동안 화면을 떠났을 때'
- `src/components/admin/`, `src/pages/admin/AdminProductDetailPage.tsx`와 그 테스트, `src/hooks/admin/useAdminProducts.ts`, `src/test/adminProducts.ts` — 앞 step의 결과

## 검증 대상

> 이 step이 확인하는 시나리오. 괄호에 그 시나리오가 나온 요구사항·완료 기준을 적는다.

- F04-SCN-018 상품 이름·가격·판매 상태만 적으면 그 값만 보내고, 응답의 `productId`로 상세를 열어 새로 조회하고, 등록했다고 알린다. 설명과 사진 주소를 적으면 함께 보낸다 (F04-FR-008, F04-SC-005)
- F04-SCN-026 로그인하지 않았거나 운영자가 아니면 등록 주소를 열어도 폼 대신 로그인 화면이나 권한 없음 화면을 보인다. 등록이 `FORBIDDEN`을 받으면 권한 없음 화면을 보인다 (F04-FR-013)
- F04-SCN-030 등록이 거부되면 틀린 칸마다 이유가 보이고 적은 값이 남으며 첫 틀린 칸에 초점이 있다 (F04-FR-008)
- F04-SCN-034 결과를 모르는 등록에 등록했다거나 등록하지 못했다는 문구가 없다 (F04-FR-008)
- P-SCN-002 "목록으로"를 누르면 보던 조건의 목록이 보인다 (P-FR-003)
- P-SCN-003 등록한 뒤 뒤로 가기를 누르면 등록 화면이 아니라 목록이 보인다 (P-FR-003)
- P-SCN-006 결과를 모르는 등록을 저절로 다시 보내지 않는다. 적은 값이 남고, 새 탭으로 열리는 조건 없는 목록 링크가 보이고, 다시 누르면 한 번 더 보낸다 (P-FR-011)
- P-SCN-009 등록을 연달아 눌러도 요청은 하나만 나가고 처리하는 동안 칸과 버튼이 막힌다 (P-FR-009)
- P-SCN-011, P-SCN-012 웹의 검사에 걸리면 보내지 않고, 이 폼의 칸을 가리키지 않는 거부는 입력한 값을 확인해 달라고 보인다 (P-FR-006, P-FR-011)
- P-SCN-013 로그인이 끝나면 로그인한 뒤 등록 화면으로 돌아오고 등록을 저절로 보내지 않는다 (P-FR-004, P-FR-011)
- P-SCN-014 등록이 계약 밖의 응답을 받으면 다시 보내지 않고 결과를 모른다고 보인다 (P-FR-005, P-FR-011)
- P-SCN-018 등록하는 동안 떠나면 결과를 toast로만 알린다. 결과를 모르면 조건 없는 목록을 보고 있어도 "상품 목록"을 눌러 새로 조회한다. 로그아웃했으면 알리지 않는다 (P-FR-013)
- P-SCN-020 판매 상태를 고르지 않은 채로 열리고, 고르지 않고 누르면 보내지 않는다 (P-FR-007)

## 구현 지시

> 인터페이스와 핵심 제약 위주로 적고 내부 구현은 고정하지 않는다.

1. 위 검증 대상을 `src/pages/admin/AdminProductCreatePage.test.tsx`에 테스트로 먼저 옮긴다.
2. `AdminProductCreatePage`를 만들고 `AdminRoute` 안의 `/admin/products/new`에 둔다. 상품 폼을 빈 값으로 쓴다.
3. 등록에 성공하면 등록 화면의 방문 기록을 새 상품의 상세로 바꾸고 `listSearch`를 넘긴 뒤 알린다.
4. 결과를 모르면 폼을 다시 열고 `screens.md`의 안내를 보인다. 떠난 뒤의 알림은 앞 step이 만든 것을 쓴다.
5. 설계에 없는 예외를 만나면 `docs/conventions/common-handling.md`의 '코드를 쓰다 만난 예외' 표 순서대로 처리한다. `blocked`로 멈출지는 그 표가 정하고, 공통 처리를 따른 것만 그때마다 `common-handling-checks.md`에 적는다.

## 주의사항

- 하지 마라: 판매 상태의 처음 값을 정하기. 이유: 준비가 덜 된 상품이 구매자에게 공개될 수 있다.
- 하지 마라: 결과를 모르는 등록을 저절로 다시 보내기. 이유: 상품이 둘 생긴다.
- 하지 마라: 멱등 키를 보내기. 이유: 계약에 없다.
- 하지 마라: 테스트 이름·주석에 spec·ADR 내부 ID(`F04-…`, `P-FR-…`, `P-SCN-…`)를 쓰기. 이유: spec은 작업 뒤 `_archive`로 옮겨져 코드에서 뜻을 잃는다.
- 하지 마라: `src/api/`, `src/hooks/`, `src/store/`에서 `window`·`document`·`navigator`를 쓰기. 이유: 이 폴더들은 React Native에서 다시 쓴다.
- 하지 마라: `src/pages/admin/AdminStocksPage.tsx`, `<S>/upstream/`, `docs/architecture.md`, `docs/conventions/`, `docs/adr/`를 고치기. 이유: 재고 화면은 다른 작업이 맡고, 가져온 기능 spec은 읽기만 하며, 루트 문서는 모든 step이 끝난 뒤 한 번에 고친다.
- 하지 마라: 개발 서버나 백엔드 서버를 띄우거나 실제 서버로 요청을 보내기. 이유: 사용자의 로컬 데이터가 바뀐다. 브라우저 확인은 메인 에이전트가 한다.

## Acceptance Criteria

```bash
npm test -- src/pages/admin
test -f src/pages/admin/AdminProductCreatePage.test.tsx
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
