# Step 5 — admin-product-edit

> **헤더 문자열을 바꾸지 마라.** `## Acceptance Criteria`는 검증 스크립트가 정확히 이 문자열로 찾고,
> 코드블록은 ` ```bash ` 또는 ` ```sh `만 인정한다. 어긋나면 AC가 0개로 읽혀 검증이 실패로 처리된다.

## 목표

운영자가 관리자 상세에서 상품의 지금 값을 보고 그 자리에서 고쳐 저장한다.

## 관련 문서

> 구현 전에 **읽을** 문서. 확인할 대상은 아래 `## 검증 대상`에 적는다. `<S>`는 `docs/spec-harness/implementations/F04-v5-admin-products`다.

- `<S>/common-handling-checks.md` — **먼저 읽는다.** 공통 처리를 따를 때마다 여기 적는다
- `docs/conventions/common-handling.md` — '유형', '코드를 쓰다 만난 예외'
- `docs/conventions/code-structure.md` — 상태 관리, API 호출, 플랫폼 독립 레이어, 테스트
- `<S>/verification.md` — 아래 검증 대상의 시나리오 전문과 확인 방법
- `<S>/spec.md` — '정상 흐름' 5, 7, P-FR-003, P-FR-006, P-FR-008, P-FR-009, P-FR-011, P-FR-013, P-FR-014, Edge Cases
- `<S>/screens.md` — '상품 폼', '관리자 상세', '처리하는 동안 화면을 떠났을 때', '계약 오류 → 화면 반응'
- `<S>/data-layer.md` — 'hook'에서 저장한 뒤 폼을 응답의 값으로 채우는 이유
- `src/hooks/admin/useAdminProducts.ts`, `src/components/admin/`, `src/pages/admin/AdminProductsPage.tsx`, `src/test/adminProducts.ts` — 앞 step의 결과
- `src/pages/auth/SignupPage.tsx`, `src/components/auth/authForm.ts` — 폼의 검사와 서버가 거부한 이유를 칸 아래에 보이는 방식
- `src/components/product/productIdParam.ts`, `src/pages/products/ProductDetailPage.tsx`, `src/pages/payments/PaymentPage.tsx` — 주소의 번호를 읽고 `key`로 새로 그리는 방식
- `src/components/order/useShowCancelResult.ts` — 화면을 떠난 뒤의 toast와 링크

## 검증 대상

> 이 step이 확인하는 시나리오. 괄호에 그 시나리오가 나온 요구사항·완료 기준을 적는다.

- F04-SCN-015, F04-SCN-016 상세에도 판매 중과 품절로 보임을 함께 보인다 (F04-FR-012)
- F04-SCN-017 저장하고 목록으로 가면 새로 조회한 값이 보인다 (F04-FR-009, F04-SC-005)
- F04-SCN-020 설명이나 사진 주소를 비우고 저장하면 그 값을 싣지 않고 나머지는 모두 싣는다 (F04-FR-009)
- F04-SCN-025 판매 중지 상품의 모든 값이 입력 칸에 채워진다 (F04-FR-011)
- F04-SCN-026 로그인하지 않았거나 운영자가 아니면 상세 주소를 열어도 요청을 보내지 않고 로그인 화면이나 권한 없음 화면을 보인다. 상세 조회와 저장이 `FORBIDDEN`을 받으면 권한 없음 화면을 보인다 (F04-FR-013)
- F04-SCN-030 저장이 거부되면 틀린 칸마다 이유가 보이고 적은 값이 남으며 첫 틀린 칸에 초점이 있다 (F04-FR-009)
- F04-SCN-033 상세 조회와 저장이 `PRODUCT_NOT_FOUND`를 받으면 안내와 "목록으로"가 보인다 (F04-FR-009, F04-FR-011)
- P-SCN-002 목록에서 열어 저장하고 "목록으로"를 누르면 같은 조건의 목록이 보인다. 새로고침한 뒤에도 같고, 주소를 직접 쳐서 열었으면 목록의 처음으로 간다 (P-FR-003)
- P-SCN-005 상세 조회가 끝내 실패하면 "다시 불러오기"와 "목록으로"가 보이고 저장 버튼이 없다. "다시 불러오기"를 누르면 새로 조회한다 (P-FR-010, P-FR-011)
- P-SCN-007 다시 보낸 저장이 성공하면 저장한 것으로 보인다. 결과를 끝내 모르면 안내와 새 탭으로 열리는 조건 없는 목록 링크가 보이고, 적은 값이 남고, 다시 누를 수 있다 (P-FR-009, P-FR-011, P-FR-014)
- P-SCN-009 저장을 연달아 눌러도 요청은 하나만 나가고 처리하는 동안 칸과 버튼이 막힌다 (P-FR-009)
- P-SCN-011, P-SCN-012 웹의 검사에 걸리면 보내지 않고, 이 폼의 칸을 가리키지 않는 거부는 입력한 값을 확인해 달라고 보인다 (P-FR-006, P-FR-011)
- P-SCN-013 로그인을 잇지 못한 저장의 안내와, 로그인이 끝난 뒤 저장을 저절로 보내지 않는 것 (P-FR-004, P-FR-011)
- P-SCN-014 상세가 계약 밖의 응답을 받으면 오류 화면을 보이고, 저장이 받으면 다시 보낸 뒤 결과를 모른다고 보인다 (P-FR-005, P-FR-011)
- P-SCN-015 고치다가 탭에 다녀오거나 인터넷이 이어져도 고치던 값이 남는다 (P-FR-008)
- P-SCN-016 상품 번호가 `abc`, `0`, `1e2`면 서버에 묻지 않고 안내를 보인다 (P-FR-011)
- P-SCN-018 저장하는 동안 떠나면 결과를 toast로만 알린다. 그사이 다시 연 같은 상품의 칸과 제목은 바뀌지 않는다. 다른 상품의 상세로 바로 옮겨도 앞 상품의 요청이 새 상품으로 나가지 않고, 새 상세는 앞 상품의 폼과 안내를 이어받지 않는다 (P-FR-013)
- P-SCN-019 저장에 성공하면 모든 칸과 제목이 서버가 돌려준 값이 된다. 떼인 공백도 칸에 남지 않는다 (F04-FR-009)

