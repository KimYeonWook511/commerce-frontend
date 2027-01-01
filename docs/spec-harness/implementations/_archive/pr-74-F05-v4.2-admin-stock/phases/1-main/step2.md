# Step 2 — admin-stock-hooks

> **헤더 문자열을 바꾸지 마라.** `## Acceptance Criteria`는 검증 스크립트가 정확히 이 문자열로 찾고,
> 코드블록은 ` ```bash ` 또는 ` ```sh `만 인정한다. 어긋나면 AC가 0개로 읽혀 검증이 실패로 처리된다.

## 목표

재고와 이력을 조회하고, 재고 멱등 키를 계약대로 기억하며 늘리기·줄이기를 보내는 hook을 만든다. 화면은 바뀌지 않는다.

## 관련 문서

> 구현 전에 **읽을** 문서. 확인할 대상은 아래 `## 검증 대상`에 적는다. `<S>`는 `docs/spec-harness/implementations/F05-v4.2-admin-stock`다.

- `<S>/common-handling-checks.md` — **먼저 읽는다.** 공통 처리를 따를 때마다 여기 적는다
- `docs/conventions/common-handling.md` — '유형', '코드를 쓰다 만난 예외'
- `docs/conventions/code-structure.md` — 상태 관리, API 호출, 플랫폼 독립 레이어, 관리자 코드, 테스트
- `<S>/verification.md` — 아래 검증 대상의 시나리오 전문과 확인 방법
- `<S>/spec.md` — P-FR-002 ~ P-FR-006, P-FR-009, P-FR-010
- `<S>/data-layer.md` — '요청 규칙 지키기', 'hook', '캐시 · 오프라인'
- `<S>/upstream/contract.md` — '식별'
- `src/api/admin/stocks.ts` — 앞 step의 결과
- `src/hooks/admin/useAdminProducts.ts`와 그 테스트 — 조회의 다시 부르기, 1분 제한, 보낸 회원을 가르는 방식
- `src/queryClient.ts`, `src/store/authStore.ts`, `src/api/memberRequest.ts` — 기본값, 로그인한 회원, `RequestAbandonedError`

## 검증 대상

> 이 step이 확인하는 시나리오. 괄호에 그 시나리오가 나온 요구사항·완료 기준을 적는다.

- F05-SCN-007 늘리기인지 줄이기인지, 사유, 수량, 메모 가운데 하나만 달라도 다른 키를, 메모의 앞뒤 공백만 다르면 같은 키를 쓴다. 결과를 모른 적이 없는 내용이 거부된 뒤에는 새 키다 (F05-FR-005, P-FR-003)
- F05-SCN-015 hook: 결과를 모르고 끝난 내용은 다른 변경을 보낸 뒤에도, 거부를 받은 뒤에도 같은 키를 쓰고, 성공한 뒤에는 새 키를 쓴다 (F05-FR-005, F05-SC-003, P-FR-003)
- P-SCN-002 hook: 답이 오기 전에 같은 내용으로 다시 부르면 요청이 하나이고, 내용이 다르면 둘 다 나간다 (P-FR-002)
- P-SCN-004 hook: 변경이 끝나면 먼저 나간 재고·이력 조회의 늦은 답을 쓰지 않는다 (P-FR-005)
- P-SCN-006 hook: 계약 밖의 응답을 console에 남기되 토큰과 받은 값은 남기지 않는다 (P-FR-007)
- P-SCN-008 확인 창에서 확인한 지 1분이 지나면 보내지 않고 `unknown`으로 끝나며, 로그인 필요 응답 뒤에 한 번 다시 보낼 때도 같다. 같은 내용을 다시 보내면 같은 키다 (P-FR-009)

## 구현 지시

> 인터페이스와 핵심 제약 위주로 적고 내부 구현은 고정하지 않는다.

1. 위 검증 대상을 `src/hooks/admin/useAdminStock.test.ts`에 테스트로 먼저 옮긴다. '요청 규칙 지키기'의 둘째 표는 칸마다 테스트를 둔다.
2. `src/hooks/admin/useAdminStock.ts`에 `data-layer.md`의 hook 넷을 만든다. 재고 멱등 키는 `uuid`로 만들고 화면마다 ref에 기억한다.
3. `change`는 던지지 않고 결과를 돌려주며 `bySignedInMember`, `isOnScreen`, `isEarlierUnknown`을 싣는다. 먼저 나간 조회를 버리고 새 조회를 시작한 뒤에 돌려준다.
4. `isSending(change)`는 그 내용이 답을 기다리는지를, 바뀌면 화면이 다시 그려지는 값으로 준다.
5. 설계에 없는 예외를 만나면 `docs/conventions/common-handling.md`의 '코드를 쓰다 만난 예외' 표 순서대로 처리한다. `blocked`로 멈출지는 그 표가 정하고, 공통 처리를 따른 것만 그때마다 `common-handling-checks.md`에 적는다(P-FR-017).

## 주의사항

- 하지 마라: 늘리기·줄이기를 저절로 다시 보내기. 이유: 사용자가 정했다. 로그인 필요 응답 뒤의 한 번은 `requestData`가 한다.
- 하지 마라: 메모를 `trim()`으로 다듬기. 이유: 계약의 공백은 U+0020뿐이라, 탭이나 전각 공백까지 떼면 서버가 다르게 본 내용을 웹이 같다고 본다.
- 하지 마라: 거부를 받았다고 결과를 모르고 끝난 적이 있는 키를 지우기. 이유: 앞서 보낸 것이 반영됐을 수 있어, 새 키로 보내면 재고가 두 번 바뀐다.
- 하지 마라: 재고 멱등 키를 저장소나 전역 store에 두기. 이유: 관리자 상세를 다시 열면 그 키를 쓰지 않는다고 계약이 정했다.
- 하지 마라: 응답에 실린 수량을 query 캐시에 넣기. 이유: 지금 재고 수량과 다를 수 있다.
- 하지 마라: 테스트 이름·주석에 spec·ADR 내부 ID(`F05-…`, `P-FR-…`, `P-SCN-…`)를 쓰기. 이유: spec은 작업 뒤 `_archive`로 옮겨져 코드에서 뜻을 잃는다.
- 하지 마라: `src/api/`, `src/hooks/`, `src/store/`에서 `window`·`document`·`navigator`를 쓰기. 이유: 이 폴더들은 React Native에서 다시 쓴다.
- 하지 마라: `<S>/upstream/`, `docs/architecture.md`, `docs/conventions/`, `docs/adr/`를 고치기. 이유: 가져온 기능 spec은 읽기만 하고, 루트 문서는 모든 step이 끝난 뒤 한 번에 고친다.
- 하지 마라: 관리자 상품의 목록·등록·수정·삭제 동작을 바꾸기. 이유: 이번 작업의 범위가 아니다. 이 동작을 보는 이미 있는 테스트의 기대값도 그대로 둔다.
- 하지 마라: 개발 서버나 백엔드 서버를 띄우거나 실제 서버로 요청을 보내기. 이유: 사용자의 로컬 데이터가 바뀐다. 브라우저 확인은 메인 에이전트가 한다.

## Acceptance Criteria

```bash
npm test -- src/hooks/admin
test -f src/hooks/admin/useAdminStock.test.ts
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
