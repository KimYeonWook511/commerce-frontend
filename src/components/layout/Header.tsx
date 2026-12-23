import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { toast } from 'sonner'
import { useLogout } from '../../hooks/useAuth'
import { useCartItemCount } from '../../hooks/useCart'
import { useAuthStore } from '../../store/authStore'
import { LOGIN_PATH, SIGNUP_PATH, authScreenStateFrom, useAuthScreenState } from '../auth/returnTo'
import { CART_PATH } from '../cart/paths'

const CART_AUTH_STATE = authScreenStateFrom({ pathname: CART_PATH, search: '', hash: '', state: null })

const CATEGORIES = ['상의', '하의', '아우터', '가방', '신발'] as const

export default function Header() {
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const activeCategory = searchParams.get('category') ?? ''

  const authScreenState = useAuthScreenState()
  const user = useAuthStore((state) => state.user)
  const { logout, isLoggingOut } = useLogout()
  const cartItemCount = useCartItemCount()
  const [dropdownOpen, setDropdownOpen] = useState(false)
  const dropdownRef = useRef<HTMLDivElement>(null)
  if (!user && dropdownOpen) setDropdownOpen(false)

  useEffect(() => {
    const handleClick = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setDropdownOpen(false)
      }
    }
    document.addEventListener('mousedown', handleClick)
    return () => document.removeEventListener('mousedown', handleClick)
  }, [])

  const handleCategoryClick = (category: string) => {
    const params = new URLSearchParams(searchParams)
    if (category === activeCategory) {
      params.delete('category')
    } else {
      params.set('category', category)
    }
    navigate(`/?${params.toString()}`)
  }

  const handleLogout = () => {
    // 화면을 옮겨 헤더가 새로 그려져도 알리도록 mutate의 callback이 아니라 promise로 받는다.
    void logout().then((result) => {
      if (result === 'unknown') toast.error('로그아웃하지 못했습니다. 잠시 뒤 다시 해 주세요.')
    })
  }

  return (
    <header className="sticky top-0 z-50 bg-white/95 backdrop-blur-sm border-b border-(--color-border)">
      <div className="max-w-6xl mx-auto px-4 md:px-8 h-14 flex items-center gap-6">
        {/* 로고 */}
        <Link to="/" className="font-bold tracking-widest text-sm shrink-0">
          NOEY
        </Link>

        {/* GNB 카테고리 — 데스크톱 */}
        <nav className="hidden md:flex items-center gap-1 flex-1">
          {CATEGORIES.map((cat) => (
            <button
              key={cat}
              onClick={() => handleCategoryClick(cat)}
              className={`px-3 py-1.5 text-sm rounded-(--radius-sm) transition-colors cursor-pointer ${
                activeCategory === cat
                  ? 'font-semibold text-(--color-primary)'
                  : 'text-(--color-muted) hover:text-(--color-primary)'
              }`}
            >
              {cat}
            </button>
          ))}
        </nav>

        <div className="ml-auto flex items-center gap-3">
          {/* 장바구니 */}
          <Link
            to={user ? CART_PATH : LOGIN_PATH}
            state={user ? undefined : CART_AUTH_STATE}
            className="flex items-center gap-1 text-(--color-muted) hover:text-(--color-primary) transition-colors"
            aria-label={cartItemCount === undefined ? '장바구니' : `장바구니, 상품 ${cartItemCount}개`}
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <path d="M6 2L3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z" />
              <line x1="3" y1="6" x2="21" y2="6" />
              <path d="M16 10a4 4 0 0 1-8 0" />
            </svg>
            {cartItemCount !== undefined && <span className="text-xs font-medium">{cartItemCount}</span>}
          </Link>

          {/* 데스크톱 — 인증 버튼 */}
          {user ? (
            <div className="hidden md:flex items-center gap-2">
              <Link to="/orders" className="text-sm text-(--color-muted) hover:text-(--color-primary) transition-colors">
                주문내역
              </Link>
              <button
                onClick={handleLogout}
                disabled={isLoggingOut}
                className="text-sm text-(--color-muted) hover:text-(--color-primary) transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                로그아웃
              </button>
            </div>
          ) : (
            <div className="hidden md:flex items-center gap-2">
              <Link
                to={LOGIN_PATH}
                state={authScreenState}
                className="text-sm text-(--color-muted) hover:text-(--color-primary) transition-colors"
              >
                로그인
              </Link>
              <Link
                to={SIGNUP_PATH}
                state={authScreenState}
                className="text-sm bg-(--color-primary) text-white px-3 py-1.5 rounded-(--radius-md) hover:bg-(--color-primary-hover) transition-colors"
              >
                회원가입
              </Link>
            </div>
          )}

          {/* 모바일 — 프로필 아이콘 */}
          <div className="relative md:hidden" ref={dropdownRef}>
            <button
              onClick={() => {
                if (user) {
                  setDropdownOpen((v) => !v)
                } else {
                  navigate(LOGIN_PATH, { state: authScreenState })
                }
              }}
              className="text-(--color-muted) hover:text-(--color-primary) transition-colors cursor-pointer"
              aria-label="계정"
            >
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
                <circle cx="12" cy="7" r="4" />
              </svg>
            </button>
            {dropdownOpen && (
              <div className="absolute right-0 top-9 w-36 bg-white border border-(--color-border) rounded-(--radius-md) shadow-(--shadow-elevated) py-1">
                <Link
                  to="/orders"
                  onClick={() => setDropdownOpen(false)}
                  className="block px-4 py-2 text-sm text-(--color-primary) hover:bg-(--color-surface)"
                >
                  주문내역
                </Link>
                <button
                  onClick={handleLogout}
                  disabled={isLoggingOut}
                  className="w-full text-left px-4 py-2 text-sm text-(--color-primary) hover:bg-(--color-surface) cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  로그아웃
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </header>
  )
}
