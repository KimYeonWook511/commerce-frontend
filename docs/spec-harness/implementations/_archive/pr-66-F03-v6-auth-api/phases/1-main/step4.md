# Step 4 — login-lifecycle

> **헤더 문자열을 바꾸지 마라.** `## Acceptance Criteria`는 검증 스크립트가 정확히 이 문자열로 찾고,
> 코드블록은 ` ```bash ` 또는 ` ```sh `만 인정한다. 어긋나면 AC가 0개로 읽혀 검증이 실패로 처리된다.

## 목표

로그아웃을 서버에 보내고, 앱을 열 때 로그인이 이어지는지 확인하고, 다른 탭의 변경을 바로 따른다.

## 관련 문서

> 구현 전에 **읽을** 문서. 확인할 대상은 아래 `## 검증 대상`에 적는다.

- `docs/spec-harness/implementations/F03-v6-auth-api/common-handling-checks.md` — **먼저 읽는다.** 공통 처리를 따를 때마다 여기 적는다
- `docs/conventions/common-handling.md` — '코드를 쓰다 만난 예외'
- `docs/conventions/code-structure.md` — 상태 관리, API 호출, 플랫폼 독립 레이어, 테스트
- `docs/spec-harness/implementations/F03-v6-auth-api/verification.md` — 아래 검증 대상의 시나리오 전문과 확인 방법
- `docs/spec-harness/implementations/F03-v6-auth-api/spec.md` — '정상 흐름' 4·5·8, P-FR-003, P-FR-005, P-FR-011, '공통 처리로 정한 상황', Edge Cases
- `docs/spec-harness/implementations/F03-v6-auth-api/screens.md` — '화면별 상태'의 헤더와 모든 화면, 모바일 메뉴
- `docs/spec-harness/implementations/F03-v6-auth-api/data-layer.md` — '재발급'의 잠금 연결, '요청 규칙 지키기'의 로그아웃, 'hook'
- `docs/spec-harness/implementations/F03-v6-auth-api/adr.md` — ADR-L1, ADR-L2
- `src/api/session.ts`, `src/hooks/useAuth.ts`, `src/router/index.tsx`, `src/components/layout/Header.tsx` — 앞 step이 만든 것
- `src/hooks/usePayments.ts`, `src/components/order/CancelOrderControl.tsx` — mutation key로 처리 중을 보고, 화면이 사라진 뒤에도 알리는 방식
- `src/router/index.test.tsx`, `src/pages/payments/PaymentResultPage.test.tsx` — `routes`를 그리는 기존 테스트

## 검증 대상

> 이 step이 확인하는 시나리오. 괄호에 그 시나리오가 나온 요구사항·완료 기준을 적는다.

