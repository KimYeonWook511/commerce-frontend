# Step 1 — login-state

> **헤더 문자열을 바꾸지 마라.** `## Acceptance Criteria`는 검증 스크립트가 정확히 이 문자열로 찾고,
> 코드블록은 ` ```bash ` 또는 ` ```sh `만 인정한다. 어긋나면 AC가 0개로 읽혀 검증이 실패로 처리된다.

## 목표

로그인 상태를 회원 번호, 로그인 구분 값, access token으로 다시 만들고, 가입·로그인·재발급·로그아웃 요청을 서버 계약대로 보내는 API 함수를 만든다. 화면의 동작은 아직 mock 로그인 그대로다.

## 관련 문서

> 구현 전에 **읽을** 문서. 확인할 대상은 아래 `## 검증 대상`에 적는다.

- `docs/spec-harness/implementations/F03-v6-auth-api/common-handling-checks.md` — **먼저 읽는다.** 공통 처리를 따를 때마다 여기 적는다
- `docs/conventions/common-handling.md` — '코드를 쓰다 만난 예외'
- `docs/conventions/code-structure.md` — 상태 관리, API 호출, 플랫폼 독립 레이어, 테스트
- `docs/spec-harness/implementations/F03-v6-auth-api/verification.md` — 아래 검증 대상의 시나리오 전문과 확인 방법
- `docs/spec-harness/implementations/F03-v6-auth-api/spec.md` — P-FR-001, P-FR-002, P-FR-004, P-FR-011, '공통 처리로 정한 상황'의 응답 제한 시간
- `docs/spec-harness/implementations/F03-v6-auth-api/data-layer.md` — 'API 클라이언트', '응답 검사', '실패 분류', '로그인 상태', '기기 저장'
- `docs/spec-harness/implementations/F03-v6-auth-api/adr.md` — ADR-L1
- `docs/spec-harness/implementations/F03-v6-auth-api/upstream/contract.md`, `docs/spec-harness/implementations/F03-v6-auth-api/upstream/openapi.yaml` — 엔드포인트, 오류, 요청 규칙
- `src/api/auth.ts`, `src/api/client.ts`, `src/api/errors.ts`, `src/logError.ts`, `src/store/authStore.ts`, `src/hooks/useAuth.ts`, `src/components/layout/Header.tsx`
- `src/api/payments.ts`, `src/api/payments.test.ts`, `src/store/paymentApprovalStore.test.ts` — 이 저장소에서 응답을 검사하고 `localStorage`를 시험하는 방식

## 검증 대상

> 이 step이 확인하는 시나리오. 괄호에 그 시나리오가 나온 요구사항·완료 기준을 적는다.

- F03-SCN-006 적은 이메일과 비밀번호를 다듬지 않고 그대로 보낸다 (F03-FR-002, F03-FR-004, F03-FR-006, F03-SC-001)
- F03-SCN-048 이름과 비밀번호를 다듬지 않고 보낸다 (F03-FR-003, F03-FR-004)
- F03-SCN-008 웹의 저장소에 토큰과 비밀번호가 없다 (F03-FR-006)
- F03-SCN-009 재발급과 로그아웃의 본문과 헤더에 토큰을 싣지 않는다 (F03-FR-006, F03-FR-016)
- F03-SCN-040 가입·로그인·재발급·로그아웃에 `Authorization` 헤더를 싣지 않는다 (F03-FR-016)
- F03-SCN-028, F03-SCN-029 store: 다른 탭이 바꾼 기록을 받으면 그 회원으로 바뀌고 access token을 버린다 (F03-FR-011)
- F03-SCN-047 store: 다른 탭이 기록을 바꿨고 `storage` 이벤트는 아직 오지 않았을 때, 앞 로그인의 늦은 성공과 거부가 지금 로그인을 바꾸지 않는다. 같은 회원이 다시 로그인한 경우도 같다 (F03-FR-011)
- P-SCN-001 브라우저 저장소에는 회원 번호·이메일·역할·로그인 구분 값만 있고, 로그인이 끝나면 없어진다. mock 로그인이 남긴 항목은 앱을 열 때 없어진다 (P-FR-004)
- P-SCN-002 네 요청은 쿠키를 주고받고 `Authorization` 헤더와 본문의 토큰이 없다 (F03-FR-006, F03-FR-016)
- P-SCN-013 장바구니·주문·결제·취소 mock 화면의 기존 테스트가 회원 번호를 더한 것 말고는 그대로 통과한다 (P-FR-002)
- P-SCN-015 실패를 console에 남길 때 비밀번호, 토큰, 이메일이 없다 (F03-FR-006)
- P-SCN-016 기록의 모양이 어긋나거나 저장소를 읽을 수 없어도 열린다. 쓸 수 없어도 로그인한 탭은 로그인돼 있다 (P-FR-004)
- P-SCN-017 네 요청은 10초 안에 응답이 없으면 응답을 받지 못한 것으로 처리한다. 재발급의 잠금은 Step 2에서 확인한다 (P-FR-011)

