# Architecture Decision Records

## ADR-001: React + TypeScript + Vite 선택

- TanStack Query 생태계가 API 호출이 많은 커머스에 적합하다.
- Vite가 정적 빌드 환경(Nginx 서빙)에 적합하다.
- 나중에 React Native로 모바일 확장 시 로직 레이어 재사용이 가능하다.

---

## ADR-002: 플랫폼 독립 레이어 분리

`src/api/`, `src/hooks/`, `src/store/`를 웹 전용 API 없이 유지한다.

나중에 React Native 앱 추가 시 이 레이어들을 그대로 재사용하고, UI 레이어(`components/`, `pages/`)만 교체한다.

**제약**: 위 세 폴더에서 `window`, `document` 직접 참조 금지. `localStorage`는 `authStore.ts`에서만 접근한다.

---

## ADR-003: accessToken 메모리 저장

`accessToken`은 Zustand 메모리에, `refreshToken`은 `localStorage`에 저장한다.

`accessToken`을 `localStorage`에 저장하면 XSS에 노출되므로 메모리에 둔다. 새로고침 시 소멸하지만 `refreshToken`으로 자동 재발급하여 UX를 보완한다.

---

## ADR-004: Tailwind CSS 선택

유틸리티 우선(Utility-first) 방식으로 별도 CSS 파일 관리 없이 컴포넌트 단위 스타일링이 가능하다.
