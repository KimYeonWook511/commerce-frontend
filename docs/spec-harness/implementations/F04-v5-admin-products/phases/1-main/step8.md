# Step 8 — admin-lazy-loading

> **헤더 문자열을 바꾸지 마라.** `## Acceptance Criteria`는 검증 스크립트가 정확히 이 문자열로 찾고,
> 코드블록은 ` ```bash ` 또는 ` ```sh `만 인정한다. 어긋나면 AC가 0개로 읽혀 검증이 실패로 처리된다.

## 목표

관리자 화면의 코드를 운영자가 관리자 주소에 들어갈 때만 내려받는다.

## 관련 문서

> 구현 전에 **읽을** 문서. 확인할 대상은 아래 `## 검증 대상`에 적는다. `<S>`는 `docs/spec-harness/implementations/F04-v5-admin-products`다.

- `<S>/common-handling-checks.md` — **먼저 읽는다.** 공통 처리를 따를 때마다 여기 적는다
- `docs/conventions/common-handling.md` — '유형', '코드를 쓰다 만난 예외'
- `docs/conventions/code-structure.md` — 상태 관리, API 호출, 플랫폼 독립 레이어, 테스트
- `<S>/verification.md` — 아래 검증 대상의 시나리오 전문과 확인 방법
- `<S>/spec.md` — P-FR-001, P-FR-002
- `<S>/plan.md` — '구조 결정'에서 관리자 화면을 내려받는 방법과 머리글의 주소
- `<S>/screens.md` — '관리자 코드를 내려받는 동안'
- `src/router/index.tsx`, `src/router/index.test.tsx`, `src/router/guards/AdminRoute.tsx`, `src/pages/ErrorPage.tsx`, `src/pages/admin/`, `src/test/app.tsx`

## 검증 대상

> 이 step이 확인하는 시나리오. 괄호에 그 시나리오가 나온 요구사항·완료 기준을 적는다.

- P-SCN-017 구매자 화면과 운영자가 아닌 회원의 관리자 주소에서는 내려받지 않고, 운영자가 열면 내려받는다. 내려받는 동안과 실패했을 때의 화면이 보인다 (P-FR-001)
- F04-SCN-026 로그인하지 않은 사람과 운영자가 아닌 회원이 관리자 주소 넷(목록, 등록, 상세, 재고)을 열면 관리자 코드도 요청도 나가지 않는다 (F04-FR-013)
- P-FR-002 관리자 폴더 밖에서는 라우터만 관리자 코드를 가져온다. 검색으로 확인한다

## 구현 지시

> 인터페이스와 핵심 제약 위주로 적고 내부 구현은 고정하지 않는다.

1. 위 검증 대상을 `src/router/`의 테스트로 먼저 옮긴다. 내려받기 실패는 가져오는 모듈을 대역으로 바꿔 만든다. 관리자 화면에서 난 다른 오류는 지금처럼 `ErrorPage`가 받는 것도 확인한다.
2. `src/pages/admin/index.ts`가 관리자 화면 넷(목록, 등록, 상세, 재고)을 내보내고, 라우터는 이 파일 하나를 `React.lazy`로 가져온다. 내려받기는 `AdminRoute`가 운영자를 확인한 안쪽에서 시작한다.
3. 내려받는 동안 스피너(`role="status"`, "불러오는 중")를 보인다. 실패하면 구분되는 종류의 오류로 던지고, "화면을 불러오지 못했습니다."와 페이지를 다시 여는 "새로고침"을 보인다.
4. 화면이 나중에 뜨게 되어 깨진 기존 테스트는 기다리는 방법만 고치고 단언은 바꾸지 않는다. 고칠 곳이 많으면 `src/test/`의 도구에 모은다.
5. 설계에 없는 예외를 만나면 `docs/conventions/common-handling.md`의 '코드를 쓰다 만난 예외' 표 순서대로 처리한다. `blocked`로 멈출지는 그 표가 정하고, 공통 처리를 따른 것만 그때마다 `common-handling-checks.md`에 적는다.

## 주의사항

- 하지 마라: 라우터의 `lazy` 속성을 쓰기. 이유: 가드가 판정하기 전에 내려받는다.
- 하지 마라: 화면마다 파일을 나누기. 이유: 상품을 고치러 가다가 내려받기에 실패할 수 있다.
- 하지 마라: 실패하면 저절로 새로고침하기. 이유: 계속 실패하면 끝없이 다시 열린다.
- 하지 마라: 테스트 이름·주석에 spec·ADR 내부 ID(`F04-…`, `P-FR-…`, `P-SCN-…`)를 쓰기. 이유: spec은 작업 뒤 `_archive`로 옮겨져 코드에서 뜻을 잃는다.
- 하지 마라: `src/api/`, `src/hooks/`, `src/store/`에서 `window`·`document`·`navigator`를 쓰기. 이유: 이 폴더들은 React Native에서 다시 쓴다.
- 하지 마라: `src/pages/admin/AdminStocksPage.tsx`, `<S>/upstream/`, `docs/architecture.md`, `docs/conventions/`, `docs/adr/`를 고치기. 이유: 재고 화면은 다른 작업이 맡고, 가져온 기능 spec은 읽기만 하며, 루트 문서는 모든 step이 끝난 뒤 한 번에 고친다.
- 하지 마라: 개발 서버나 백엔드 서버를 띄우거나 실제 서버로 요청을 보내기. 이유: 사용자의 로컬 데이터가 바뀐다. 브라우저 확인은 메인 에이전트가 한다.

## Acceptance Criteria

```bash
npm test -- src/router src/pages/admin
test -f src/pages/admin/index.ts
grep -rq '화면을 불러오지 못했습니다' src/router --include='*.test.tsx'
# expect: 1
grep -nE "from '[^']*/admin(/|')" src/router/index.tsx
npm run build
grep -rlq '판매 상태를 선택해 주세요' dist/assets
# expect: 1
grep -l '판매 상태를 선택해 주세요' $(grep -oE 'assets/[^"]+\.js' dist/index.html | sed 's#^#dist/#')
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
