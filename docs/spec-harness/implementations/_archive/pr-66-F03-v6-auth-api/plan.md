# Plan: F03-v6-auth-api

- 상태: 확정

## Summary

- 로그인·가입·재발급·로그아웃을 서버에 보낸다. refresh token은 서버가 주는 쿠키에만 있고, 웹은 access token을 메모리에, 로그인한 회원을 `localStorage`에 둔다.
- 새로고침하면 저장된 회원으로 화면을 먼저 열고 재발급으로 확인한다. `localStorage`의 회원 기록을 모든 탭이 함께 본다.
- 재발급은 한 파일(`src/api/session.ts`)만 보내고, 로그인이 필요한 요청은 한 함수(`requestAsMember`)로만 보낸다.

## 기술 맥락

- **스택**: 이 저장소의 규칙 문서를 따른다.
- **새 의존성**: 없음
- **성능·제약**: 해당 없음
- **규모·범위**: 로그인이 필요한 요청을 보내는 화면은 아직 없다. `requestAsMember`는 테스트와 브라우저 확인으로 검증한다.
- **미해결 기술 선택**: 없음

## 원칙 점검

- **위험영역 점검**: 인증·인가(토큰 저장, 재발급, 로그아웃, 라우트 가드)에 닿는다. `spec.md`에 미확정 마커가 없다.
- **참조 규약 위반 여부**
  - `code-structure.md`: `src/api/`·`src/hooks/`·`src/store/`에서 `window`·`document`·`navigator`를 쓰지 않는다. `localStorage`는 `authStore.ts`에서만 쓴다. 브라우저 이벤트와 탭 사이의 잠금은 `src/components/auth/`에서 다룬다. 화면은 hook으로만 요청을 보낸다. mock 로그인은 지운다.
  - `code-structure.md`의 "API를 연결할 때 화면 코드는 고치지 않는다"에는 예외를 둔다. 아래 '복잡도·예외 기록'에 적는다.
  - `spec-constitution.md`: 재발급·로그아웃의 결과를 모르면 성공이나 실패로 단정하지 않는다.
  - `common-handling.md`: 공통 처리는 `spec.md`의 표를 따르고, 적지 않은 예외는 `common-handling-checks.md`에 적는다.
- **트랜잭션 경계 점검**: 해당 없음
- **시나리오 충족 점검**: `verification.md`의 시나리오를 적은 방법으로 확인할 수 있다. 두 탭은 모듈을 두 번 불러와 같은 `localStorage`를 쓰게 하고 `storage` 이벤트를 손으로 보내 흉내 낸다. 쿠키는 jsdom에서 확인할 수 없어 가짜 서버가 순서대로 답하게 하고, 실제 쿠키는 브라우저에서 본다.

## 구조 결정

