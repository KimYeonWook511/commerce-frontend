# Frontend 아키텍처

## 개요

React + TypeScript + Vite 기반 SPA.
`yeonux.com`에서 Nginx가 정적 파일을 서빙하고, Backend API는 `api.yeonux.com`으로 분리되어 있다.

## 폴더 구조

```
src/
├── api/              # 도메인별 API 함수
│   ├── auth.ts       # 가입·로그인·재발급·로그아웃 요청과 응답 검사
│   ├── products.ts   # 상품 목록·상세 요청과 응답 검사
│   ├── cart.ts       # 장바구니 조회·담기·수량 변경·삭제 요청과 응답 검사
│   ├── orders.ts     # 주문 생성·진행 중인 주문·기존 주문 포기·주문 내역·주문 상세·취소 요청과 응답 검사
│   ├── payments.ts   # 결제 시작·승인·상태 조회 요청과 응답 검사
│   ├── admin/        # 관리자 API 함수. 상품 목록·상세·등록·수정·삭제와 재고 조회·이력·늘리기·줄이기, 환불 목록·운영자 환불 요청과 응답 검사
│   ├── memberRequest.ts # 장바구니·주문·결제·관리자 요청을 10초 제한(운영자 환불만 30초)으로 보내고 오류에서 토큰을 걷어 낸다
│   ├── session.ts    # 재발급. 하나씩 보내기, 다시 보내기
│   └── client.ts     # 로그인이 필요한 요청(requestAsMember)과 필요 없는 요청(apiClient)
├── hooks/            # TanStack Query 래핑 커스텀 훅. 관리자 hook은 admin/
├── store/            # Zustand 클라이언트 상태
├── test/             # 테스트 도우미(StrictMode·QueryClient·메모리 라우터로 그리기, 가짜 인증·상품·관리자 상품·관리자 재고·관리자 환불·장바구니·주문·결제 서버, 가짜 결제창 SDK)
├── components/       # 재사용 가능한 UI 컴포넌트. 관리자 화면만 쓰는 것은 admin/
├── pages/            # 라우트 단위 페이지 컴포넌트. 관리자 화면은 admin/
└── router/
    ├── index.tsx
    ├── AdminLoading.tsx # 관리자 화면을 내려받는 동안과 내려받지 못했을 때의 화면
    └── guards/       # PrivateRoute, AdminRoute, GuestRoute
```

## 레이어 역할

**플랫폼 독립** (`api/`, `hooks/`, `store/`): React Native 재사용 대상. `window`, `document` 참조 금지. `localStorage` 같은 브라우저 저장소는 `authStore.ts`, `paymentApprovalStore.ts`, `cancelKeyStore.ts`에서만 접근.

**웹 전용** (`components/`, `pages/`, `router/`): React DOM 기반. 제약 없음. 로그인에 쓰는 브라우저 이벤트와 탭 사이의 잠금은 `components/auth/AuthRoot.tsx`가 다룬다. 토스페이먼츠 SDK는 `components/payment/tossPaymentWindow.ts`에서만 부른다.

## 상태 관리

| 상태 | 관리 방법 |
|---|---|
| 서버 데이터 | TanStack Query |
| 로그인한 회원 | Zustand (`authStore.ts`), `localStorage`에 저장. 같은 브라우저의 모든 탭이 이 기록을 따른다 |
| access token | Zustand (`authStore.ts`), 메모리에만 둔다 |
| 결제 승인 요청 기록 | Zustand (`paymentApprovalStore.ts`), `localStorage`에 결제 번호별로 저장([ADR](adr/20261223-pr69-approval-record-with-not-processed.md)) |
| 주문서의 상품·수량·주문 경로와 고른 회원의 회원 번호 | 브라우저 방문 기록의 state. 웹 전용 레이어에서만 읽고 쓴다. 지금 회원이 고른 것이 아니면 없는 것으로 본다([ADR](adr/20261223-pr69-order-items-not-in-payment-result.md)) |
| 구매자·관리자 상품 목록의 검색어·정렬·페이지 | 주소의 `?` 뒤(`keyword`, `sort`, `page`). 잘못된 값도 그대로 서버에 보내고, 거부되면 화면에 알린다 |
| 상품 상세와 관리자 상품 등록·상세에서 돌아갈 목록 | 브라우저 방문 기록의 state. 없으면 조건 없는 목록으로 간다 |
| 로그인한 뒤 돌아갈 화면 | 로그인·가입 화면의 방문 기록의 state |
| 결과를 모르는 주문 취소의 취소 멱등 키 | Zustand (`cancelKeyStore.ts`), `localStorage`에 키마다 항목 하나로 저장([ADR](adr/20261222-pr65-cancel-key-record-in-local-storage.md)). 취소를 보낸 페이지는 `useCancelOrder`의 ref에도 기억해 먼저 쓴다 |
| 취소 결과 화면에 넘기는 취소 응답 | 브라우저 방문 기록의 state. 취소 결과 화면이 받은 뒤 방문 기록에서 지우고, 화면을 다시 열면 주문 상세를 조회해 보인다 |
| 헤더의 장바구니 상품 수 | 장바구니 조회 결과. 담기·수량 변경·삭제의 성공 응답을 받으면, 다음 조회 결과를 받을 때까지 TanStack Query의 다른 key에 둔 응답의 수를 보인다 |
| 장바구니에서 고르지 않은 상품 | 장바구니 화면의 state. 화면을 떠나면 사라진다 |
| 결과를 모르는 재고 변경의 재고 멱등 키 | 관리자 상품 상세의 ref(`useChangeAdminStock`). 화면을 떠나면 사라진다 |
| 재고 변경 이력의 페이지 | 관리자 상품 상세의 state. 주소를 바꾸지 않는다 |
| 관리자 환불 목록의 페이지 | 주소의 `?page=`. 잘못된 값도 그대로 서버에 보내고, 거부되면 화면에 알린다 |
| 답을 기다리는 운영자 환불 | TanStack Query의 mutation 캐시(`useRetryAdminRefund`). 다른 화면에 다녀와도 그 환불의 버튼이 막혀 있다 |
| 폼 상태 | React Hook Form |

