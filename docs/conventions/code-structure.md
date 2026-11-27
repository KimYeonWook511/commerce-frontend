# 코드 구조 컨벤션

폴더별 역할과 지금 구조는 [architecture.md](../architecture.md)에 있다. 이 문서는 코드를 쓸 때 지킬 규칙이다.

---

## 상태 관리

- 서버 상태(API 응답 데이터)는 TanStack Query로 관리한다.
- 클라이언트 상태(인증 등)는 Zustand로 관리한다.
- 폼 상태는 React Hook Form으로 관리한다.

---

## API 호출

- API 호출은 `src/api/`를 통해서만 한다. 컴포넌트에서 `apiClient`를 직접 부르지 않고 `src/hooks/`의 hook을 쓴다.

---

## 플랫폼 독립 레이어

`src/api/`, `src/hooks/`, `src/store/`는 나중에 React Native 앱에서 그대로 다시 쓴다([ADR](../adr/20260611-pr14-platform-independent-layers.md)).

- 이 세 폴더에서 `window`, `document`를 직접 참조하지 않는다.
- `localStorage`는 `src/store/authStore.ts`에서만 접근한다. 저장소를 바꿀 때 이 파일 하나만 고치면 되게 하려는 것이다.

---

## 그 밖

- 기존 프로젝트 패턴과 폴더 구조를 따른다.
- 쓰이지 않는 추상화나 코드를 미리 만들지 않는다.
