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

**플랫폼 독립** (`api/`, `hooks/`, `store/`): React Native 재사용 대상. hook이 가져오는 `mocks/`도 같은 제약을 따른다. `window`, `document` 참조 금지. `localStorage` 같은 브라우저 저장소는 `authStore.ts`와 `paymentApprovalStore.ts`에서만 접근.

**웹 전용** (`components/`, `pages/`, `router/`): React DOM 기반. 제약 없음.

## 상태 관리

| 상태 | 관리 방법 |
|---|---|
| 서버 데이터 | TanStack Query |
| 인증 상태 | Zustand (`authStore.ts`) |
| 결제 승인 요청 기록 | Zustand (`paymentApprovalStore.ts`), `localStorage`에 결제 번호별로 저장 |
| 주문서의 상품·수량·주문 경로 | 브라우저 방문 기록의 state. `pages/`·`components/`에서만 읽고 쓴다 |
| 결과를 모르는 주문 취소의 취소 멱등 키 | `useCancelOrder`의 ref, 주문 번호별. 그 hook을 부른 페이지가 사라지면 함께 사라진다 |
| 폼 상태 | React Hook Form |

조회 결과는 cache로 다시 쓰지 않는다. `queryClient.ts`의 기본값(`staleTime: 0`, `gcTime: 0`)대로 화면을 열 때마다 서버에 새로 묻고, 화면이 닫히면 받은 값을 지운다.

회원의 것을 조회하는 query key는 앞부분에 회원 이메일을 넣는다. 로그아웃한 뒤 같은 탭에서 다른 회원이 로그인해도 앞 회원의 결과를 읽지 않는다.

조회가 실패하면 `queryClient.ts`의 기본값대로 4xx가 아닐 때만 3초 간격으로 3번 다시 부른다. 결제·주문 hook(`hooks/usePayments.ts`, `hooks/useOrders.ts`)은 계약에 맞춰 다시 부르는 방법을 따로 정한다.

## 인증 흐름

- `accessToken`: Zustand 메모리 저장
- `refreshToken`: `localStorage` 저장 (`authStore.ts`가 접근)
- 401 응답 시 `api/client.ts` 인터셉터가 자동으로 `/auth/reissue` 호출 후 재시도

## 라우팅

| 경로 | 접근 제어 |
|---|---|
| `/`, `/products/:id`, `/login`, `/signup` | 공개 |
| `/orders`, `/orders/:orderId`, `/order-sheet`, `/orders/:orderId/payment`, `/orders/:orderId/payments/:paymentNumber` | 로그인 필요 |
| `/admin/*` | ROLE_ADMIN |
| `*` | 404 |

화면을 그리다 난 오류는 모든 경로를 감싼 route의 오류 화면(`ErrorPage`)이 받는다. console에는 토큰이 남지 않도록 `logError`로 stack만 남긴다.
