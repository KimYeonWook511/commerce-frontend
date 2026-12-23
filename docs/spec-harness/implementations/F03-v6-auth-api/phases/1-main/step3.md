# Step 3 — login-and-signup-screens

> **헤더 문자열을 바꾸지 마라.** `## Acceptance Criteria`는 검증 스크립트가 정확히 이 문자열로 찾고,
> 코드블록은 ` ```bash ` 또는 ` ```sh `만 인정한다. 어긋나면 AC가 0개로 읽혀 검증이 실패로 처리된다.

## 목표

로그인·가입 화면을 서버에 연결해 실패마다 정한 안내를 보이고, 로그인한 뒤 보던 화면으로 돌아가게 한다. 일반 회원이 관리자 화면을 열면 권한이 없다고 보인다.

## 관련 문서

> 구현 전에 **읽을** 문서. 확인할 대상은 아래 `## 검증 대상`에 적는다.

- `docs/spec-harness/implementations/F03-v6-auth-api/common-handling-checks.md` — **먼저 읽는다.** 공통 처리를 따를 때마다 여기 적는다
- `docs/conventions/common-handling.md` — '코드를 쓰다 만난 예외'
- `docs/conventions/code-structure.md` — 상태 관리, API 호출, 플랫폼 독립 레이어, 테스트
- `docs/spec-harness/implementations/F03-v6-auth-api/verification.md` — 아래 검증 대상의 시나리오 전문과 확인 방법
- `docs/spec-harness/implementations/F03-v6-auth-api/spec.md` — '정상 흐름' 1·2·3·6·7, P-FR-001, P-FR-008~P-FR-011, '공통 처리로 정한 상황', Edge Cases
- `docs/spec-harness/implementations/F03-v6-auth-api/screens.md` — '화면 흐름', '돌아갈 화면', '앞 회원의 것이 보이지 않게'의 `PrivateRoute`, '화면별 상태', '계약 오류 → 화면 반응'
- `docs/spec-harness/implementations/F03-v6-auth-api/data-layer.md` — '실패 분류', 'hook'
- `src/hooks/useAuth.ts`, `src/pages/auth/LoginPage.tsx`, `src/pages/auth/SignupPage.tsx`, `src/router/index.tsx`, `src/router/guards/`, `src/pages/NotFoundPage.tsx`
- `src/components/layout/Header.tsx`, `src/components/cart/useCartAddition.ts`, `src/pages/products/ProductDetailPage.tsx` — 로그인 화면으로 보내는 곳
- `src/router/index.test.tsx`, `src/test/render.tsx` — 화면을 오가는 테스트 방식

## 검증 대상

> 이 step이 확인하는 시나리오. 괄호에 그 시나리오가 나온 요구사항·완료 기준을 적는다.

