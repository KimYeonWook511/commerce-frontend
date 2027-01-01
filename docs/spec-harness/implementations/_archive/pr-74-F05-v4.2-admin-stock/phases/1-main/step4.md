# Step 4 — admin-stock-change

> **헤더 문자열을 바꾸지 마라.** `## Acceptance Criteria`는 검증 스크립트가 정확히 이 문자열로 찾고,
> 코드블록은 ` ```bash ` 또는 ` ```sh `만 인정한다. 어긋나면 AC가 0개로 읽혀 검증이 실패로 처리된다.

## 목표

운영자가 관리자 상세에서 확인 창을 거쳐 재고를 늘리고 줄이며, 바뀐 재고와 이력을 바로 보고 거부된 이유를 안다.

## 관련 문서

> 구현 전에 **읽을** 문서. 확인할 대상은 아래 `## 검증 대상`에 적는다. `<S>`는 `docs/spec-harness/implementations/F05-v4.2-admin-stock`다.

- `<S>/common-handling-checks.md` — **먼저 읽는다.** 공통 처리를 따를 때마다 여기 적는다
- `docs/conventions/common-handling.md` — '유형', '코드를 쓰다 만난 예외'
- `docs/conventions/code-structure.md` — 상태 관리, API 호출, 플랫폼 독립 레이어, 관리자 코드, 테스트
- `<S>/verification.md` — 아래 검증 대상의 시나리오 전문과 확인 방법
- `<S>/spec.md` — '정상 흐름' 2 ~ 4, P-FR-001, P-FR-002, P-FR-005, P-FR-008, P-FR-013, '공통 처리로 정한 상황'
- `<S>/screens.md` — '재고를 바꾸는 폼', '확인 창', '안내', '계약 오류 → 화면 반응'
- `<S>/data-layer.md` — 'hook', '재고 영역의 상태'
- `src/components/admin/`, `src/hooks/admin/useAdminStock.ts`, `src/test/adminStocks.ts`, `src/pages/admin/AdminProductStock.test.tsx` — 앞 step의 결과
- `src/components/admin/ProductForm.tsx`, `src/components/ui/ConfirmDialog.tsx`, `src/pages/admin/AdminProductDetailPage.tsx` — 폼의 거부 표시와 초점, 확인 창

## 검증 대상

> 이 step이 확인하는 시나리오. 괄호에 그 시나리오가 나온 요구사항·완료 기준을 적는다.

- F05-SCN-002, F05-SCN-003 늘리고 줄이면 새로 조회한 재고가 보인다. 0이 되면 "품절로 보임"이 보이고 판매 상태는 그대로다 (F05-FR-002, F05-FR-003, F05-SC-001, F05-SC-004)
- F05-SCN-005 늘리기와 줄이기마다 고를 수 있는 사유가 다르고, 공백뿐인 메모는 싣지 않는다 (F05-FR-004)
- F05-SCN-011 판매 중지 상품의 재고도 늘리고 줄인다 (F05-FR-008)
- F05-SCN-013 입고하면 두 "품절로 보임"이 사라지고 다시 0이 되면 나타난다 (F05-FR-010, F05-SC-001)
- F05-SCN-014 이력의 다른 페이지를 보고 있었어도 바뀐 재고와 새 이력 줄이 보이고, 바꿨다는 toast가 보인다 (F05-FR-011, F05-SC-001)
- F05-SCN-015 답을 받기 전에 두 번 눌러도 한 번만 늘고, 10을 20으로 바꿔 누르면 둘 다 반영된다 (F05-FR-005, F05-FR-011, F05-SC-003)
- F05-SCN-016, F05-SCN-021 늘리기·줄이기가 `FORBIDDEN`이나 `PRODUCT_NOT_FOUND`를 받으면 그 화면이 보인다 (F05-FR-012, F05-FR-008, F05-SC-005)
- F05-SCN-020 거부된 값의 칸 아래에 이유가, 그 밖의 거부면 안내가 보인다 (F05-FR-004, F05-FR-011)
- F05-SCN-004, F05-SCN-022, F05-SCN-023 세 거부(재고 부족, 상한 초과, 키 충돌)마다 문구와 그사이 바뀐 재고·이력이 보이고 적은 값이 남는다 (F05-FR-002, F05-FR-003, F05-FR-005, F05-FR-011, F05-SC-004)
- P-SCN-001 확인 창에서 확인해야 창에 보인 내용으로 한 번 보낸다. 취소하거나 Esc를 누르면 적던 값이 남는다 (P-FR-001)
- P-SCN-002 답을 기다리는 동안에도 칸은 열려 있고, 버튼은 칸의 내용이 답을 기다리는 변경과 같을 때만 막힌다 (P-FR-002)
- P-SCN-004 먼저 나간 조회가 늦게 옛 값으로 답해도 새 값이 보인다 (P-FR-005)
- P-SCN-005 로그인 필요 응답을 받으면 로그인을 이어 가 같은 재고 멱등 키로 한 번만 다시 보낸다 (P-FR-006)
- P-SCN-007 수량이 비었거나 숫자가 아니면 확인 창이 열리지 않는다 (P-FR-008)
- P-SCN-012, P-SCN-013 재고 조회가 실패해도, 한 번도 받지 못했어도 늘리고 줄인다 (P-FR-013, P-FR-016)
- P-SCN-014 상품을 저장하는 동안에는 바꿀 수 있고 삭제하는 동안에는 막힌다 (P-FR-013)
- P-SCN-016 탭으로 돌아와도 재고의 칸에 적던 값이 남는다 (P-FR-016)
- P-SCN-019 답을 기다리는 동안 칸을 바꿨으면 거부를 안내에 보인다. 성공하면 칸의 내용이 보낸 것과 같을 때만 변경 수량과 메모를 비운다. 상품 정보를 적고 있으면 초점을 옮기지 않는다 (P-FR-016, 정상 흐름 4)

