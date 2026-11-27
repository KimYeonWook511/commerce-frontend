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

---

### ADR-005: 위험한 명령은 hook이 아니라 permissions.deny와 GitHub 보호로 막는다

- **결정**: Bash 명령을 검사하던 PreToolUse 정책 hook을 없앤다. 되돌릴 수 없는 로컬 명령(`git reset --hard`, force push, `rm -rf`)과 브랜치 보호 설정 변경은 `.claude/settings.json`의 `permissions.deny`로 막고, `main`·`develop`은 GitHub branch protection(PR 필수, 관리자 포함, force push·삭제 금지)에 맡긴다.
- **이유**: hook은 셸 문법을 스크립트 안에서 다시 해석해야 해서, 판정이 틀리지 않게 스크립트와 테스트를 계속 고쳐야 했다. deny는 Claude Code에 내장된 기능이라 유지할 코드가 없고 bypass 모드에서도 지켜진다.
- **트레이드오프**:
  - deny는 명령 모양만 보므로 `bash -c "rm -rf …"`, `/bin/rm -rf`, `git -C . push -f` 같은 형태는 잡지 못한다. 막으려는 것은 실수라 이 한계는 감수한다.
  - `git checkout -- <파일>`은 더 이상 막지 않는다. 지정한 파일만 되돌리는 명령이라 사용자가 요청하면 바로 처리되는 편이 낫다.
  - 피처 브랜치에서도 force push와 `rm -rf`가 막힌다. 필요하면 사용자가 직접 실행한다.