## 구현 지시

> 인터페이스와 핵심 제약 위주로 적고 내부 구현은 고정하지 않는다.

1. 위 검증 대상을 `src/api/auth.test.ts`와 `src/store/authStore.test.ts`에 테스트로 먼저 옮긴다.
2. 가짜 인증 서버를 `src/test/`에 만든다. 뒤의 step도 함께 쓴다. axios의 adapter 자리에 끼워, 보낸 요청의 주소·본문·헤더와 쿠키를 싣는 요청인지를 볼 수 있고 요청마다 순서대로 답하거나 답하지 않게 한다. 답하지 않기로 한 요청은 그 요청에 정한 제한 시간이 지나면 axios처럼 실패시킨다. 제한 시간을 가짜 서버에 따로 적지 않는다.
3. `src/store/authStore.ts`를 `data-layer.md`의 '로그인 상태'대로 다시 만든다. 값은 `user { memberId, email, role }`, `loginId`, `accessToken`, `accessTokenExpiresAt`이고 함수는 `startLogin`, `continueLogin`, `endLogin`, `syncFromStorage`다. `continueLogin`은 '같은 회원으로 이어짐', '다른 회원으로 바뀜', '적용하지 않음' 가운데 무엇인지를, `endLogin`은 끝냈는지를 돌려준다. `localStorage`를 읽지 못할 때와 쓰지 못할 때의 동작도 그 절을 따른다.
4. `src/api/auth.ts`에 `signup`, `login`, `reissue`, `logout`을 만든다. 이 파일 안의 `authClient`만 쓰고, 실패는 모두 `AuthError`로 바꿔 던진다. `AuthError`에는 분류한 `code`(또는 결과를 모름)와 `INVALID_REQUEST`의 칸별 사유만 담고, axios 오류를 `cause`로도 달지 않는다.
5. `src/api/client.ts`의 인터셉터와 재발급 대기열을 지워 `apiClient`를 토큰 없는 인스턴스로 만들고, `src/api/admin.ts`를 지운다.
6. `src/hooks/useAuth.ts`와 `Header.tsx`는 빌드가 통과할 만큼만 고친다. mock 로그인이 mock 회원으로 `startLogin`을, 로그아웃이 `endLogin()`을 부르게 한다. 이 mock은 Step 3과 Step 4가 지운다.
7. `src/test/member.ts`에 테스트에서 이메일로 로그인시키고 로그아웃시키는 helper를 만든다. 같은 이메일은 늘 같은 회원 번호, 다른 이메일은 다른 회원 번호이고 역할은 `ROLE_USER`나 `ROLE_ADMIN`이다. `useAuthStore.setState`로 메모리만 바꾸지 말고 store의 함수로 `localStorage`의 기록까지 함께 만든다. `user`를 직접 넣던 기존 테스트를 모두 이 helper로 바꾸고, `localStorage.clear()`가 로그인 뒤에 불리면 메모리는 로그인된 채 저장한 기록만 지워지므로, 비운 다음에 로그인시키게 순서를 맞춘다. `src/hooks/useOrders.test.ts`에서 `localStorage`의 키 전체를 비교하는 단언은 로그인 기록 `login`을 뺀 키로 비교하게 고치고, 기대하는 취소 멱등 키는 그대로 둔다.
8. 설계에 없는 예외를 만나면 `docs/conventions/common-handling.md`의 '코드를 쓰다 만난 예외' 표 순서대로 처리한다. `blocked`로 멈출지는 그 표가 정하고, 공통 처리를 따른 것만 그때마다 `common-handling-checks.md`에 적는다.

