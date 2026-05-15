# Architecture Decision Records

## ADR-001: React + TypeScript + Vite 선택

**결정**: UI 프레임워크로 React 18 + TypeScript, 빌드 도구로 Vite를 사용한다.

**이유**:
- TanStack Query 생태계가 API 호출이 많은 커머스에 적합하다.
- Vite가 정적 빌드 환경(Nginx 서빙)에 적합하다.
- 나중에 React Native로 모바일 앱 확장 시 로직 레이어 재사용이 가능하다.

---

## ADR-002: 플랫폼 독립 레이어 분리

**결정**: `src/api/`, `src/hooks/`, `src/store/`를 웹 전용 API 없이 유지한다.

**이유**:
- 나중에 React Native 앱을 추가할 때 이 레이어들을 그대로 재사용할 수 있다.
- UI 레이어(`components/`, `pages/`)만 교체하면 된다.

**제약**:
- 위 세 폴더에서 `window`, `document`, `localStorage` 직접 참조 금지.
- `localStorage`는 `authStore.ts`에서만 접근한다.

---

## ADR-003: accessToken 메모리 저장

**결정**: `accessToken`은 Zustand 메모리에 저장하고, `refreshToken`만 `localStorage`에 저장한다.

**이유**:
- `accessToken`을 `localStorage`에 저장하면 XSS 공격에 노출된다.
- 메모리 저장 시 새로고침 시 소멸하지만, `refreshToken`으로 자동 재발급하여 UX 보완한다.

---

## ADR-004: Tailwind CSS 선택

**결정**: 스타일링 도구로 Tailwind CSS를 사용한다.

**이유**:
- 별도 CSS 파일 없이 컴포넌트 단위로 스타일 관리가 가능하다.
- 나중에 다른 UI 라이브러리로 교체 가능하다.