헤더의 장바구니 상품 수 말고는 조회 결과를 cache로 다시 쓰지 않는다. `queryClient.ts`의 기본값(`staleTime: 0`, `gcTime: 0`)대로 화면을 열 때마다 서버에 새로 묻고, 다음 화면이 같은 조회를 쓰지 않으면 받은 값은 지워진다.

장바구니 조회는 헤더와 장바구니 화면이 cache 하나를 함께 쓴다. 헤더가 있는 화면끼리 옮기면 앞서 받은 장바구니가 지워지지 않는다. 헤더의 수는 새 결과가 올 때까지 앞서 받은 수를 보이고, 장바구니 화면은 화면을 연 뒤 받은 결과만 보인다([ADR](adr/20261222-pr63-header-cart-count-keeps-last-value.md)). 담기·수량 변경·삭제가 끝났을 때와 결제 결과 화면에서 결제 완료를 처음 봤을 때는 아직 답이 오지 않은 장바구니 조회를 버리고 다시 조회한다. 담기·수량 변경·삭제는 이 조회까지 끝나야 끝난 것으로 보고, 그 전에는 같은 회원의 다른 담기·수량 변경·삭제를 보내지 않는다.

주문 내역과 주문 상세도 결제 승인 요청이나 취소가 끝나면, 아직 답이 오지 않은 조회를 버리고 다시 조회한다. 관리자 상품 목록은 상품의 등록·수정·삭제나 재고의 늘리기·줄이기가, 재고와 이력은 늘리기·줄이기나 상품 저장이, 관리자 환불 목록은 운영자 환불이 끝나면 그렇게 한다.

관리자 상품 상세의 상품은 고치던 값이 사라지지 않도록 탭으로 돌아오거나 인터넷이 이어져도 다시 조회하지 않는다. 저장에 성공하면 서버가 돌려준 상품을 그 화면의 조회 결과로 쓴다. 같은 화면의 재고와 이력은 조회한 값으로 칸을 채우지 않아 이때도 다시 조회한다.

회원의 것을 조회하는 query key는 앞부분에 회원 이메일을 넣는다. 로그아웃한 뒤 같은 탭에서 다른 회원이 로그인해도 앞 회원의 결과를 읽지 않는다.

조회가 실패하면 `queryClient.ts`의 기본값대로 4xx가 아닐 때만 3초 간격으로 3번 다시 부른다. 결제·주문·장바구니·상품·관리자 상품·관리자 재고·관리자 환불 hook(`hooks/usePayments.ts`, `hooks/useOrders.ts`, `hooks/useCart.ts`, `hooks/useProducts.ts`, `hooks/admin/useAdminProducts.ts`, `hooks/admin/useAdminStock.ts`, `hooks/admin/useAdminRefunds.ts`)은 계약에 맞춰 다시 부르는 방법을 따로 정한다.

주문 취소는 응답을 받지 못하면 같은 취소 멱등 키로 3번까지 다시 보내고, 취소하기를 누른 지 1분이 지나면 보내지 않는다([ADR](adr/20261223-pr70-stop-sending-cancel-after-one-minute.md)).

관리자 상품의 수정과 삭제는 결과를 모르면 3번까지 다시 보내고, 화면을 떠나면 남은 것을 보내지 않는다. 등록은 다시 보내면 상품이 둘 생길 수 있어, 결과를 모르면 다시 보내지 않고 상품 목록에서 확인하라고 안내한다. 셋 다 누른 지 1분이 지나면 보내지 않는다.

재고 늘리기·줄이기는 결과를 몰라도 저절로 다시 보내지 않고, 확인한 지 1분이 지나면 보내지 않는다. 운영자가 같은 화면에서 같은 내용으로 다시 누르면 앞서 쓴 재고 멱등 키로 보내 한 번만 반영되게 한다.