- F03-SCN-014 앱을 열 때의 첫 재발급이 `navigator.locks`의 잠금 안에서 나간다 (F03-FR-007, F03-FR-009, F03-SC-003)
- F03-SCN-015 저장된 회원이 있으면 재발급의 답이 오기 전에도 로그인이 필요한 화면이 열린다 (F03-FR-007, F03-SC-003)
- F03-SCN-022 로그아웃의 성공 응답을 받으면 로그인하지 않은 상태가 되고 다시 로그인할 수 있다. 쿠키는 브라우저에서 확인한다 (F03-FR-010, F03-SC-001, F03-SC-004)
- F03-SCN-027 로그아웃이 실패하는 동안 로그인된 것으로 보이고, 3번 다시 보낸 뒤에도 안 되면 로그아웃하지 못했다고 보인다 (F03-FR-010)
- F03-SCN-028, F03-SCN-029 다른 탭에서 로그아웃하거나 회원이 바뀌면 로그인이 필요한 화면의 내용이 사라진다 (F03-FR-011)
- F03-SCN-039 재발급이 계속 실패해도 로그인 화면으로 가지 않는다 (F03-FR-015, F03-SC-003)
- F03-SCN-052 로그아웃이 `LOGIN_UNAVAILABLE`을 받다가 다시 보낸 것이 성공하면 로그아웃된다 (F03-FR-010, F03-FR-018, F03-SC-004)
- P-SCN-001 로그아웃하면 저장한 기록이 모두 없어진다 (P-FR-004)
- P-SCN-003 저장된 회원이 있으면 앱을 열 때 재발급이 나가고, 없으면 나가지 않는다 (P-FR-005)
- P-SCN-006 재발급이 끝내 결과를 모르면 로그인을 확인하지 못했다는 안내가 보인다 (P-FR-007, P-FR-011)
- P-SCN-007 로그아웃을 다시 보내기 전에 이미 로그아웃했거나 로그인이 바뀌었으면 더 보내지 않는다. 안내가 보이지 않고 바뀐 로그인은 남는다 (F03-FR-011)
- P-SCN-008 로그아웃을 연달아 눌러도 요청은 하나다. 다른 화면으로 옮겨도 버튼이 막혀 있고, 실패하면 안내가 보인다 (P-FR-011)
- P-SCN-014 재발급의 답이 오지 않는 동안에도 주문서 → 결제창 → 결제 결과 → 주문 내역에서 뒤로 가기·앞으로 가기·새로고침을 하면 로그인 화면으로 가지 않고 로딩이 끝난다 (P-FR-003)
- P-SCN-018 로그인이 필요한 화면에서 로그아웃하면 로그인 화면으로 가고, 상품 화면이면 그대로 있다 (정상 흐름 5)
- P-SCN-019 다른 탭에서 로그아웃하거나 회원이 바뀐 뒤 뒤로 와 되살아난 화면도 바뀐 상태로 보인다 (F03-FR-011)

## 구현 지시

> 인터페이스와 핵심 제약 위주로 적고 내부 구현은 고정하지 않는다.

1. 위 검증 대상을 `src/components/auth/AuthRoot.test.tsx`와 `src/components/layout/Header.test.tsx`에 테스트로 먼저 옮긴다. 결제 흐름의 뒤로 가기·앞으로 가기·새로고침은 `src/router/index.test.tsx`에 더한다. 다른 탭은 `localStorage`의 기록을 바꾸고 `storage` 이벤트를 손으로 보내 흉내 낸다. 되살아난 화면과 숨었다가 다시 보인 화면은 기록만 바꾼 뒤 `storage` 이벤트 없이 `pageshow`·`visibilitychange` 이벤트를 손으로 보내 확인한다. 로그아웃을 다시 보내기 직전의 확인도 기록만 바꾸고 `storage` 이벤트는 보내지 않는다.
2. `src/hooks/useAuth.ts`에 `useLogout`과 `useRestoreLogin`을 `data-layer.md`의 'hook'과 '요청 규칙 지키기'대로 만든다. `useLogout`은 어느 화면의 헤더에서든 처리 중인지 알 수 있어야 하고, 처리하는 동안 헤더가 새로 그려져도 요청이 하나여야 한다. 다시 보내기는 탭이 가려져도 정한 횟수로 끝나야 하므로 TanStack Query의 `retry`를 쓰지 않고 보내는 함수 안에서 반복한다. `focusManager.setFocused(false)`로 탭이 가려진 상태를 만들어도 다시 보내기가 끝까지 가는 것을 테스트로 확인한다. `useLogout`의 결과는 성공, 결과를 모름, 멈춤(다시 보내기 전에 로그인이 바뀌었거나 없어져 그만둔 것) 셋으로 가른다.
3. `src/components/auth/AuthRoot.tsx`를 만들어 `src/router/index.tsx`의 모든 경로를 감싼다. 앱을 열 때 한 번 로그인을 확인하고, `storage`와 `pageshow` 이벤트를 받을 때와 숨었던 화면이 다시 보일 때 `syncFromStorage`를 부른다. 확인이 끝나기를 기다리지 않고 자식을 그린다.
4. `AuthRoot.tsx`를 불러올 때, 첫 재발급보다 먼저 `setReissueLock`으로 `navigator.locks`를 넣는다. 브라우저에 `navigator.locks`가 없으면 넣지 않는다.
5. 알림은 component가 `sonner`로 띄운다. 헤더가 화면을 옮기며 새로 그려져도 로그아웃 실패의 알림이 한 번 보여야 한다.
6. `routes`를 그리는 기존 테스트는 이제 앱을 열 때 재발급을 보낸다. 가짜 인증 서버가 답하게 하고, 실제 네트워크로 나가는 요청이 없게 한다.
7. 설계에 없는 예외를 만나면 `docs/conventions/common-handling.md`의 '코드를 쓰다 만난 예외' 표 순서대로 처리한다. `blocked`로 멈출지는 그 표가 정하고, 공통 처리를 따른 것만 그때마다 `common-handling-checks.md`에 적는다.

