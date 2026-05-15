# CHANGELOG

## ui-demo/v1 — 2026-05-16

### Added

- 상품 목록 (`/`) — 카테고리 필터, 정렬(최신순/가격순), 2~4열 반응형 그리드
- 상품 상세 (`/products/:id`) — 이미지, 사이즈 선택, 수량 선택, 주문하기
- 로그인 (`/login`) — mock JWT 인증, React Hook Form
- 회원가입 (`/signup`) — mock JWT 인증, React Hook Form
- 주문 내역 (`/orders`) — 주문 카드, 취소 기능
- 404 페이지 — EmptyState + 홈으로 가기
- 공통 컴포넌트: Button, Card, Input, Badge, Spinner, EmptyState
- 레이아웃 컴포넌트: Header, PageLayout
- 디자인 토큰 (`@theme`): 컬러, 라운드, 그림자, Pretendard Variable 폰트
- Framer Motion 페이지 진입 애니메이션 (fade+y)
- sonner 토스트 알림
- URL 쿼리 파라미터 기반 카테고리·정렬 상태 관리
- mock 데이터 8개 상품 (상의×2, 하의×2, 아우터×1, 가방×1, 신발×2)
- Zustand orderStore (새로고침 시 초기화)
