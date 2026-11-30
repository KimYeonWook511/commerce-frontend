# NOEY UI Demo — 스펙

## 디자인 토큰

`src/index.css` `@theme` 블록에 정의. 한 곳만 바꾸면 전체 적용된다.

| 토큰 | 값 | 용도 |
|---|---|---|
| `--color-primary` | `#111827` | 주요 텍스트, 버튼 배경 |
| `--color-primary-hover` | `#1f2937` | 버튼 hover |
| `--color-muted` | `#6b7280` | 보조 텍스트 |
| `--color-border` | `#e5e7eb` | 테두리 |
| `--color-surface` | `#f9fafb` | 카드 내부 배경 |
| `--radius-sm` | `0.375rem` | 작은 둥글기 |
| `--radius-md` | `0.75rem` | 기본 둥글기 |
| `--radius-lg` | `1rem` | 카드 둥글기 |
| `--shadow-card` | `0 1px 4px rgba(0,0,0,0.06)` | 카드 그림자 |
| `--shadow-elevated` | `0 4px 16px rgba(0,0,0,0.10)` | 드롭다운 그림자 |
| `--font-sans` | `Pretendard Variable` | 기본 폰트 |

---

## 상품 목록 (`/`)

**구성**
- 상단: "New Arrivals" 타이틀 + 정렬 select (우측)
- 카테고리 탭: 전체 / 상의 / 하의 / 아우터 / 가방 / 신발
- 상품 그리드: 2열(모바일) → 3열(md) → 4열(lg)

**상태**
- 카테고리 선택 → URL `?category=상의` 업데이트 + 필터링
- 정렬 select → URL `?sort=price_asc` 업데이트 + 재정렬
- 정렬 기본값: 최신순 (URL 파라미터 없음)

**흐름**
- 상품 카드 클릭 → `/products/:id`

---

## 상품 상세 (`/products/:productId`)

**구성**
- 상단: `← 목록으로` 링크
- 데스크톱: 2열 그리드 (이미지 | 정보)
- 모바일: 이미지 → 정보 1열

**상태**
- 사이즈 선택: 선택된 버튼만 primary 스타일
- 수량: 1 ~ stockQuantity

**흐름**
1. 사이즈 미선택 + 주문 → `toast.warning("사이즈를 선택해주세요")`
2. 비로그인 + 주문 → `/login` navigate
3. 로그인 + 주문 → `useCreateOrder` mutation → `toast.success` → `/orders` navigate

---

## 로그인 (`/login`)

**구성**
- 헤더 없음, 화면 중앙 정렬
- NOEY 로고 + Card 폼 (이메일, 비밀번호)
- 하단 회원가입 링크

**흐름**
- 제출 → mock JWT 생성 → authStore.setTokens() → `/` navigate

---

## 회원가입 (`/signup`)

**구성**
- 헤더 없음, 화면 중앙 정렬
- NOEY 로고 + Card 폼 (이메일, 비밀번호, 비밀번호 확인)
- 하단 로그인 링크

**흐름**
- 제출 → mock JWT 생성 → authStore.setTokens() → `/` navigate

---

## 주문 내역 (`/orders`) — 로그인 필요

**구성**
- 주문 없음: EmptyState + "쇼핑하러 가기"
- 주문 있음: 최신순 카드 목록 (첫 상품명 외 N건, 총금액, 상태 Badge, 날짜). 다음 페이지가 있으면 "더 보기" 버튼

**흐름**
- PAID 주문 "주문 취소" 클릭 → `useCancelOrder` mutation → `toast.success`
- 비로그인 접근 → PrivateRoute가 `/login` 리다이렉트

---

## 404 (`*`)

- PageLayout 사용 (헤더 있음)
- EmptyState: 제목 "404", 설명 "페이지를 찾을 수 없습니다", 홈으로 가기 링크

---

## 헤더

**데스크톱**
- 좌: NOEY 로고 → `/`
- 중: GNB 카테고리 탭 (상의/하의/아우터/가방/신발)
- 우: 🛒 → "준비 중" 토스트 | 비로그인: [로그인][회원가입] | 로그인: [주문내역][로그아웃]

**모바일**
- 좌: NOEY 로고
- 우: 🛒 + 👤 (비로그인: → `/login` | 로그인: 드롭다운)
- 카테고리 탭은 ProductListPage 내 탭으로 이동