| 위치 | 생기거나 바뀌는 것 |
| --- | --- |
| `src/api/auth.ts` | 가입·로그인·재발급·로그아웃 요청, 응답 검사, 실패 분류. 쿠키를 싣고 `Authorization`은 싣지 않는 axios 인스턴스를 따로 쓴다 |
| `src/api/session.ts` (새) | 재발급. 한 탭에서 하나만 보내기, 다시 보내기, 거부 확인, 늦은 응답 버리기 |
| `src/api/client.ts` | `apiClient`는 토큰 없이 보내는 인스턴스가 된다. 로그인이 필요한 요청은 `requestAsMember`가 보낸다. 지금의 인터셉터와 재발급 대기열은 지운다 |
| `src/api/admin.ts` | 지운다. 부르는 곳이 없고 메서드와 경로가 계약과 다르며, 토큰을 싣던 `apiClient`가 바뀌면 동작하지 않는다 |
| `src/store/authStore.ts` | 회원, 로그인 구분 값, access token과 만료 시각. `localStorage`의 회원 기록을 읽고 쓰고 다른 탭의 변경을 반영한다 |
| `src/hooks/useAuth.ts` | `useLogin`·`useSignup`·`useLogout`·`useRestoreLogin`. mock 토큰을 지운다 |
| `src/components/auth/AuthRoot.tsx` (새) | 모든 경로를 감싸는 component. 앱을 열 때 로그인 확인, 다른 탭의 변경 듣기, 뒤로 가기로 되살아났거나 숨었다가 다시 보이는 화면에서 기록 다시 읽기, 재발급 잠금 연결 |
| `src/components/auth/`의 돌아갈 화면 파일 (새) | 돌아갈 화면을 싣고 읽는 규칙 |
| `src/router/index.tsx`, `src/router/guards/` | `AuthRoot`로 감싸고, `/login`과 `/signup`을 새 `GuestRoute`로 감싼다. `PrivateRoute`가 돌아갈 화면을 넘긴다. `AdminRoute`가 권한 없음 화면을 보인다 |
| `src/pages/auth/LoginPage.tsx`, `SignupPage.tsx` | 실패 안내, 이름 칸 |
| `src/components/order/orderSheet.ts`와 이것을 쓰는 화면 | 방문 기록에 싣는 주문 상품에 회원 번호를 싣고, 읽을 때 지금 회원과 비교한다 |
| `src/components/cart/useCartAddition.ts`, `src/pages/products/ProductDetailPage.tsx` | 돌아갈 화면을 새 모양으로 싣는다 |
| `src/pages/ForbiddenPage.tsx` (새) | 권한이 없다는 화면 |
| `src/components/layout/Header.tsx` | 로그아웃을 서버에 보낸다. 로그인·회원가입 링크가 돌아갈 화면을 싣는다 |
| `src/test/member.ts` (새)와 기존 테스트 | 테스트의 회원에 회원 번호를 더한다 |
| `src/test/`의 가짜 인증 서버 (새) | 가입·로그인·재발급·로그아웃에 순서대로 답한다. 테스트에서만 쓴다 |

mock으로 남는 hook(`useCart`·`useOrders`·`usePayments`)은 `authStore`의 `user.email`을 지금처럼 쓴다. 서버가 주는 이메일은 서버가 다듬은 값이고 회원마다 다르므로 회원을 가르는 데 그대로 쓸 수 있다.

Root Sync에서 고칠 루트 문서는 `docs/architecture.md`(폴더 구조의 API, 상태 관리 표의 로그인과 주문서 상품, 인증 흐름, 라우팅), `docs/conventions/code-structure.md`(API 호출, 데모 단계의 화면 코드 예외), 새 ADR과 대체되는 ADR의 Status다.

## 설계 문서 구성

- [x] `screens.md`
- [x] `data-layer.md`
- [x] `adr.md`

## Phase 구성

통합 지점이 하나라 나누지 않는다.

- **`1-main`**: 로그인 상태와 재발급, 회원의 요청 보내기, 로그인·가입·로그아웃 화면, 라우트 가드. 이 phase 끝에 "가입하고 로그아웃하고 다시 로그인할 수 있으며, 새로고침·여러 탭·응답 없음에도 로그인이 맞게 이어지거나 끝나고, mock 화면이 전과 같이 동작한다"가 검증된다. `verification.md`의 브라우저 확인은 모든 step이 끝난 뒤 Root Sync 전에 메인 에이전트가 한다.

## 복잡도·예외 기록

- 로그인·가입·헤더 화면은 API를 연결하면서 고친다. mock 로그인에는 이름 칸과 실패가 없어 hook만 바꿔서는 가져온 요구를 채울 수 없다. 상품 상세·장바구니·주문서·결제·결제 결과 화면은 방문 기록에 싣는 주문 상품과 돌아갈 화면의 모양만 고친다.
- `requestAsMember`는 부르는 화면보다 먼저 만든다. 만료와 로그인 필요 응답 처리(F03-FR-009), 다른 회원의 것으로 처리되지 않게 막기(F03-FR-011)를 맡는 공통 함수가 이번 범위이기 때문이다.
- P-FR-012(적지 않은 예외는 공통 처리를 따른다)는 작업 규칙이라 시나리오가 없다. step 문서의 지시로 지킨다.
- P-FR-001(mock 로그인을 지운다)은 코드를 없애는 요구라 시나리오가 없다. mock 토큰을 만드는 코드가 남지 않았는지 검색으로 확인한다.
