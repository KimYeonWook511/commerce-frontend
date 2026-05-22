# 브랜치 컨벤션

이 문서는 현재 Repo에서 사용하는 브랜치 이름 규칙을 정의한다.

## 허용 브랜치 타입

- `feature/<name>`: 새 기능 개발
- `fix/<name>`: 버그 수정
- `docs/<name>`: 문서 작업
- `chore/<name>`: 설정, 도구, 자동화, 운영성 작업
- `refactor/<name>`: 동작 변화 없는 구조 개선
- `test/<name>`: 테스트 추가 또는 수정

## 기본 원칙

- 브랜치 이름은 `<type>/<name>` 형식을 따른다.
- `/` 뒤의 `name`은 kebab-case를 사용한다.
- 하나의 브랜치는 하나의 작업 의도를 표현한다. 관련 없는 작업을 같은 브랜치에 섞지 않는다.
- 브랜치는 `develop`에서 분기하고, PR도 `develop`을 base로 생성한다.
- 기능 내부 `phase`는 작업 분해 단위로만 사용하고, 브랜치 이름에는 넣지 않는다.

## 예시

- `feature/product-list`
- `fix/auth-token-expiry`
- `docs/architecture-update`
- `chore/claude-code-skill-port`
- `refactor/api-client-interceptor`
- `test/auth-store`

## worktree로 브랜치 생성하기

브랜치 생성 시 반드시 `git worktree add`를 사용한다. `git switch -c`, `git checkout -b`는 사용하지 않는다.

worktree 방식은 현재 작업 중인 브랜치를 checkout하지 않고 별도 디렉토리에서 새 브랜치를 독립적으로 작업할 수 있다.

worktree 디렉토리는 repo 루트의 `worktrees/` 아래에 생성한다. `worktrees/`는 `.gitignore`에 등록되어 있다.

```bash
# 브랜치 생성 (develop 기준)
git worktree add worktrees/<type>-<name> -b <type>/<name> develop

# 기존 브랜치로 worktree 생성 (원격/로컬에 이미 존재하는 브랜치)
git worktree add worktrees/<type>-<name> <type>/<name>

# 예시
git worktree add worktrees/feature-product-list -b feature/product-list develop
git worktree add worktrees/fix-auth-token-expiry -b fix/auth-token-expiry develop
git worktree add worktrees/feature-product-list feature/product-list

# 작업 후 정리
git worktree remove worktrees/feature-product-list
```

worktree 디렉토리명은 브랜치 이름의 `/`를 `-`로 바꾼 형태를 사용한다. (`feature/product-list` → `feature-product-list`)

## 사전 확인

- `git worktree add` 실행 전 반드시 이 문서를 읽고 타입/형식/디렉토리명 규칙을 검증한다.