## 주의사항

- 하지 마라: 재발급의 답을 기다리느라 화면을 비우거나 로딩을 보이기. 이유: 서버가 답하지 않으면 결제창에서 돌아온 회원이 로딩에 갇힌다.
- 하지 마라: 로그아웃의 성공 응답을 받기 전에 로그아웃된 것으로 보이기. 이유: 쿠키가 남아 있어 새로고침하면 다시 로그인된다.
- 하지 마라: 멈춘 로그아웃에서 `endLogin`을 부르거나 알림을 띄우기. 이유: 그사이 새로 한 로그인이 끝난다.
- 하지 마라: 로그아웃을 다시 보내기 전에 회원 번호만 비교하기. 이유: 같은 회원이 다시 로그인한 것을 가리지 못한다. `loginId`로 비교한다.
- 하지 마라: 비밀번호, 토큰, 이메일을 console, 오류 메시지, 테스트의 스냅숏에 남기기. 이유: 남이 읽을 수 있는 곳에 비밀 값이 남는다. 테스트의 이메일은 `example.com` 주소만 쓴다.
- 하지 마라: `src/api/`, `src/hooks/`, `src/store/`에서 `window`·`document`·`navigator`를 쓰거나, `localStorage`를 `src/store/authStore.ts`와 이미 쓰고 있는 두 store 밖에서 쓰기. 이유: 세 폴더는 React Native에서 다시 쓴다.
- 하지 마라: 테스트 이름·주석에 spec·ADR 내부 ID(`F03-…`, `P-FR-…`, `P-SCN-…`, `ADR-L…`)를 쓰기. 이유: spec은 작업 뒤 `_archive`로 옮겨져 코드에서 뜻을 잃는다.
- 하지 마라: `docs/spec-harness/implementations/F03-v6-auth-api/upstream/`과 `src/mocks/`의 테스트 아닌 파일을 고치기. 이유: 가져온 기능 spec은 읽기만 하고, mock 화면은 전과 같이 동작해야 한다.
- 하지 마라: `docs/architecture.md`, `docs/conventions/`, `docs/adr/`를 고치기. 이유: 루트 문서는 모든 step이 끝난 뒤 한 번에 고친다.
- 하지 마라: 개발 서버나 백엔드 서버를 띄우거나 실제 서버로 요청을 보내기. 이유: 사용자의 로컬 데이터가 바뀐다. 브라우저 확인은 메인 에이전트가 한다.

## Acceptance Criteria

```bash
npm test -- src/components/auth src/components/layout/Header.test.tsx src/router
npm test
npm run build
npm run lint
test -f src/components/auth/AuthRoot.test.tsx
grep -n "AuthRoot" src/router/index.tsx
# expect: 1
grep -rnE "from '(sonner|react-router-dom)'" src/hooks/useAuth.ts
# expect: 1
grep -rnE '\b(window|document|navigator)\b' src/api src/hooks src/store --include='*.ts' --exclude='*.test.ts'
git diff --quiet "$(git merge-base develop HEAD)" -- src/mocks ':(exclude)src/mocks/*.test.ts'
```
