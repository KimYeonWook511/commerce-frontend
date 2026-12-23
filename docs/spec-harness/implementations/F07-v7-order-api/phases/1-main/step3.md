# Step 3 — restored-order-sheet

> **헤더 문자열을 바꾸지 마라.** `## Acceptance Criteria`는 검증 스크립트가 정확히 이 문자열로 찾고,
> 코드블록은 ` ```bash ` 또는 ` ```sh `만 인정한다. 어긋나면 AC가 0개로 읽혀 검증이 실패로 처리된다.

## 목표

뒤로 가기로 되살아난 주문서와, 로그인하고 돌아온 주문서가 새로 연 주문서처럼 시작하게 한다.

## 관련 문서

> 구현 전에 **읽을** 문서. 확인할 대상은 아래 `## 검증 대상`에 적는다.

- `docs/spec-harness/implementations/F07-v7-order-api/common-handling-checks.md` — **먼저 읽는다.** 공통 처리를 따를 때마다 여기 적는다
- `docs/conventions/common-handling.md` — '유형', '코드를 쓰다 만난 예외'
- `docs/conventions/code-structure.md` — 상태 관리, API 호출, 데모 단계, 플랫폼 독립 레이어, 테스트
- `docs/spec-harness/implementations/F07-v7-order-api/verification.md` — 아래 검증 대상의 시나리오 전문과 확인 방법
- `docs/spec-harness/implementations/F07-v7-order-api/screens.md` — '화면별 상태'와 그 아래 목록
- `docs/spec-harness/implementations/F07-v7-order-api/spec.md` — P-FR-001, P-FR-009
- `src/pages/orders/CancelResultPage.tsx`, `src/pages/orders/CancelResultPage.test.tsx` — `useRestoreCount`와 되살아난 화면의 테스트
- `src/pages/orders/OrderSheetPage.tsx`, `src/router/guards/MemberOnly.tsx`, `src/components/auth/returnTo.ts`
- `src/test/app.tsx`, `src/test/orders.ts`

## 검증 대상

> 이 step이 확인하는 시나리오. 괄호에 그 시나리오가 나온 요구사항·완료 기준을 적는다. 테스트로는 이 요약이 아니라 `verification.md`에 적힌 조건과 결과 가운데 이 step이 만드는 부분에 해당하는 것을 빠짐없이 옮긴다.

- P-SCN-001 화면: 주문서나 결제 화면에서 로그인이 끝난 뒤 같은 회원으로 로그인하면 고른 상품이 남은 그 화면으로 돌아오고 주문 생성이 저절로 나가지 않는다 (P-FR-001, F07-FR-015)
- P-SCN-005 화면: 새로고침·뒤로 가기·앞으로 가기를 하면 같은 상품·수량이 보이고 로딩이 끝나며, 그 뒤의 주문 생성은 새 주문 멱등 키로 나간다. 되살아난 주문서도 진행 중인 주문을 다시 조회하고 새 주문 멱등 키를 쓴다 (P-FR-009, F07-FR-007, F07-FR-019)
- F07-SCN-033 새로고침과 뒤로 가기로 돌아온 주문서에도 진행 중인 주문의 안내가 보인다 (F07-FR-017, F07-SC-008)
- P-SCN-008 `npm run build`, `npm run lint`, `npm test`가 통과한다

## 구현 지시

> 인터페이스와 핵심 제약 위주로 적고 내부 구현은 고정하지 않는다.

1. 위 검증 대상을 화면 테스트로 먼저 옮긴다. 되살아난 화면은 `persisted`가 `true`인 `pageshow` 이벤트로 만들고, `persisted`가 `false`면 새로 그리지 않는 것도 확인한다.
2. `useRestoreCount`를 `CancelResultPage.tsx`에서 `src/components/layout/useRestoreCount.ts`로 옮겨 두 화면이 함께 쓴다. 취소 결과 화면의 동작은 그대로다.
3. 주문서의 `key`에 되살아난 횟수를 더한다. 주문서가 새로 그려질 때 새 주문 멱등 키를 만들고 진행 중인 주문을 다시 조회하는 동작은 지금 코드에 이미 있다.
4. 설계에 없는 예외를 만나면 `docs/conventions/common-handling.md`의 '코드를 쓰다 만난 예외' 표 순서대로 처리한다. `blocked`로 멈출지는 그 표가 정하고, 공통 처리를 따른 것만 그때마다 `common-handling-checks.md`에 적는다.

## 주의사항

- 하지 마라: 되살아난 때 페이지를 `reload`하기. 이유: 고른 상품은 남지만 화면이 한 번 비고, React Native 앱에서 다시 쓸 수 없는 방법이다.
- 하지 마라: 화면에 보이는 것이 그대로인 기존 테스트의 단언을 지우거나 약하게 바꾸기. 준비 코드(가짜 서버의 답)만 바꾼다. 이유: 이 연결로 바뀌는 것은 데이터가 오는 곳이지 화면의 동작이 아니다.
- 하지 마라: 서버에서 받은 `code`나 응답 값, 토큰, 이메일, 결제 키를 오류 메시지나 console에 넣기. 이유: 남의 눈에 보이는 곳에 개인정보와 결제 정보가 남는다.
- 하지 마라: `src/api/`, `src/hooks/`, `src/store/`, `src/mocks/`에서 `window`·`document`·`navigator`를 쓰기. 이유: 이 폴더들은 React Native에서 다시 쓴다.
- 하지 마라: 테스트 이름·주석에 spec·ADR 내부 ID(`F07-…`, `F01-…`, `P-FR-…`, `P-SCN-…`)를 쓰기. 이유: spec은 작업 뒤 `_archive`로 옮겨져, 코드에 남은 ID가 무엇을 가리키는지 알기 어려워진다.
- 하지 마라: `docs/spec-harness/implementations/F07-v7-order-api/upstream/`을 고치기. 이유: 가져온 기능 spec은 읽기만 한다.
- 하지 마라: `docs/architecture.md`, `docs/conventions/`, `docs/adr/`, `CLAUDE.md`를 고치기. 이유: 루트 문서는 모든 step이 끝난 뒤 한 번에 고친다.
- 하지 마라: 개발 서버나 백엔드 서버를 띄우거나 실제 서버와 결제사로 요청을 보내기. 이유: 사용자의 로컬 데이터가 바뀐다. 브라우저 확인은 메인 에이전트가 한다.
- 하지 마라: `.env.development.local`을 읽거나 고치거나 출력하기. 이유: 사용자의 키가 들어 있다.

## Acceptance Criteria

```bash
npm test -- src/pages/orders src/router
npm test
npm run build
npm run lint
test -f src/components/layout/useRestoreCount.ts
# expect: 1
grep -n 'function useRestoreCount' src/pages/orders/CancelResultPage.tsx
grep -n 'useRestoreCount' src/pages/orders/OrderSheetPage.tsx
# expect: 1
grep -rnE "from '.*/mocks/" src/pages src/components --include='*.tsx' --include='*.ts' --exclude='*.test.tsx' --exclude='*.test.ts'
# expect: 1
grep -rnE '\b(window|document|navigator)\b' src/api src/hooks src/store src/mocks --include='*.ts' --exclude='*.test.ts'
# expect: 1
grep -rnE 'F0[0-9]-|P-FR-|P-SCN-' src
```