운영자 환불은 완료되지 않은 환불을 운영자가 다시 요청하는 것이다. 결과를 모를 때 저절로 다시 보내지 않고, 확인한 지 1분이 지나면 보내지 않는다. 앞 요청을 서버가 처리하는 중에 다시 보내면 지난번에 정해진 이유가 돌아와 결과를 잘못 알릴 수 있어서다. 성공 응답이어도 환불이 아직 완료되지 않았을 수 있어, 응답의 환불 상태가 `SUCCEEDED`일 때만 완료로 보인다.

## 인증 흐름

- access token은 메모리에만 있다. refresh token은 서버가 주는 HttpOnly 쿠키에만 있어 웹 코드가 읽지 못한다. 쿠키가 오가려면 웹과 API를 같은 사이트의 주소로 배포해야 한다.
- `localStorage`에는 회원 번호·이메일·역할과 로그인할 때마다 새로 만드는 구분 값을 둔다. 새로고침하면 이 기록으로 화면을 먼저 열고, 재발급이 거부될 때만 로그인을 끝낸다([ADR](adr/20261223-pr66-refresh-token-in-cookie.md)).
- 재발급은 `api/session.ts`만 보낸다. 탭 사이의 잠금으로 하나씩 보내고, 거부되면 두 번 더 확인한다([ADR](adr/20261223-pr66-reissue-one-at-a-time.md)). 답을 받지 못하면 로그인을 그대로 둔다.
- 로그인이 필요한 요청은 `requestAsMember`가 화면이 보던 회원의 것일 때만 보낸다. access token이 만료됐으면 먼저 재발급한다([ADR](adr/20261223-pr66-request-as-member.md)).
- 다른 탭에서 로그아웃하거나 회원이 바뀌면 `AuthRoot`가 기록을 다시 읽어 이 탭도 따른다. 로그인이 필요한 화면은 회원이 바뀌면 새로 그린다.

## 결제 흐름

1. 결제하기를 누르면 주문서는 주문을 만든 뒤, 결제 화면과 결제 결과 화면은 바로 결제 시작을 보내고, 그 응답의 결제 번호와 금액으로 토스페이먼츠 결제창을 연다. 열기 직전에 승인 요청을 보낼 차례를 기록한다.
2. 인증에 성공하면 페이지가 결제 결과 화면으로 옮겨 온다. access token이 사라졌으므로 재발급이 끝난 뒤, 기록이 있을 때만 승인 요청을 저절로 한 번 보낸다. 결제 결과는 주소의 값이 아니라 서버의 응답으로 보인다.
3. 결제사가 실패로 돌려보내면 그 주문의 결제 화면이 열린다. 페이지가 넘어가지 않은 채 결제창이 끝나면 열기 전 화면에 남는다([ADR](adr/20261223-pr69-payment-window-by-redirect.md)).
4. 뒤로 가기로 브라우저가 보관한 화면이 되살아나면 주문서·결제 화면·결제 결과 화면은 `useRestoreCount`로 새로 그려 다시 조회한다.

클라이언트 키는 `VITE_TOSSPAYMENTS_CLIENT_KEY`로 받는다. 비어 있으면 주문도 결제도 보내지 않고 결제를 열 수 없다고 알린다. 값이 있는데 운영 키(`live_gck_`)가 아니면 운영 빌드가 멈춘다([ADR](adr/20261223-pr69-stop-build-on-wrong-payment-key.md)).

결제한 상품을 장바구니에서 빼는 것은 서버가 한다. 웹은 결제 완료를 처음 봤을 때 장바구니를 한 번 다시 조회하고, 결제한 상품이 아직 남아 있으면 받은 그대로 보인다.

## 라우팅

| 경로 | 접근 제어 |
|---|---|
| `/`, `/products/:id` | 공개 |
| `/login`, `/signup` | 로그인하지 않았을 때만. 로그인돼 있으면 돌아갈 화면으로 옮긴다 |
| `/cart`, `/orders`, `/orders/:orderId`, `/orders/:orderId/cancel-result`, `/order-sheet`, `/orders/:orderId/payment`, `/orders/:orderId/payments/:paymentNumber` | 로그인 필요. 로그인하지 않았으면 로그인 화면으로 보낸다 |
| `/admin/products`, `/admin/products/new`, `/admin/products/:productId`, `/admin/refunds` | 로그인 필요. ROLE_ADMIN이 아니면 권한이 없다는 화면을 보인다 |
| `*` | 404 |

관리자 화면의 코드는 파일 하나로 묶어 `AdminRoute`를 통과한 뒤에 내려받는다. 구매자가 받는 파일에 관리자 코드가 들지 않게 하려는 것이다. 내려받지 못하면 새로고침하라고 안내한다.

모든 경로는 `AuthRoot`가 감싸고, 화면을 그리다 난 오류는 그 안의 route의 오류 화면(`ErrorPage`)이 받는다. console에는 토큰이 남지 않도록 `logError`로 stack만 남긴다.
