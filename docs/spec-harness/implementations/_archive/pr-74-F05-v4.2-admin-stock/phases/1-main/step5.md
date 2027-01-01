# Step 5 — admin-stock-unknown-result

> **헤더 문자열을 바꾸지 마라.** `## Acceptance Criteria`는 검증 스크립트가 정확히 이 문자열로 찾고,
> 코드블록은 ` ```bash ` 또는 ` ```sh `만 인정한다. 어긋나면 AC가 0개로 읽혀 검증이 실패로 처리된다.

## 목표

늘리기·줄이기의 결과를 모를 때 운영자가 어느 변경을 확인해야 하는지 알고, 같은 내용으로 다시 눌러도 재고가 한 번만 바뀐다.

## 관련 문서

> 구현 전에 **읽을** 문서. 확인할 대상은 아래 `## 검증 대상`에 적는다. `<S>`는 `docs/spec-harness/implementations/F05-v4.2-admin-stock`다.

- `<S>/common-handling-checks.md` — **먼저 읽는다.** 공통 처리를 따를 때마다 여기 적는다
- `docs/conventions/common-handling.md` — '유형', '코드를 쓰다 만난 예외'
- `docs/conventions/code-structure.md` — 상태 관리, API 호출, 플랫폼 독립 레이어, 관리자 코드, 테스트
- `<S>/verification.md` — 아래 검증 대상의 시나리오 전문과 확인 방법
- `<S>/spec.md` — P-FR-002 ~ P-FR-005, P-FR-007, P-FR-011, '공통 처리로 정한 상황'과 그 아래 문장
- `<S>/screens.md` — '관리자 상세에서 바뀌는 것', '안내'
- `<S>/data-layer.md` — '요청 규칙 지키기', '재고 영역의 상태'
- `<S>/upstream/contract.md` — '식별'
- `src/components/admin/`, `src/pages/admin/AdminProductDetailPage.tsx`, `src/test/adminStocks.ts`, `src/pages/admin/AdminProductStock.test.tsx` — 앞 step의 결과

## 검증 대상

> 이 step이 확인하는 시나리오. 괄호에 그 시나리오가 나온 요구사항·완료 기준을 적는다.

- F05-SCN-006, F05-SCN-015 응답 없음과 서버 오류마다 안내와 새로 조회한 재고·이력이 보인다. 같은 입고를 다시 넣으면 재고가 한 번만 는다. 그사이 폐기를 보냈거나, 다시 넣은 것이 거부됐어도 같다. 상세를 다시 연 뒤나 성공한 뒤에 넣으면 한 번 더 는다 (F05-FR-005, F05-FR-011, F05-SC-003)
- F05-SCN-021 찾을 수 없다는 화면에 결과를 모르고 끝난 변경도 보인다 (F05-FR-008, F05-FR-011)
- F05-SCN-024 같은 내용을 다시 보내 세 거부, `INVALID_REQUEST`, `PRODUCT_NOT_FOUND`를 받으면 그 결과와 함께 앞서 보낸 변경이 반영됐는지 모른다는 것이 보인다 (F05-FR-005, F05-FR-011, F05-SC-003)
- P-SCN-003 1분이 지나도 저절로 다시 나가지 않는다 (P-FR-004)
- P-SCN-006 늘리기·줄이기가 계약 밖의 응답을 받으면 반영됐는지 모른다고 보인다 (P-FR-007, P-FR-016)
- P-SCN-010 결과를 모르는 변경마다 안내가 있고, 그 내용이 성공할 때까지 남는다. 결과를 모른 적이 없는 거부의 안내는 새로 보낼 때 사라진다 (P-FR-011)

## 구현 지시

> 인터페이스와 핵심 제약 위주로 적고 내부 구현은 고정하지 않는다.

1. 위 검증 대상을 `src/pages/admin/AdminProductStock.test.tsx`에 테스트로 먼저 더한다. 가짜 재고 서버가 응답 없음, `INTERNAL_ERROR`, 계약 밖의 응답마다 재고를 반영할지를 고를 수 있게 한다. 재고가 한 번만 바뀌는지는 셋 모두 재고를 반영하게 두고, 끝난 뒤의 재고와 이력 줄 수를 보아 확인한다.
2. `useStockSection.ts`의 안내에 그 내용이 결과를 모르고 끝난 적이 있는지를 함께 둔다. 결과를 모르고 끝난 적이 있는 내용의 안내는 같은 내용이 성공할 때만 지운다.
3. 결과를 모르고 끝난 적이 있는 내용이 거부되면, 거부를 안내에 보이든 칸 아래에 보이든 앞서 보낸 변경이 반영됐는지 모른다는 문장을 안내에 함께 보인다.
4. 찾을 수 없다는 화면에 그런 변경마다 한 문장씩 보인다. 문구는 `screens.md`의 '관리자 상세에서 바뀌는 것'을 따른다.
5. 설계에 없는 예외를 만나면 `docs/conventions/common-handling.md`의 '코드를 쓰다 만난 예외' 표 순서대로 처리한다. `blocked`로 멈출지는 그 표가 정하고, 공통 처리를 따른 것만 그때마다 `common-handling-checks.md`에 적는다(P-FR-017).

## 주의사항

- 하지 마라: 결과를 모르는 변경을 "바꾸지 못했습니다"로 보이기. 이유: 서버가 반영했을 수 있어 운영자가 다시 넣으면 재고가 두 번 바뀐다.
- 하지 마라: 새로 조회한 재고로 반영됐는지를 웹이 판단하기. 이유: 그사이 주문이나 다른 운영자가 바꿨을 수 있다.
- 하지 마라: 다시 보내는 동안 안내를 지우기. 이유: 다시 보낸 것이 거부되면 앞서 보낸 변경을 확인해야 한다는 것이 사라진다.
- 하지 마라: 테스트 이름·주석에 spec·ADR 내부 ID(`F05-…`, `P-FR-…`, `P-SCN-…`)를 쓰기. 이유: spec은 작업 뒤 `_archive`로 옮겨져 코드에서 뜻을 잃는다.
- 하지 마라: `src/api/`, `src/hooks/`, `src/store/`에서 `window`·`document`·`navigator`를 쓰기. 이유: 이 폴더들은 React Native에서 다시 쓴다.
- 하지 마라: `<S>/upstream/`, `docs/architecture.md`, `docs/conventions/`, `docs/adr/`를 고치기. 이유: 가져온 기능 spec은 읽기만 하고, 루트 문서는 모든 step이 끝난 뒤 한 번에 고친다.
- 하지 마라: 관리자 상품의 목록·등록·수정·삭제 동작을 바꾸기. 이유: 이번 작업의 범위가 아니다. 이 동작을 보는 이미 있는 테스트의 기대값도 그대로 둔다.
- 하지 마라: 개발 서버나 백엔드 서버를 띄우거나 실제 서버로 요청을 보내기. 이유: 사용자의 로컬 데이터가 바뀐다. 브라우저 확인은 메인 에이전트가 한다.

## Acceptance Criteria

```bash
npm test -- src/pages/admin
grep -q '반영됐는지 확인하지 못했습니다' src/pages/admin/AdminProductStock.test.tsx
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
