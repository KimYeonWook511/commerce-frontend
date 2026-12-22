# Frontend 아키텍처

## 개요

React + TypeScript + Vite 기반 SPA.
`kyw511.ddns.net`에서 Nginx가 정적 파일을 서빙하고, Backend API는 `api.kyw511.ddns.net`으로 분리되어 있다.

## 폴더 구조

```
src/
├── api/              # axios 인스턴스 + 도메인별 API 함수
│   └── client.ts     # axios 인스턴스, 요청/응답 인터셉터
├── hooks/            # TanStack Query 래핑 커스텀 훅
├── mocks/            # 데모 단계 mock 데이터. API를 연결하면 지운다
├── store/            # Zustand 클라이언트 상태
├── test/             # 테스트 도우미(StrictMode·QueryClient·메모리 라우터로 그리기)
├── components/       # 재사용 가능한 UI 컴포넌트
├── pages/            # 라우트 단위 페이지 컴포넌트
└── router/
    ├── index.tsx
    └── guards/       # PrivateRoute, AdminRoute
```

## 레이어 역할

**플랫폼 독립** (`api/`, `hooks/`, `store/`): React Native 재사용 대상. hook이 가져오는 `mocks/`도 같은 제약을 따른다. `window`, `document` 참조 금지. `localStorage` 같은 브라우저 저장소는 `authStore.ts`, `paymentApprovalStore.ts`, `cancelKeyStore.ts`에서만 접근.

**웹 전용** (`components/`, `pages/`, `router/`): React DOM 기반. 제약 없음.

## 상태 관리

| 상태 | 관리 방법 |
|---|---|
| 서버 데이터 | TanStack Query |
| 인증 상태 | Zustand (`authStore.ts`) |
| 결제 승인 요청 기록 | Zustand (`paymentApprovalStore.ts`), `localStorage`에 결제 번호별로 저장 |
| 주문서의 상품·수량·주문 경로 | 브라우저 방문 기록의 state. `pages/`·`components/`에서만 읽고 쓴다 |
| 결과를 모르는 주문 취소의 취소 멱등 키 | Zustand (`cancelKeyStore.ts`), `localStorage`에 키마다 항목 하나로 저장([ADR](adr/20261222-pr65-cancel-key-record-in-local-storage.md)). 취소를 보낸 페이지는 `useCancelOrder`의 ref에도 기억해 먼저 쓴다 |
| 취소 결과 화면에 넘기는 취소 응답 | 브라우저 방문 기록의 state. 취소 결과 화면이 받은 뒤 방문 기록에서 지우고, 화면을 다시 열면 주문 상세를 조회해 보인다 |
| 헤더의 장바구니 상품 수 | 장바구니 조회 결과. 담기·수량 변경·삭제의 성공 응답을 받으면, 다음 조회 결과를 받을 때까지 TanStack Query의 다른 key에 둔 응답의 수를 보인다 |
| 장바구니에서 고르지 않은 상품 | 장바구니 화면의 state. 화면을 떠나면 사라진다 |
| 폼 상태 | React Hook Form |

헤더의 장바구니 상품 수 말고는 조회 결과를 cache로 다시 쓰지 않는다. `queryClient.ts`의 기본값(`staleTime: 0`, `gcTime: 0`)대로 화면을 열 때마다 서버에 새로 묻고, 다음 화면이 같은 조회를 쓰지 않으면 받은 값은 지워진다.

장바구니 조회는 헤더와 장바구니 화면이 cache 하나를 함께 쓴다. 헤더가 있는 화면끼리 옮기면 앞서 받은 장바구니가 지워지지 않는다. 헤더의 수는 새 결과가 올 때까지 앞서 받은 수를 보이고, 장바구니 화면은 화면을 연 뒤 받은 결과만 보인다([ADR](adr/20261222-pr63-header-cart-count-keeps-last-value.md)). 담기·수량 변경·삭제가 끝났을 때와 결제 결과 화면에서 결제 완료를 처음 봤을 때는 아직 답이 오지 않은 장바구니 조회를 버리고 다시 조회한다. 담기·수량 변경·삭제는 이 조회까지 끝나야 끝난 것으로 보고, 그 전에는 같은 회원의 다른 담기·수량 변경·삭제를 보내지 않는다.

회원의 것을 조회하는 query key는 앞부분에 회원 이메일을 넣는다. 로그아웃한 뒤 같은 탭에서 다른 회원이 로그인해도 앞 회원의 결과를 읽지 않는다.

조회가 실패하면 `queryClient.ts`의 기본값대로 4xx가 아닐 때만 3초 간격으로 3번 다시 부른다. 결제·주문·장바구니 hook(`hooks/usePayments.ts`, `hooks/useOrders.ts`, `hooks/useCart.ts`)은 계약에 맞춰 다시 부르는 방법을 따로 정한다.

## 인증 흐름

- `accessToken`: Zustand 메모리 저장
- `refreshToken`: `localStorage` 저장 (`authStore.ts`가 접근)
- 401 응답 시 `api/client.ts` 인터셉터가 자동으로 `/auth/reissue` 호출 후 재시도

## 라우팅

| 경로 | 접근 제어 |
|---|---|
| `/`, `/products/:id`, `/login`, `/signup` | 공개 |
| `/cart`, `/orders`, `/orders/:orderId`, `/orders/:orderId/cancel-result`, `/order-sheet`, `/orders/:orderId/payment`, `/orders/:orderId/payments/:paymentNumber` | 로그인 필요 |
| `/admin/*` | ROLE_ADMIN |
| `*` | 404 |

화면을 그리다 난 오류는 모든 경로를 감싼 route의 오류 화면(`ErrorPage`)이 받는다. console에는 토큰이 남지 않도록 `logError`로 stack만 남긴다.