- F03-SCN-001 가입 응답을 받으면 로그인된 것으로 보인다 (F03-FR-001, F03-FR-006, F03-SC-001, F03-SC-006)
- F03-SCN-021 로그인이 끝나면 로그인이 필요한 화면은 로그인 화면으로 가고 상품 화면은 그대로 보인다 (F03-FR-009)
- F03-SCN-029 취소 결과 화면을 보는 동안 다른 회원으로 바뀌면 앞 회원의 환불 금액이 보이지 않는다. 이 화면은 받은 값을 안에 기억하므로 새로 그려야 값이 사라진다. 로그아웃을 거치면 로그인 화면으로 옮겨 가 이를 확인할 수 없으므로, 테스트에서는 로그아웃 없이 바로 다른 회원으로 바꾼다. 다른 탭에서 바뀐 경우는 Step 4에서 확인한다 (F03-FR-011, P-FR-013)
- F03-SCN-031 다른 회원으로 로그인하면 상품 목록으로 가고, 하려던 요청을 저절로 보내지 않는다 (F03-FR-011)
- F03-SCN-037 `MEMBER_CREATED_WITHOUT_LOGIN`이면 로그인 화면에 가입됐으니 로그인하라는 안내와 적은 이메일이 보이고, 로그인하면 가입 화면으로 오기 전에 보던 화면으로 간다. 뒤로 가기로 다시 열면 이메일이 없다 (F03-FR-014, P-FR-008)
- F03-SCN-038 가입의 응답이 없거나 `INTERNAL_ERROR`면 결과를 단정하지 않는 안내와 로그인 링크가 보이고 다시 가입할 수 있다 (F03-FR-014)
- F03-SCN-045 로그인한 채 로그인·가입 화면을 열면 상품 목록으로 간다. 로그아웃하면 열린다 (F03-FR-017)
- F03-SCN-046 로그인이 끝난 화면에서 다른 회원으로 로그인하거나 가입하면 상품 목록이 보인다. 뒤로 가기로 여는 주문서는 Step 5에서 확인한다 (F03-FR-011)
- F03-SCN-050 `LOGIN_UNAVAILABLE`이면 잠시 뒤 다시 하라고 보이고 이메일은 남고 비밀번호는 비며, 저절로 다시 보내지 않는다 (F03-FR-018, P-FR-009)
- F03-SCN-054 로그인의 응답이 없거나 `INTERNAL_ERROR`거나 계약에 없는 응답이면 로그인하지 못했으니 다시 하라고 보이고, 이메일은 남고 비밀번호는 빈다 (F03-FR-015, P-FR-009)
- F03-SCN-056 형식이 다른 이메일과 짧은 비밀번호로도 로그인을 보낸다 (F03-FR-004)
- F03-SCN-060 `INVALID_REQUEST`의 사유가 그 칸에 보이고 입력한 값이 남으며, 빈칸은 보내지 않고 이유가 보인다 (F03-FR-003, F03-FR-004)
- F03-SCN-061 이메일 칸에 이미 가입된 이메일이라고 보이고 입력한 값이 남는다 (F03-FR-002, F03-SC-005)
- F03-SCN-062 이메일이나 비밀번호가 맞지 않는다고 보이고 입력한 값이 남는다 (F03-FR-004)
- F03-SCN-063 일반 회원이 관리자 화면을 열면 권한이 없다고 보인다 (F03-FR-012, F03-SC-006)
- P-SCN-008 로그인·가입 버튼을 연달아 눌러도 요청은 하나다. 로그아웃은 Step 4에서 확인한다 (P-FR-011)
- P-SCN-009 화면은 빈칸과 비밀번호 확인만 막고, 형식과 길이가 다른 값과 공백만 있는 비밀번호는 그대로 보낸다 (P-FR-010)
- P-SCN-010 로그인하거나 가입하면 로그인·가입 화면에 오기 전의 주소, 검색어, 방문 기록의 state까지 그대로 돌아간다. 상품 상세에서 헤더의 로그인·회원가입을 눌렀을 때, 두 화면을 오가거나 새로고침했을 때도 같다. 주문서는 Step 5에서 확인한다 (F03-FR-009)
- P-SCN-011 로그인의 응답이 오기 전에 로그인·가입 화면이 아닌 화면으로 옮기면, 성공했을 때 로그인된 것으로 보이고 화면은 옮기지 않는다 (spec.md Edge Cases)

## 구현 지시

> 인터페이스와 핵심 제약 위주로 적고 내부 구현은 고정하지 않는다.

1. 위 검증 대상을 `src/pages/auth/LoginPage.test.tsx`, `src/pages/auth/SignupPage.test.tsx`, `src/router/guards/guards.test.tsx`에 테스트로 먼저 옮긴다. 화면을 오가는 것은 실제 `routes`로 확인한다.
2. `src/hooks/useAuth.ts`의 `useLogin`과 `useSignup`을 `data-layer.md`의 'hook'대로 만들고 mock 토큰과 화면 이동을 지운다. 화면을 떠난 뒤 온 성공 응답도 적용되도록 `startLogin`은 hook 안의 `useMutation` 옵션에서 부른다. `mutate`를 부를 때 넘기는 콜백은 화면이 사라지면 불리지 않는다.
3. 돌아갈 화면을 싣고 읽는 규칙을 `src/components/auth/`의 파일 하나에 모은다. 담는 값은 주소, 검색어, hash, 방문 기록의 state이고, 회원 번호는 있을 때만 담는다. 읽을 때 모양이 어긋나거나, 앱 안의 주소가 아니거나, 로그인·가입 화면이면 없는 것으로 본다.
4. `GuestRoute`를 만들어 `/login`과 `/signup`을 감싸고 `screens.md`의 '돌아갈 화면' 규칙대로 옮긴다. 로그인에 성공한 뒤의 이동도 이 규칙 하나로 한다.
5. `PrivateRoute`와 `AdminRoute`는 돌아갈 화면을 싣고 로그인 화면으로 보내며, 회원 번호가 바뀌면 그 아래를 새로 그린다. 그 화면을 보던 회원이 있었으면 그 회원 번호도 싣는다. `AdminRoute`는 운영자가 아니면 `src/pages/ForbiddenPage.tsx`를 보인다.
6. 로그인·가입 화면을 `screens.md`의 '화면별 상태'와 '계약 오류 → 화면 반응'대로 고친다. 문구는 그 표의 것을 그대로 쓴다. 폼에는 브라우저의 검사를 끄고, 칸을 가리키지 않는 안내는 `role="alert"`로 보인다.
7. 상품 상세의 주문하기와 담기, 헤더의 장바구니·로그인·회원가입·프로필 아이콘이 새 모양의 돌아갈 화면을 싣게 한다. 옛 모양(`{ from }`)을 확인하던 기존 단언은 새 모양으로 고친다.
8. 설계에 없는 예외를 만나면 `docs/conventions/common-handling.md`의 '코드를 쓰다 만난 예외' 표 순서대로 처리한다. `blocked`로 멈출지는 그 표가 정하고, 공통 처리를 따른 것만 그때마다 `common-handling-checks.md`에 적는다.

