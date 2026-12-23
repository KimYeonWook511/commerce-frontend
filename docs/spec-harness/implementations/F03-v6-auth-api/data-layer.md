# 데이터 층: F03-v6-auth-api

## API 클라이언트

- 생성 기준: `upstream/openapi.yaml` (F03-v6)

| 인스턴스·함수 | 쓰는 곳 | 하는 일 |
| --- | --- | --- |
| `authClient` (`src/api/auth.ts` 안에서만) | 가입·로그인·재발급·로그아웃 | 쿠키를 주고받는다(`withCredentials`). `spec.md`의 '공통 처리로 정한 상황'이 정한 시간 안에 응답이 없으면 끝낸다. `Authorization`을 싣지 않는다 |
| `apiClient` (`src/api/client.ts`) | 로그인이 필요 없는 요청(상품) | 토큰도 쿠키도 싣지 않는다 |
| `requestAsMember(memberId, config, { resend })` (`src/api/client.ts`) | 로그인이 필요한 요청 | 아래 '회원의 요청 보내기' |

서버 응답을 기다릴 시간은 `authClient`에만 정한다. 다른 요청은 그 기능을 서버에 연결할 때 정한다.

### 응답 검사

가입·로그인·재발급의 성공 응답은 `accessToken`이 빈 문자열이 아니고, `expiresIn`이 양의 정수이고, `member`의 `memberId`가 양의 정수, `email`이 빈 문자열이 아니고, `role`이 `ROLE_USER`나 `ROLE_ADMIN`일 때만 받아들인다. 아니면 모양이 어긋난 응답이다. `username`은 쓰지 않으므로 검사하지 않는다. `expiresIn`이 계약의 상한(1800)을 넘어도 받은 값을 쓴다. 만료는 서버가 정하며, 만료된 토큰은 `UNAUTHORIZED` 응답으로 걸러진다. 로그아웃은 상태 200이고 `code`가 `SUCCESS`면 성공이다.

### 실패 분류

| 요청 | 거부 | 그 밖의 실패 |
| --- | --- | --- |
| 가입 | `INVALID_REQUEST`, `EMAIL_ALREADY_REGISTERED`, `MEMBER_CREATED_WITHOUT_LOGIN` | 결과를 모름 |
| 로그인 | `INVALID_REQUEST`, `INVALID_CREDENTIALS`, `LOGIN_UNAVAILABLE` | 결과를 모름 |
| 재발급 | `REFRESH_TOKEN_REJECTED` | 결과를 모름. `LOGIN_UNAVAILABLE`도 여기에 든다 |
| 로그아웃 | 없음 | 결과를 모름. `LOGIN_UNAVAILABLE`도 여기에 든다 |

- 응답 없음, `INTERNAL_ERROR`, `code`가 없는 응답, 계약에 없는 `code`, 모양이 어긋난 성공 응답은 모두 결과를 모름이다.
- 계약에 없는 `code`와 모양이 어긋난 응답은 `logError`로 console에 남긴다. 받은 `code`와 값은 남기지 않는다.
- axios 오류에는 보낸 비밀번호와 받은 토큰이 들어 있으므로 `src/api/auth.ts` 밖으로 내보내지 않는다. 분류한 결과만 담은 `AuthError`로 바꿔 던진다.

## 로그인 상태 (`src/store/authStore.ts`)

| 값 | 어디에 | 뜻 |
| --- | --- | --- |
| `user` | 메모리와 `localStorage` | 로그인한 회원의 `memberId`, `email`, `role`. 없으면 로그인하지 않은 것이다 |
| `loginId` | 메모리와 `localStorage` | 로그인 구분 값. 로그인하거나 가입할 때마다 새 UUID |
| `accessToken`, `accessTokenExpiresAt` | 메모리 | 응답을 받은 때에 `expiresIn`을 더한 때까지 쓴다 |

`localStorage`에는 항목 하나(`login`)에 `user`와 `loginId`를 함께 쓴다.

| 함수 | 부르는 때 | 하는 일 |
| --- | --- | --- |
| `startLogin(login)` | 가입·로그인의 성공 응답 | 새 `loginId`로 기록하고 토큰을 둔다 |
| `continueLogin(loginId, login)` | 재발급의 성공 응답 | `localStorage`의 기록을 다시 읽어 `loginId`가 같을 때만 적용한다. 회원이 같으면 토큰과 회원 정보를 바꾼다. 회원이 다르면 `startLogin`과 같다 |
| `endLogin(loginId?)` | 재발급의 거부, 로그아웃의 성공 응답 | `loginId`를 주면 `localStorage`의 기록을 다시 읽어 같을 때만 끝낸다. 기록과 토큰을 지운다 |
| `syncFromStorage()` | 다른 탭의 변경을 알았을 때, 뒤로 가기로 되살아났거나 숨었던 화면이 다시 보일 때, 재발급·로그아웃·회원의 요청을 보내기 직전 | 기록을 다시 읽는다. `loginId`가 같으면 회원 정보만 맞추고, 다르면 그 회원으로 바꾸고 토큰을 버린다. 기록이 없으면 로그인하지 않은 상태가 된다 |

