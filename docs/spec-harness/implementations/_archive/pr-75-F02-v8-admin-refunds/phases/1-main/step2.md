# Step 2 — admin-refund-hooks

> **헤더 문자열을 바꾸지 마라.** `## Acceptance Criteria`는 검증 스크립트가 정확히 이 문자열로 찾고,
> 코드블록은 ` ```bash ` 또는 ` ```sh `만 인정한다. 어긋나면 AC가 0개로 읽혀 검증이 실패로 처리된다.

## 목표

목록을 조회하는 hook과 운영자 환불을 보내는 hook을 만든다. 화면은 바뀌지 않는다.

## 관련 문서

> 구현 전에 **읽을** 문서. 확인할 대상은 아래 `## 검증 대상`에 적는다. `<S>`는 `docs/spec-harness/implementations/F02-v8-admin-refunds`다.

- `<S>/common-handling-checks.md` — **먼저 읽는다.** 공통 처리를 따를 때마다 여기 적는다
- `docs/conventions/common-handling.md` — '유형', '코드를 쓰다 만난 예외'
- `docs/conventions/code-structure.md` — 상태 관리, API 호출, 플랫폼 독립 레이어, 관리자 코드, 테스트
- `<S>/verification.md` — 아래 검증 대상의 시나리오 전문과 확인 방법
- `<S>/spec.md` — P-FR-002 ~ P-FR-004, P-FR-008 ~ P-FR-011, '공통 처리로 정한 상황'
- `<S>/data-layer.md` — '요청 규칙 지키기', 'hook', '캐시 · 오프라인'
- `src/api/admin/refunds.ts` — 앞 step의 결과
- `src/hooks/admin/useAdminProducts.ts`, `src/hooks/admin/useAdminStock.ts`와 그 테스트 — 조회의 다시 부르기, 1분 제한, 보낸 회원을 가르는 방식
- `src/hooks/useCart.ts` — 답을 기다리는 요청을 mutation 캐시에서 읽는 방식
- `src/queryClient.ts`, `src/store/authStore.ts`, `src/hooks/useMountedRef.ts` — 기본값, 로그인한 회원, 화면이 떠 있는지

## 검증 대상

> 이 step이 확인하는 시나리오. 괄호에 그 시나리오가 나온 요구사항·완료 기준을 적는다.

- P-SCN-002 hook: 답이 오기 전에 같은 환불로 `retry`를 다시 호출하면 요청이 하나이고 다시 한 호출은 `notSent`로 끝나며, 다른 환불은 나간다. hook이 사라졌다 다시 생겨도 답을 기다리는 환불을 알려 준다 (P-FR-002)
- P-SCN-003 hook: 결과를 모르고 끝난 뒤 1분이 지나도 저절로 다시 나가지 않는다. 인터넷이 끊긴 채 보내면 기다리지 않고 바로 결과를 모르는 것으로 끝난다 (P-FR-003)
- P-SCN-004 운영자 환불보다 먼저 나간 목록 조회의 늦은 답을 쓰지 않는다 (P-FR-004)
- P-SCN-007 확인한 지 1분이 지나면 보내지 않고 결과를 모르는 것으로 끝난다. 로그인 필요 응답 뒤에 다시 보낼 때도 같다 (P-FR-009)
- P-SCN-009 hook: 계약 밖의 응답을 console에 남기되 토큰과 받은 값은 남기지 않는다 (P-FR-011)
- P-SCN-010 hook: 인터넷이 다시 이어지면 목록을 새로 조회한다 (P-FR-014)
- P-SCN-011 hook: 응답 없음과 서버 오류만 3초 간격으로 3번 다시 부르고, 로그인을 이어 가는 요청의 답을 받지 못한 것은 다시 부르지 않는다. 인터넷이 끊긴 채 조회해도 기다리지 않고 같은 순서로 실패한다 (P-FR-014)

## 구현 지시

> 인터페이스와 핵심 제약 위주로 적고 내부 구현은 고정하지 않는다.