## 주의사항

- 하지 마라: 로그인에 성공한 화면에서 직접 `navigate`를 부르기. 이유: `GuestRoute`의 이동과 겹쳐 두 번 옮기고, 응답 전에 떠난 화면을 옮긴다.
- 하지 마라: 형식이나 길이를 화면에서 검사하거나 이메일을 다듬기. 이유: 판정은 서버가 한다.
- 하지 마라: 가입이나 로그인을 저절로 다시 보내기. 이유: 계약이 다시 보내도 된다고 정하지 않았다.
- 하지 마라: 돌아갈 화면에 돌아온 뒤 하려던 담기나 주문을 저절로 하기. 이유: 회원이 다시 누르게 하기로 정했다.
- 하지 마라: 비밀번호를 방문 기록의 state나 store에 두기. 이유: 화면을 떠난 뒤에도 남는다.
- 하지 마라: 비밀번호, 토큰, 이메일을 console, 오류 메시지, 테스트의 스냅숏에 남기기. 이유: 남이 읽을 수 있는 곳에 비밀 값이 남는다. 테스트의 이메일은 `example.com` 주소만 쓴다.
- 하지 마라: `src/api/`, `src/hooks/`, `src/store/`에서 `window`·`document`·`navigator`를 쓰거나, `localStorage`를 `src/store/authStore.ts`와 이미 쓰고 있는 두 store 밖에서 쓰기. 이유: 세 폴더는 React Native에서 다시 쓴다.
- 하지 마라: 테스트 이름·주석에 spec·ADR 내부 ID(`F03-…`, `P-FR-…`, `P-SCN-…`, `ADR-L…`)를 쓰기. 이유: spec은 작업 뒤 `_archive`로 옮겨져 코드에서 뜻을 잃는다.
- 하지 마라: `docs/spec-harness/implementations/F03-v6-auth-api/upstream/`과 `src/mocks/`의 테스트 아닌 파일을 고치기. 이유: 가져온 기능 spec은 읽기만 하고, mock 화면은 전과 같이 동작해야 한다.
- 하지 마라: `docs/architecture.md`, `docs/conventions/`, `docs/adr/`를 고치기. 이유: 루트 문서는 모든 step이 끝난 뒤 한 번에 고친다.
- 하지 마라: 개발 서버나 백엔드 서버를 띄우거나 실제 서버로 요청을 보내기. 이유: 사용자의 로컬 데이터가 바뀐다. 브라우저 확인은 메인 에이전트가 한다.

## Acceptance Criteria

```bash
npm test -- src/pages/auth src/router src/components/layout/Header.test.tsx src/pages/products/ProductDetailPage.test.tsx
npm test
npm run build
npm run lint
test -f src/pages/auth/LoginPage.test.tsx
test -f src/pages/auth/SignupPage.test.tsx
test -f src/router/guards/guards.test.tsx
test -f src/pages/ForbiddenPage.tsx
# expect: 1
grep -rnE "createFakeToken|mock-token|state: \{ from: pathname" src
# expect: 1
grep -rn "react-router-dom" src/hooks/useAuth.ts
# expect: 1
grep -rnE '\b(window|document|navigator)\b' src/api src/hooks src/store --include='*.ts' --exclude='*.test.ts'
git diff --quiet "$(git merge-base develop HEAD)" -- src/mocks ':(exclude)src/mocks/*.test.ts'
```
