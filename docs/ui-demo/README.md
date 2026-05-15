# NOEY UI Demo

## 목적

백엔드 없이 UX 흐름을 먼저 확정하기 위한 mock 데이터 기반 UI 데모다.
이 데모를 기반으로 이후 실제 API를 연결하거나 UX를 개선한다.
포트폴리오 공개용으로 Vercel 배포 후 백엔드 없이 접근 가능하다.

## 키스크린

| 스크린 | URL |
|---|---|
| 상품 목록 | `/` |
| 상품 상세 | `/products/:productId` |
| 로그인 | `/login` |
| 회원가입 | `/signup` |
| 주문 내역 | `/orders` |
| 404 | `*` |

## 버전 로드맵

| 버전 | 내용 |
|---|---|
| `ui-demo/v1` | mock 데이터 기반 UI 데모 (현재) |
| `ui-demo/v2` | 실제 API 연결 |
| `ui-demo/v3` | UX 개선 또는 기능 추가 |

## 로컬 실행

```bash
npm install
npm run dev
```