1. 위 검증 대상을 `src/hooks/admin/useAdminRefunds.test.ts`에 테스트로 먼저 옮긴다.
2. 인터넷이 끊긴 경우는 `onlineManager.setOnline(false)`로 만들고, 가짜 서버는 `disconnect`로 연결이 바로 끊기게 한다. 테스트가 끝나면 되돌린다.
3. `src/hooks/admin/useAdminRefunds.ts`에 `useAdminRefunds(page)`와 `useRetryAdminRefund()`를 `data-layer.md`의 'hook'대로 만든다.
4. 보내기 전의 중복 확인은 mutation 캐시를 바로 읽는다. `isSending(refundId)`는 바뀌면 화면이 다시 그려지는 값으로 준다.
5. 기다리는 동안 로그인한 회원이 바뀌어도 누른 때의 회원으로 목록을 새로 조회하고 `bySignedInMember`를 가르도록, 회원을 mutation의 변수로 넘긴다.
6. 설계에 없는 예외를 만나면 `docs/conventions/common-handling.md`의 '코드를 쓰다 만난 예외' 표 순서대로 처리한다. `blocked`로 멈출지는 그 표가 정하고, 공통 처리를 따른 것만 그때마다 `common-handling-checks.md`에 적는다(P-FR-015).

## 주의사항

- 하지 마라: 운영자 환불에 `retry`를 켜기. 이유: 사용자가 저절로 다시 보내지 않기로 정했다. 로그인 필요 응답 뒤의 한 번은 `requestData`가 한다.
- 하지 마라: 답을 기다리는 환불을 화면의 state나 ref에만 두기. 이유: 다른 화면에 다녀오면 사라져 같은 환불의 버튼이 열린다.
- 하지 마라: 운영자 환불의 응답을 query 캐시에 넣기. 이유: 대상인지는 서버가 판정한다. 목록은 새로 조회한 것만 보인다.
- 하지 마라: 결과를 돌려주기 전에 새 목록 조회가 끝나기를 기다리기. 이유: 조회가 실패하면 결과 알림이 50초 가까이 늦는다.
- 하지 마라: 테스트 이름·주석에 spec·ADR 내부 ID(`F02-…`, `P-FR-…`, `P-SCN-…`)를 쓰기. 이유: spec은 작업 뒤 `_archive`로 옮겨져 코드에서 뜻을 잃는다.
- 하지 마라: `src/api/`, `src/hooks/`, `src/store/`에서 `window`·`document`·`navigator`를 쓰기. 이유: 이 폴더들은 React Native에서 다시 쓴다.
- 하지 마라: `<S>/upstream/`, `docs/architecture.md`, `docs/conventions/`, `docs/adr/`를 고치기. 이유: 가져온 기능 spec은 읽기만 하고, 루트 문서는 모든 step이 끝난 뒤 한 번에 고친다.
- 하지 마라: 관리자 상품과 재고 화면, 구매자의 취소 동작을 바꾸기. 이유: 이번 작업의 범위가 아니다. 이 동작을 보는 이미 있는 테스트의 기대값도 그대로 둔다.
- 하지 마라: 개발 서버나 백엔드 서버를 띄우거나 실제 서버로 요청을 보내기. 이유: 실제 결제사에 취소가 나갈 수 있다. 브라우저 확인은 메인 에이전트가 한다.

## Acceptance Criteria

```bash
npm test -- src/hooks/admin
test -f src/hooks/admin/useAdminRefunds.test.ts
npm test
npm run lint
npm run build
git diff --quiet "$(git merge-base develop HEAD)" -- docs/architecture.md docs/conventions docs/adr
# expect: 1
grep -rnE '\b(window|document|navigator)\b' src/api src/hooks src/store --include='*.ts' --exclude='*.test.ts'
# expect: 1
grep -rnE 'F02-|P-FR-|P-SCN-' src
# expect: 1
grep -rnE "(from |import\()'[^']*/admin(/|')" src --include='*.ts' --include='*.tsx' --exclude='*.test.ts' --exclude='*.test.tsx' --exclude-dir=admin --exclude-dir=test | grep -v '^src/router/index.tsx:'
```