## 구현 지시

> 인터페이스와 핵심 제약 위주로 적고 내부 구현은 고정하지 않는다.

1. `src/test/adminStocks.ts`에 늘리기·줄이기를 더한다. 재고 멱등 키를 계약의 '식별'대로 다루고, 답을 늦출 때 재고를 요청이 온 때와 답할 때 가운데 언제 반영할지 고를 수 있게 한다.
2. 위 검증 대상을 `src/pages/admin/AdminProductStock.test.tsx`에 테스트로 먼저 더한다. 두 번 누르기와 바꿔 누르기는 답을 늦춰 실제로 겹치게 하고, 나간 요청과 끝난 뒤의 재고를 함께 확인한다.
3. `StockChangeForm.tsx`를 React Hook Form으로 만들고 `ConfirmDialog`로 확인받는다. 창을 연 때의 내용을 보이고 그 내용으로 보낸다.
4. `stockText.ts`에 사유의 이름, 변경을 가리키는 말, 결과의 문구를 모은다.
5. `useStockSection.ts`에 변경의 내용마다 하나인 안내를 더한다. `change`가 끝나면 이력을 1페이지로 돌린다.
6. 이 step에서는 결과를 모르고 끝나면 적은 값을 남기고 아무것도 보이지 않는다. 그 안내는 step 5가 만든다. 화면을 떠난 뒤에 온 결과도 보이지 않는다. 그 알림은 step 6이 만든다.
7. 설계에 없는 예외를 만나면 `docs/conventions/common-handling.md`의 '코드를 쓰다 만난 예외' 표 순서대로 처리한다. `blocked`로 멈출지는 그 표가 정하고, 공통 처리를 따른 것만 그때마다 `common-handling-checks.md`에 적는다(P-FR-017).

## 주의사항

- 하지 마라: 답을 기다리는 동안 칸을 막기. 이유: 그사이 수량을 바꿔 누른 것도 반영돼야 한다.
- 하지 마라: 수량의 범위나 메모의 글자 수를 웹에서 검사하기. 이유: 같은 규칙을 두 곳에 두지 않기로 했다. 서버가 거부한 이유를 보인다.
- 하지 마라: 보이는 재고 수량으로 줄이기를 미리 막기. 이유: 그사이 재고가 바뀌었을 수 있고 판정은 서버가 한다.
- 하지 마라: 늘리기·줄이기의 응답에 실린 수량을 보이기. 이유: 지금 재고 수량과 다를 수 있다.
- 하지 마라: 테스트 이름·주석에 spec·ADR 내부 ID(`F05-…`, `P-FR-…`, `P-SCN-…`)를 쓰기. 이유: spec은 작업 뒤 `_archive`로 옮겨져 코드에서 뜻을 잃는다.
- 하지 마라: `src/api/`, `src/hooks/`, `src/store/`에서 `window`·`document`·`navigator`를 쓰기. 이유: 이 폴더들은 React Native에서 다시 쓴다.
- 하지 마라: `<S>/upstream/`, `docs/architecture.md`, `docs/conventions/`, `docs/adr/`를 고치기. 이유: 가져온 기능 spec은 읽기만 하고, 루트 문서는 모든 step이 끝난 뒤 한 번에 고친다.
- 하지 마라: 관리자 상품의 목록·등록·수정·삭제 동작을 바꾸기. 이유: 이번 작업의 범위가 아니다. 이 동작을 보는 이미 있는 테스트의 기대값도 그대로 둔다.
- 하지 마라: 개발 서버나 백엔드 서버를 띄우거나 실제 서버로 요청을 보내기. 이유: 사용자의 로컬 데이터가 바뀐다. 브라우저 확인은 메인 에이전트가 한다.

## Acceptance Criteria

```bash
npm test -- src/pages/admin
grep -q '재고를 늘릴까요' src/pages/admin/AdminProductStock.test.tsx
grep -q '재고가 모자라 줄이지 못했습니다' src/pages/admin/AdminProductStock.test.tsx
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
