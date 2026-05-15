# Architecture Decision Records

### ADR-001: React + TypeScript + Vite 선택

- **결정**: UI 프레임워크로 React 18 + TypeScript, 빌드 도구로 Vite를 사용한다.
- **이유**: TanStack Query 생태계가 API 호출이 많은 커머스에 적합하다. Vite가 정적 빌드 환경(Nginx 서빙)에 적합하다. 나중에 React Native 확장 시 로직 레이어 재사용이 가능하다.
- **트레이드오프**: SSR이 필요한 경우 Next.js로 전환해야 한다.

---

### ADR-002: 플랫폼 독립 레이어 분리

- **결정**: `src/api/`, `src/hooks/`, `src/store/`를 웹 전용 API 없이 유지한다.
- **이유**: 나중에 React Native 앱 추가 시 이 레이어들을 그대로 재사용하고, UI 레이어(`components/`, `pages/`)만 교체한다.
- **트레이드오프**: `localStorage` 등 플랫폼별 스토리지는 추상화 계층 없이 `authStore.ts` 한 곳에서만 접근하므로, 나중에 교체 시 해당 파일만 수정하면 된다.

---

### ADR-003: accessToken 메모리 저장

- **결정**: `accessToken`은 Zustand 메모리에, `refreshToken`은 `localStorage`에 저장한다.
- **이유**: `accessToken`을 `localStorage`에 저장하면 XSS에 노출된다. 메모리 저장 시 새로고침 시 소멸하지만 `refreshToken`으로 자동 재발급하여 UX를 보완한다.
- **트레이드오프**: `refreshToken`이 `localStorage`에 있어 XSS 취득 시 재발급 가능하다. httpOnly 쿠키 방식은 Backend 변경이 필요해 MVP에서 채택하지 않았다.

---

### ADR-004: Tailwind CSS 선택

- **결정**: 스타일링 도구로 Tailwind CSS를 사용한다.
- **이유**: 유틸리티 우선(Utility-first) 방식으로 별도 CSS 파일 관리 없이 컴포넌트 단위 스타일링이 가능하다.
- **트레이드오프**: 클래스명이 HTML에 강하게 결합되어 다른 스타일링 방식으로의 교체는 사실상 전체 UI 재작업에 가깝다.