## 주의사항

- 하지 마라: access token의 내용을 풀어 회원 정보를 얻기. 이유: access token의 내용은 계약에 들지 않는다. 회원 정보는 응답의 `member`에서 얻는다.
- 하지 마라: `storage` 이벤트가 온 것을 전제로 메모리의 `loginId`만 비교하기. 이유: 이벤트가 늦으면 로그아웃한 로그인이 되살아나거나 새 로그인의 기록이 지워진다.
- 하지 마라: 받은 `code`나 응답 값을 `logError`에 넘기는 오류 메시지에 넣기. 이유: 계약 밖 응답에는 무엇이 들었는지 모른다.
- 하지 마라: 기존 mock 화면 테스트의 단언을 바꾸거나 지우기(구현 지시 7대로 `login` 키를 빼고 비교하게 고치는 것만 예외). 이유: 이 테스트가 전과 같이 동작한다는 증거다.
- 하지 마라: 비밀번호, 토큰, 이메일을 console, 오류 메시지, 테스트의 스냅숏에 남기기. 이유: 남이 읽을 수 있는 곳에 비밀 값이 남는다. 테스트의 이메일은 `example.com` 주소만 쓴다.
- 하지 마라: `src/api/`, `src/hooks/`, `src/store/`에서 `window`·`document`·`navigator`를 쓰거나, `localStorage`를 `src/store/authStore.ts`와 이미 쓰고 있는 두 store 밖에서 쓰기. 이유: 세 폴더는 React Native에서 다시 쓴다.
- 하지 마라: 테스트 이름·주석에 spec·ADR 내부 ID(`F03-…`, `P-FR-…`, `P-SCN-…`, `ADR-L…`)를 쓰기. 이유: spec은 작업 뒤 `_archive`로 옮겨져 코드에서 뜻을 잃는다.
- 하지 마라: `docs/spec-harness/implementations/F03-v6-auth-api/upstream/`과 `src/mocks/`의 테스트 아닌 파일을 고치기. 이유: 가져온 기능 spec은 읽기만 하고, mock 화면은 전과 같이 동작해야 한다.
- 하지 마라: `docs/architecture.md`, `docs/conventions/`, `docs/adr/`를 고치기. 이유: 루트 문서는 모든 step이 끝난 뒤 한 번에 고친다.
- 하지 마라: 개발 서버나 백엔드 서버를 띄우거나 실제 서버로 요청을 보내기. 이유: 사용자의 로컬 데이터가 바뀐다. 브라우저 확인은 메인 에이전트가 한다.

## Acceptance Criteria

```bash
npm test -- src/api/auth.test.ts src/store/authStore.test.ts
npm test
npm run build
npm run lint
test -f src/api/auth.test.ts
test -f src/store/authStore.test.ts
# expect: 1
test -f src/api/admin.ts
# expect: 1
grep -rnE "setTokens|clearAuth|setAccessToken|atob\(" src --include='*.ts' --include='*.tsx'
# expect: 1
grep -rnE '\b(window|document|navigator)\b' src/api src/hooks src/store --include='*.ts' --exclude='*.test.ts'
git diff --quiet "$(git merge-base develop HEAD)" -- src/mocks ':(exclude)src/mocks/*.test.ts'
```
