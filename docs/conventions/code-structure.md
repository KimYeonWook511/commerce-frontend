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
- 로그인이 필요한 요청은 `requestAsMember`로 보내고, 화면이 보고 있는 회원의 번호를 넘긴다. 로그인이 필요 없는 요청은 `apiClient`로 보낸다.
- `requestAsMember`는 `UNAUTHORIZED`를 받은 요청을 저절로 다시 보내지 않는다. 다시 보내도 되는 요청만 `resend: true`를 준다.

---

## 데모 단계 (mock 데이터)

서버 API를 연결하기 전까지 화면은 mock 데이터로 돈다. 지금 mock으로 도는 화면은 없고 `src/mocks/` 폴더도 없다. 아직 비어 있는 관리자 재고 화면을 mock으로 만들 때 이 절을 따른다. 데모는 별도 앱이나 브랜치를 두지 않고 같은 앱을 mock 데이터로 채우는 단계다.

- 화면은 데모 단계에도 hook으로만 데이터를 받는다. `src/mocks/`를 화면에서 가져오지 않는다.
- 데모 단계의 hook은 `src/mocks/`의 데이터를 돌려준다. mock은 `src/api/`의 응답 타입을 쓴다.
- 데모 단계의 hook도 API를 연결했을 때와 같은 인자와 반환 모양으로 만든다. 서버 데이터는 TanStack Query의 query·mutation으로 돌려준다.
- mock 데이터를 store에 두지 않는다. store에는 클라이언트 상태만 둔다.
- API를 연결할 때는 hook 안만 서버 호출로 바꾸고 그 mock을 지운다. 아직 연결하지 않은 다른 mock이 그 데이터를 쓰면 데이터는 남기고 타입을 `src/mocks/`에서 정의한다. 화면 코드는 고치지 않는다. 다만 계약이 요구하는 입력이나 실패 안내가 mock 화면에 없으면 더하고, 서버에 연결하기 전의 임시 처리는 지운다.

---

## 플랫폼 독립 레이어

`src/api/`, `src/hooks/`, `src/store/`는 나중에 React Native 앱에서 그대로 다시 쓴다([ADR](../adr/20261222-pr65-local-storage-in-three-stores.md)).

- 이 세 폴더와 hook이 가져오는 `src/mocks/`에서 `window`, `document`를 직접 참조하지 않는다.
- `localStorage` 같은 브라우저 저장소는 `src/store/authStore.ts`, `src/store/paymentApprovalStore.ts`, `src/store/cancelKeyStore.ts`에서만 접근한다. 저장소를 바꿀 때 이 세 파일만 고치면 되게 하려는 것이다. `paymentApprovalStore.ts`는 결제 승인 요청 기록만, `cancelKeyStore.ts`는 결과를 모르는 취소의 취소 멱등 키만 다룬다.

---

## 관리자 코드

- 관리자만 쓰는 코드는 `src/api/`, `src/hooks/`, `src/components/`, `src/pages/` 아래의 `admin/` 폴더에 둔다.
- 관리자 화면은 `src/pages/admin/index.ts`에서 내보내고, `src/router/index.tsx`가 `import()`로 내려받는다.
- `admin/` 폴더 밖의 코드는 `admin/` 폴더의 것을 `import`로 가져오지 않는다. 가져오면 구매자가 받는 파일에 관리자 코드가 든다. 라우터의 `import()`와 테스트는 예외다.

---

## 테스트

- 테스트는 Vitest와 Testing Library로 쓰고 대상 파일 옆에 `*.test.ts(x)`로 둔다. `npm test`로 돌린다.
- 서버에 연결한 기능의 테스트는 `src/test/`의 가짜 서버로 나간 요청을 본다([ADR](../adr/20261227-pr70-tests-see-sent-requests.md)).
- 테스트 파일은 '데모 단계'와 '플랫폼 독립 레이어'의 제약을 받지 않는다. mock 모듈과 `localStorage`를 직접 다뤄도 된다.

---

## 그 밖

- 기존 프로젝트 패턴과 폴더 구조를 따른다.
- 쓰이지 않는 추상화나 코드를 미리 만들지 않는다.
