# Step 6 — admin-stock-after-leaving

> **헤더 문자열을 바꾸지 마라.** `## Acceptance Criteria`는 검증 스크립트가 정확히 이 문자열로 찾고,
> 코드블록은 ` ```bash ` 또는 ` ```sh `만 인정한다. 어긋나면 AC가 0개로 읽혀 검증이 실패로 처리된다.

## 목표

답을 기다리는 동안 화면을 떠나거나, 로그인이나 권한이 끊겨 화면이 바뀌어도 운영자가 재고 변경의 결과를 안다.

## 관련 문서

> 구현 전에 **읽을** 문서. 확인할 대상은 아래 `## 검증 대상`에 적는다. `<S>`는 `docs/spec-harness/implementations/F05-v4.2-admin-stock`다.

- `<S>/common-handling-checks.md` — **먼저 읽는다.** 공통 처리를 따를 때마다 여기 적는다
- `docs/conventions/common-handling.md` — '유형', '코드를 쓰다 만난 예외'
- `docs/conventions/code-structure.md` — 상태 관리, API 호출, 플랫폼 독립 레이어, 관리자 코드, 테스트
- `<S>/verification.md` — 아래 검증 대상의 시나리오 전문과 확인 방법
- `<S>/spec.md` — P-FR-010, P-FR-011, '공통 처리로 정한 상황'의 로그인이 끊김
- `<S>/screens.md` — '답을 기다리는 동안 화면을 떠났을 때', '화면이 바뀌어 안내를 놓을 자리가 없을 때'
- `<S>/data-layer.md` — 'hook'의 결과에 더하는 값, '재고 영역의 상태'
- `src/components/admin/`, `src/hooks/admin/useAdminStock.ts`, `src/pages/admin/AdminProductDetailPage.tsx`, `src/test/adminStocks.ts`, `src/pages/admin/AdminProductStock.test.tsx` — 앞 step의 결과
- `src/components/admin/useChangeResult.ts` — 상품 변경이 떠난 뒤의 결과를 알리는 방식
- `src/store/authStore.ts`, `src/router/guards/MemberOnly.tsx`, `src/main.tsx` — 로그인한 회원, 회원이 바뀔 때 다시 그리는 것, toast의 자리

## 검증 대상

> 이 step이 확인하는 시나리오. 괄호에 그 시나리오가 나온 요구사항·완료 기준을 적는다.

- F05-SCN-024 같은 내용을 다시 보내고 화면을 떠난 뒤 그것이 거부되면, 알림에 앞서 보낸 변경이 반영됐는지 모른다는 문장이 붙는다 (F05-FR-005, F05-FR-011, F05-SC-003)
- F05-SCN-024 같은 내용을 다시 보내 `FORBIDDEN`을 받거나 로그인이 끝나면, 앞서 보낸 변경이 반영됐는지 모른다는 것이 직접 닫을 때까지 남는 toast로 보인다 (F05-FR-005, F05-FR-011, F05-SC-003)
- P-SCN-005 로그인이 끝났으면 다시 보내지 않고 로그인 화면이 보이며, 로그인하면 그 상세로 돌아오고 저절로 보내지 않는다 (P-FR-006, P-FR-016)
- P-SCN-009 떠난 뒤의 결과를 `screens.md`의 표대로 알림으로만 보인다. 다시 연 같은 상품의 상세에는 그 변경이 끝난 뒤의 재고와 이력이 보인다. 다시 연 상세나 다른 상품의 상세에 적던 값과 안내는 바뀌지 않고, 다른 회원이면 알리지 않는다 (P-FR-010)
- P-SCN-020 결과를 모르고 끝난 변경이 있는데 권한 없음이 되거나 로그인이 끝나 화면이 바뀌면 상품과 수량을 적지 않은 알림 하나가 남는다. 화면이 먼저 바뀌고 그 뒤에 변경이 결과를 모르고 끝나도 같다. 다른 회원이 로그인하면 사라지고 같은 회원이면 남는다 (P-FR-010, P-FR-011)

## 구현 지시

> 인터페이스와 핵심 제약 위주로 적고 내부 구현은 고정하지 않는다.

1. 위 검증 대상을 `src/pages/admin/AdminProductStock.test.tsx`에 테스트로 먼저 더한다. '답을 기다리는 동안 화면을 떠났을 때'의 표는 줄마다, '화면이 바뀌어 안내를 놓을 자리가 없을 때'의 세 조건은 조건마다 테스트를 둔다. 셋째 조건은 다시 보낸 것이 거부된 경우도 본다. 다시 연 상세의 재고는, 가짜 재고 서버가 상세를 다시 연 뒤에 변경을 반영하게 해 확인한다.
2. `isOnScreen`이 `false`이고 `bySignedInMember`가 `true`면 표대로 toast를 보인다. 결과를 모르는 것에는 그 상품의 관리자 상세로 가는 "재고 보기"를 둔다.
3. 안내를 놓을 자리가 없을 때의 toast는 정해 둔 id 하나를 써서 여러 번 생겨도 하나만 보인다. 보낸 회원과 다른 회원이 로그인하면 닫는다.
4. 설계에 없는 예외를 만나면 `docs/conventions/common-handling.md`의 '코드를 쓰다 만난 예외' 표 순서대로 처리한다. `blocked`로 멈출지는 그 표가 정하고, 공통 처리를 따른 것만 그때마다 `common-handling-checks.md`에 적는다(P-FR-017).

## 주의사항

- 하지 마라: 남는 알림에 상품 이름이나 수량을 적기. 이유: 로그인 화면에서는 누가 보는지 모른다.
- 하지 마라: 떠난 뒤의 결과로 화면을 옮기거나 새 상세의 안내·칸을 바꾸기. 이유: 운영자가 다른 일을 하고 있다.
- 하지 마라: `src/hooks/`에서 toast나 화면 이동을 하기. 이유: React Native에서 다시 쓰는 폴더다. `useStockSection.ts`가 한다.
- 하지 마라: 테스트 이름·주석에 spec·ADR 내부 ID(`F05-…`, `P-FR-…`, `P-SCN-…`)를 쓰기. 이유: spec은 작업 뒤 `_archive`로 옮겨져 코드에서 뜻을 잃는다.
- 하지 마라: `src/api/`, `src/hooks/`, `src/store/`에서 `window`·`document`·`navigator`를 쓰기. 이유: 이 폴더들은 React Native에서 다시 쓴다.
- 하지 마라: `<S>/upstream/`, `docs/architecture.md`, `docs/conventions/`, `docs/adr/`를 고치기. 이유: 가져온 기능 spec은 읽기만 하고, 루트 문서는 모든 step이 끝난 뒤 한 번에 고친다.
- 하지 마라: 관리자 상품의 목록·등록·수정·삭제 동작을 바꾸기. 이유: 이번 작업의 범위가 아니다. 이 동작을 보는 이미 있는 테스트의 기대값도 그대로 둔다.
- 하지 마라: 개발 서버나 백엔드 서버를 띄우거나 실제 서버로 요청을 보내기. 이유: 사용자의 로컬 데이터가 바뀐다. 브라우저 확인은 메인 에이전트가 한다.

## Acceptance Criteria

```bash
npm test -- src/pages/admin
grep -q '앞서 보낸 재고 변경이 반영됐는지 확인하지 못했습니다' src/pages/admin/AdminProductStock.test.tsx
grep -q '재고 보기' src/pages/admin/AdminProductStock.test.tsx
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
