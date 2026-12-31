# Step 6 — admin-product-delete

> **헤더 문자열을 바꾸지 마라.** `## Acceptance Criteria`는 검증 스크립트가 정확히 이 문자열로 찾고,
> 코드블록은 ` ```bash ` 또는 ` ```sh `만 인정한다. 어긋나면 AC가 0개로 읽혀 검증이 실패로 처리된다.

## 목표

운영자가 관리자 상세에서 확인 창을 거쳐 상품을 삭제한다.

## 관련 문서

> 구현 전에 **읽을** 문서. 확인할 대상은 아래 `## 검증 대상`에 적는다. `<S>`는 `docs/spec-harness/implementations/F04-v5-admin-products`다.

- `<S>/common-handling-checks.md` — **먼저 읽는다.** 공통 처리를 따를 때마다 여기 적는다
- `docs/conventions/common-handling.md` — '유형', '코드를 쓰다 만난 예외'
- `docs/conventions/code-structure.md` — 상태 관리, API 호출, 플랫폼 독립 레이어, 테스트
- `<S>/verification.md` — 아래 검증 대상의 시나리오 전문과 확인 방법
- `<S>/spec.md` — '정상 흐름' 6, 8, P-FR-009, P-FR-011, P-FR-013, P-FR-014
- `<S>/screens.md` — '상품 폼', '관리자 상세', '삭제 확인 창', '처리하는 동안 화면을 떠났을 때'
- `src/pages/admin/AdminProductDetailPage.tsx`와 그 테스트, `src/components/admin/`, `src/hooks/admin/useAdminProducts.ts` — 앞 step의 결과
- `src/test/setup.ts` — 테스트 준비 파일

## 검증 대상

> 이 step이 확인하는 시나리오. 괄호에 그 시나리오가 나온 요구사항·완료 기준을 적는다.

- F04-SCN-023 삭제하면 목록으로 가고 삭제했다고 알리며, 새로 조회한 목록이 보인다. 삭제 전에 나간 목록 조회가 늦게 답해도 같다 (F04-FR-010, F04-SC-004)
- F04-SCN-026 삭제가 `FORBIDDEN`을 받으면 권한 없음 화면을 보인다 (F04-FR-013)
- F04-SCN-033 삭제가 `PRODUCT_NOT_FOUND`를 받으면 안내와 "목록으로"가 보인다 (F04-FR-010)
- P-SCN-002 삭제하면 보던 조건의 목록이 보인다 (P-FR-003)
- P-SCN-003 삭제한 뒤 뒤로 가기를 누르면 삭제한 상품이 아니라 목록이 보인다 (P-FR-003)
- P-SCN-005 상세 조회가 끝내 실패한 화면에는 삭제 버튼도 없다 (P-FR-010, P-FR-011)
- P-SCN-008 삭제의 결과를 끝내 모르면 안내와 새 탭으로 열리는 목록 링크가 보이고 다시 누를 수 있다 (P-FR-009, P-FR-011, P-FR-014)
- P-SCN-009 삭제를 연달아 확인해도 요청은 하나만 나가고, 처리하는 동안 입력 칸, 저장, 삭제가 막힌다 (P-FR-009)
- P-SCN-010 확인하기 전에는 보내지 않는다. 취소하면 적던 값이 남고, 확인하면 창이 닫히고 한 번 보낸다 (P-FR-009)
- P-SCN-013 로그인을 잇지 못한 삭제를 다시 보내지 않고 결과를 모른다고 보인다. 로그인이 끝났으면 다시 로그인해도 저절로 보내지 않는다 (P-FR-004, P-FR-011)
- P-SCN-014 삭제가 계약 밖의 응답을 받으면 다시 보낸 뒤 결과를 모른다고 보인다 (P-FR-005, P-FR-011)
- P-SCN-018 삭제하는 동안 떠나면 결과를 toast로만 알리고 화면을 옮기지 않는다 (P-FR-013)

## 구현 지시

> 인터페이스와 핵심 제약 위주로 적고 내부 구현은 고정하지 않는다.

1. 위 검증 대상을 `AdminProductDetailPage.test.tsx`에 테스트로 먼저 더한다.
2. `src/components/ui/ConfirmDialog.tsx`를 브라우저의 `<dialog>`와 `showModal()`로 만든다. 처음 초점은 "취소"다. Esc로 닫은 것도 취소다. 뒤는 옅은 검은색으로 어두워진다. 문구는 `screens.md`대로 부르는 쪽이 넘긴다.
3. jsdom에는 `showModal()`과 `close()`가 없으므로 `src/test/setup.ts`에 창을 여닫고 `close` 이벤트를 내는 대역을 둔다.
4. 상세에 "삭제" 버튼을 둔다. 확인하면 창을 닫고 삭제를 보낸다. 성공하면 상세의 방문 기록을 보던 목록으로 바꾸고 알린다. 그 사이 찾을 수 없다는 안내가 스치지 않게 한다.
5. 저장이나 삭제를 처리하는 동안 입력 칸, 저장, 삭제를 모두 막는다.
6. 설계에 없는 예외를 만나면 `docs/conventions/common-handling.md`의 '코드를 쓰다 만난 예외' 표 순서대로 처리한다. `blocked`로 멈출지는 그 표가 정하고, 공통 처리를 따른 것만 그때마다 `common-handling-checks.md`에 적는다.

## 주의사항

- 하지 마라: 확인 창을 처리 중에 열어 두기. 이유: 브라우저가 Esc로 닫는 것을 막지 못해 창과 처리 상태가 어긋난다.
- 하지 마라: `window.confirm`을 쓰기. 이유: 뒤가 어두워지는 창으로 정했다.
- 하지 마라: 결과를 모르는 삭제를 "삭제하지 못했습니다"로 보이기. 이유: 서버가 처리했을 수 있다.
- 하지 마라: 테스트 이름·주석에 spec·ADR 내부 ID(`F04-…`, `P-FR-…`, `P-SCN-…`)를 쓰기. 이유: spec은 작업 뒤 `_archive`로 옮겨져 코드에서 뜻을 잃는다.
- 하지 마라: `src/api/`, `src/hooks/`, `src/store/`에서 `window`·`document`·`navigator`를 쓰기. 이유: 이 폴더들은 React Native에서 다시 쓴다.
- 하지 마라: `src/pages/admin/AdminStocksPage.tsx`, `<S>/upstream/`, `docs/architecture.md`, `docs/conventions/`, `docs/adr/`를 고치기. 이유: 재고 화면은 다른 작업이 맡고, 가져온 기능 spec은 읽기만 하며, 루트 문서는 모든 step이 끝난 뒤 한 번에 고친다.
- 하지 마라: 개발 서버나 백엔드 서버를 띄우거나 실제 서버로 요청을 보내기. 이유: 사용자의 로컬 데이터가 바뀐다. 브라우저 확인은 메인 에이전트가 한다.

## Acceptance Criteria

```bash
npm test -- src/pages/admin
test -f src/components/ui/ConfirmDialog.tsx
grep -q '상품을 삭제할까요' src/pages/admin/AdminProductDetailPage.test.tsx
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