- store를 만들 때 mock 로그인이 쓰던 항목 `user`와 `refreshToken`을 읽지 않고 지운다.
- 기록의 모양이 어긋나면 기록이 없는 것으로 본다.
- `localStorage`를 읽지 못하면 `syncFromStorage`는 아무것도 바꾸지 않는다. 쓰지 못하면 메모리에만 두고, 다음에 쓰기가 성공할 때까지 `syncFromStorage`가 아무것도 바꾸지 않고 `continueLogin`과 `endLogin`은 메모리의 `loginId`와 비교한다. 기록이 없는 것을 다른 탭의 로그아웃으로 읽지 않으려는 것이다.

로그아웃의 성공 응답을 받으면 `loginId`를 비교하지 않고 로그인을 끝낸다. 성공 응답이 쿠키를 지웠으므로 어느 회원이든 이 브라우저에서 더 이어 갈 수 없다.

## 재발급 (`src/api/session.ts`)

`reissue()`는 지금 로그인을 이어 간다. 한 탭에서 지금 `loginId`로 이미 도는 것이 있으면 그것을 함께 기다리고, 앞 로그인의 것이면 새로 시작한다. 결과는 넷이다.

| 결과 | 뜻 |
| --- | --- |
| `continued` | 새 access token을 받았다 |
| `changed` | 기다리는 동안 로그인이 바뀌었거나 다른 회원의 응답을 받았다 |
| `ended` | 모두 거부됐거나 로그인하지 않은 상태다 |
| `unavailable` | 다시 보내도 답을 받지 못했다. 로그인은 그대로다 |

순서는 이렇다.

1. 시작할 때의 `loginId`를 기억한다.
2. 잠금을 얻는다. 잠금 안에서 `syncFromStorage`로 기록을 다시 읽고, `loginId`가 바뀌었으면 `changed`, 기록이 없어졌으면 `ended`로 끝낸다. 아니면 재발급을 한 번 보내고, 답을 받아 적용한 뒤 잠금을 푼다.
3. 성공이면 잠금을 풀기 전에 `continueLogin`을 부른다. 기록의 `loginId`가 바뀌어 적용되지 않았거나, 다른 회원의 응답이어서 그 회원으로 바꿨으면 `changed`다. 기록이 없어져 적용되지 않았으면 `ended`다.
4. 거부면 P-FR-007의 간격과 횟수로 위 2단계부터 다시 한다. 마지막도 거부면 `endLogin`을 부르고 `ended`로 끝낸다. 기록의 `loginId`가 바뀌어 끝내지 않았으면 `changed`, 이미 없어졌으면 `ended`다. 마지막 거부의 `endLogin`도 잠금을 풀기 전에 부른다.
5. 결과를 모르면 `spec.md`의 '공통 처리로 정한 상황'의 간격과 횟수로 위 2단계부터 다시 한다. 마지막도 모르면 `unavailable`로 끝낸다. 잠금을 정한 시간 안에 얻지 못한 것도 결과를 모름으로 세고 보내지 않는다.

거부와 결과를 모름의 횟수는 따로 센다. 횟수, 응답, 잠금을 기다리는 시간에 모두 상한이 있어 늘 끝난다.

잠금은 같은 브라우저의 탭이 재발급을 하나씩 보내게 한다. 앞 탭의 성공 응답이 쿠키를 바꾼 뒤에 다음 탭이 보내므로 모두 받아들여진다. 다시 보내기 전에 기다리는 동안에는 잠금을 쥐지 않는다. 숨은 탭은 브라우저가 타이머를 늦추므로, 쥔 채 기다리면 보고 있는 탭이 함께 멈춘다.

`src/api/`는 웹 전용 API를 쓰지 않으므로 잠금은 `setReissueLock`으로 바깥에서 넣는다. 웹은 `AuthRoot`를 불러올 때, 곧 첫 재발급이 나가기 전에 `navigator.locks`를 넣는다. 넣지 않으면 잠그지 않고 보낸다. 응답 전에 닫힌 탭의 재발급은 잠금으로 막을 수 없고 4단계가 다룬다.

## 회원의 요청 보내기 (`requestAsMember`)

