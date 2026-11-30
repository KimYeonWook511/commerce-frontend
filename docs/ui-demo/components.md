# NOEY UI Demo — 컴포넌트

## UI 컴포넌트 (`src/components/ui/`)

### Button

| prop | 타입 | 기본값 |
|---|---|---|
| `variant` | `'primary' \| 'secondary' \| 'ghost'` | `'primary'` |
| `size` | `'sm' \| 'md' \| 'lg'` | `'md'` |
| `loading` | `boolean` | `false` |
| `disabled` | `boolean` | — |
| `className` | `string` | — |

HTML `<button>` 속성 전체 전달 가능. `loading=true` 시 Spinner 표시 + disabled 처리.

**사용 페이지**: LoginPage, SignupPage, ProductDetailPage, OrdersPage

---

### Card

| prop | 타입 |
|---|---|
| `className` | `string?` |
| `children` | `ReactNode` |

HTML `<div>` 속성 전체 전달 가능.

**사용 페이지**: LoginPage, SignupPage, OrdersPage

---

### Input

| prop | 타입 |
|---|---|
| `label` | `string?` |
| `error` | `string?` |

HTML `<input>` 속성 전체 전달 가능 (forwardRef). error 시 테두리 빨간색 + 에러 메시지 표시.

**사용 페이지**: LoginPage, SignupPage

---

### Badge

| prop | 타입 | 기본값 |
|---|---|---|
| `variant` | `'default' \| 'success' \| 'danger'` | `'default'` |
| `className` | `string?` | — |

**사용 페이지**: ProductListPage, ProductDetailPage, OrdersPage

---

### Spinner

| prop | 타입 | 기본값 |
|---|---|---|
| `size` | `'sm' \| 'md'` | `'md'` |

**사용 페이지**: Button(내부), ProductDetailPage, OrdersPage

---

### EmptyState

| prop | 타입 |
|---|---|
| `title` | `string` |
| `description` | `string?` |
| `action` | `{ label: string; href: string }?` |

**사용 페이지**: OrdersPage, NotFoundPage

---

## 레이아웃 컴포넌트 (`src/components/layout/`)

### Header

props 없음. `useAuthStore`, `useSearchParams`로 상태를 직접 읽는다.

**포함 기능**: 로고, GNB 카테고리(데스크톱), 장바구니 아이콘, 인증 버튼, 모바일 프로필 드롭다운

---

### PageLayout

| prop | 타입 |
|---|---|
| `children` | `ReactNode` |

Header + `<main>` 래퍼. 헤더가 필요한 모든 페이지에서 사용.

**사용 페이지**: ProductListPage, ProductDetailPage, OrdersPage, NotFoundPage