## 구현 지시

> 인터페이스와 핵심 제약 위주로 적고 내부 구현은 고정하지 않는다.

1. 위 검증 대상을 `src/pages/admin/AdminProductDetailPage.test.tsx`에 테스트로 먼저 옮긴다. 떠난 뒤의 알림은 `screens.md`의 toast 표에서 저장에 해당하는 문구를 줄마다 확인하고, 조건 없는 관리자 목록을 보고 있을 때 "상품 목록"을 누르면 새로 조회하는 것도 확인한다.
2. `src/components/ui/`에 `Textarea`와 `Select`를 `Input`과 같은 모양(label, error, ref)으로 만든다.
3. `src/components/admin/`에 상품 폼을 만든다. React Hook Form으로 다루고 `screens.md`의 '상품 폼' 표를 따른다. 처음 값, 처리 중인지, 버튼의 문구를 받고, 적은 값을 계약의 입력으로 바꿔 넘긴다. 거부된 이유를 칸에 보이는 것과 칸을 가리키지 않는 안내도 맡는다. 뒤 step의 등록 화면이 이 폼을 함께 쓴다. 저장의 결과는 칸이 아직 막혀 있을 때 도착하고 막힌 칸에는 초점이 가지 않으므로, 서버가 거부한 칸의 초점은 칸이 다시 열린 뒤에 옮긴다.
4. `AdminProductDetailPage`를 만들고 `AdminRoute` 안의 `/admin/products/:productId`에 둔다. 본문 component에 상품 번호를 `key`로 준다. 판매 상태, 사진, 제목은 받은 상품의 값이다.
5. 저장의 결과를 hook이 준 `isOnScreen`과 `bySignedInMember`로 가른다. 떠 있으면 `screens.md`의 '관리자 상세' 표대로, 떠났으면 '처리하는 동안 화면을 떠났을 때'의 표대로 알린다. 떠난 뒤의 알림은 뒤 step의 삭제와 등록도 쓰므로 `src/components/admin/`에 두고, 삭제와 등록의 문구는 그 step에서 더한다.
6. 저장에 성공하면 폼을 cache가 아니라 응답의 값으로 다시 채운다.
7. 설계에 없는 예외를 만나면 `docs/conventions/common-handling.md`의 '코드를 쓰다 만난 예외' 표 순서대로 처리한다. `blocked`로 멈출지는 그 표가 정하고, 공통 처리를 따른 것만 그때마다 `common-handling-checks.md`에 적는다.

## 주의사항

- 하지 마라: 상세를 다시 조회한 값으로 폼을 채우기. 이유: 고치던 값이 사라진다.
- 하지 마라: 가격의 범위, 글자 수, 사진 주소의 모양을 웹에서 검사하기. 이유: 서버가 거부하고 그 이유를 칸 아래에 보인다.
- 하지 마라: 결과를 모르는 저장을 "저장하지 못했습니다"로 보이기. 이유: 서버가 처리했을 수 있다.
- 하지 마라: 화면을 떠난 뒤 온 결과로 화면을 옮기거나 다시 연 상세의 값을 바꾸기. 이유: 다시 적던 값이 사라진다.
- 하지 마라: 삭제 버튼을 미리 두기. 이유: 다음 step이 만든다.
- 하지 마라: 테스트 이름·주석에 spec·ADR 내부 ID(`F04-…`, `P-FR-…`, `P-SCN-…`)를 쓰기. 이유: spec은 작업 뒤 `_archive`로 옮겨져 코드에서 뜻을 잃는다.
- 하지 마라: `src/api/`, `src/hooks/`, `src/store/`에서 `window`·`document`·`navigator`를 쓰기. 이유: 이 폴더들은 React Native에서 다시 쓴다.
- 하지 마라: `src/pages/admin/AdminStocksPage.tsx`, `<S>/upstream/`, `docs/architecture.md`, `docs/conventions/`, `docs/adr/`를 고치기. 이유: 재고 화면은 다른 작업이 맡고, 가져온 기능 spec은 읽기만 하며, 루트 문서는 모든 step이 끝난 뒤 한 번에 고친다.
- 하지 마라: 개발 서버나 백엔드 서버를 띄우거나 실제 서버로 요청을 보내기. 이유: 사용자의 로컬 데이터가 바뀐다. 브라우저 확인은 메인 에이전트가 한다.

## Acceptance Criteria

```bash
npm test -- src/pages/admin
test -f src/pages/admin/AdminProductDetailPage.test.tsx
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