화면이 보고 있는 회원의 번호를 받는다. store에서 읽지 않는 까닭은, 회원이 바뀐 뒤 앞 화면에서 다시 시도한 요청이 바뀐 회원의 것으로 나가지 않게 하려는 것이다.

보내기 직전에는 처음이든 다시든 늘 이렇게 확인한다. `syncFromStorage`로 기록을 다시 읽어, 로그인하지 않았으면 `LoginError('ended')`, 회원 번호가 다르면 `LoginError('changed')`를 던지고 보내지 않는다.

1. 확인한다. access token이 없거나 만료됐으면 `reissue()`를 기다리고, `continued`가 아니면 그 결과로 `LoginError`를 던진다.
2. 다시 확인하고 보낸다. 그사이 다른 탭에서 같은 회원이 다시 로그인해 이 탭의 토큰이 버려졌으면 `LoginError('changed')`를 던진다.
3. 상태가 401이고 `code`가 `UNAUTHORIZED`면 로그인이 이어지는지 본다. 그사이 다른 요청이 새 토큰을 받아 두었으면 이어지는 것이고, 아니면 `reissue()`를 거친다. `continued`가 아니면 그 결과로 `LoginError`를 던진다.
4. `resend`가 `true`면 확인하고 한 번만 다시 보낸다. 두 번째도 `UNAUTHORIZED`면 그 오류를 그대로 던진다. `resend`가 없거나 `false`면 다시 보내지 않고 처음 받은 오류를 던진다.

`LoginError('ended')`를 받은 화면은 회원이 누른 것이었으면 로그인 화면으로 보내고, 화면이 스스로 보낸 것이었으면 그대로 둔다. `LoginError('unavailable')`의 안내는 `spec.md`의 '다른 구현 spec이 맡는 것'이 정한다.

## 요청 규칙 지키기

| 계약 규칙 | 웹에서 |
| --- | --- |
| refresh token은 쿠키로만 | 웹 코드는 refresh token을 다루지 않는다 |
| access token은 `Authorization`에 `Bearer`로 | `requestAsMember`만 싣는다 |
| 유효 시간은 응답을 받은 때부터 | `accessTokenExpiresAt` |
| 재발급은 멱등이 아니다 | 잠금으로 하나씩 보내고, 거부되면 그사이 쿠키가 바뀌었을 수 있어 다시 보내 확인한다 |
| 로그아웃은 다시 보내도 된다 | `spec.md`의 '공통 처리로 정한 상황'대로 다시 보낸다. 다시 보내기 전과 마지막으로 보낸 것이 실패했을 때 `syncFromStorage`로 보아 `loginId`가 바뀌었거나 기록이 없으면 멈춘다. 멈춘 것은 성공도 실패도 아니어서 `endLogin`도 부르지 않고 안내도 보이지 않는다 |
| 가입·로그인 | 저절로 다시 보내지 않는다 |

## hook (`src/hooks/useAuth.ts`)

| hook | 하는 일 |
| --- | --- |
| `useLogin`, `useSignup` | TanStack Query의 mutation. 성공하면 `startLogin`을 부른다. 비밀번호가 cache에 남지 않도록 `gcTime`을 0으로 한다. 화면 이동은 하지 않는다 |
| `useLogout` | mutation. 성공 응답을 받았을 때만 `endLogin()`을 부른다. 화면을 옮겨도 이어지고, 어느 화면에서든 처리 중인지 알 수 있게 mutation key를 둔다. 탭이 가려져도 다시 보내기가 끝나도록 TanStack Query의 재시도는 쓰지 않는다 |
| `useRestoreLogin` | 저장된 회원이 있으면 앱을 열 때 `reissue()`를 한 번 부르고 결과를 돌려준다 |

모두 오프라인이어도 미루지 않는다. mutation은 `networkMode: 'always'`로 두고, `useRestoreLogin`은 TanStack Query를 거치지 않는다.

## 캐시 · 오프라인

- 회원의 것을 조회하는 query key에는 지금처럼 이메일이 들어 있어 회원이 바뀌면 앞 회원의 결과를 읽지 않는다.

## 기기 저장

| 무엇을 | 어디에 | 보호 | 지우는 때 |
| --- | --- | --- | --- |
| 회원 번호, 이메일, 역할, 로그인 구분 값 | `localStorage`의 `login` | 없음. 이것만으로는 서버의 데이터를 볼 수 없다 | 로그아웃의 성공 응답, 재발급의 거부 |
| refresh token | 서버가 만든 쿠키 | 스크립트가 읽을 수 없다 | 로그아웃의 성공 응답, 7일 |
