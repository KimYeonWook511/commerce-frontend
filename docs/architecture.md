# Frontend 아키텍처

## 개요

React + TypeScript + Vite 기반 SPA.
`kyw511.ddns.net`에서 Nginx가 정적 파일을 서빙하고, Backend API는 `api.kyw511.ddns.net`으로 분리되어 있다.

## 폴더 구조

```
src/
├── api/              # axios 인스턴스 + 도메인별 API 함수
│   ├── client.ts     # axios 인스턴스, 요청/응답 인터셉터
│   ├── auth.ts
│   ├── products.ts
│   ├── orders.ts
│   ├── payments.ts
│   └── admin.ts
├── hooks/            # TanStack Query 래핑 커스텀 훅
├── store/            # Zustand 클라이언트 상태
│   └── authStore.ts
├── types/            # 공용 TypeScript 타입 정의
├── components/       # 재사용 가능한 UI 컴포넌트
│   ├── layout/       # 레이아웃 컴포넌트 (Header, Footer 등)
│   └── common/       # 범용 컴포넌트 (Button, Input 등)
├── pages/            # 라우트 단위 페이지 컴포넌트
│   ├── auth/
│   ├── products/
│   ├── orders/
│   ├── admin/
│   └── NotFoundPage.tsx
└── router/
    ├── index.tsx     # 라우트 정의
    └── guards/       # PrivateRoute, AdminRoute
```

## 레이어 역할

### 플랫폼 독립 레이어 (`api/`, `hooks/`, `store/`)

나중에 React Native로 재사용할 수 있도록 웹 전용 API를 사용하지 않는다.

- `api/`: 순수 HTTP 호출 함수. axios 의존 허용, DOM 의존 금지.
- `hooks/`: TanStack Query로 서버 상태를 관리. 컴포넌트에서 직접 `apiClient`를 호출하지 않는다.
- `store/`: Zustand로 클라이언트 상태(인증 등)를 관리. `localStorage`는 `authStore.ts`에서만 접근.

### 웹 전용 레이어 (`components/`, `pages/`, `router/`)

React DOM 기반. 플랫폼 제약 없음.

## 상태 관리 전략

| 상태 유형 | 관리 방법 |
|---|---|
| 서버 데이터 (상품, 주문 등) | TanStack Query |
| 인증 상태 (accessToken, user) | Zustand |
| 폼 상태 | React Hook Form |

## 인증 흐름

- `accessToken`: 메모리(Zustand)에 저장 — 새로고침 시 소멸
- `refreshToken`: `localStorage`에 저장
- 401 응답 시 `api/client.ts` 인터셉터가 자동으로 `/auth/reissue` 호출 후 재시도

## 라우팅

| 경로 | 접근 제어 | 페이지 |
|---|---|---|
| `/` | 공개 | 상품 목록 |
| `/products/:id` | 공개 | 상품 상세 |
| `/login` | 공개 | 로그인 |
| `/signup` | 공개 | 회원가입 |
| `/orders` | 로그인 필요 | 주문 내역 |
| `/admin/products` | ROLE_ADMIN | 관리자 상품 관리 |
| `/admin/stocks` | ROLE_ADMIN | 관리자 재고 관리 |
| `*` | 공개 | 404 |
