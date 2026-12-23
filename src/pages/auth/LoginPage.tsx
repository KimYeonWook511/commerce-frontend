import { motion } from 'framer-motion'
import { useEffect, useRef, useState } from 'react'
import { useForm } from 'react-hook-form'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import type { AuthError, LoginRequest } from '../../api/auth'
import { CHECK_INPUT_MESSAGE, isBlank, reasonsOf } from '../../components/auth/authForm'
import { SIGNUP_PATH, authScreenStateFrom, signedUpEmailOf } from '../../components/auth/returnTo'
import Button from '../../components/ui/Button'
import Card from '../../components/ui/Card'
import Input from '../../components/ui/Input'
import { useLogin } from '../../hooks/useAuth'

const FIELDS = ['email', 'password'] as const

/** 칸을 가리키지 않는 안내다. 칸에 보일 사유가 있으면 `null`이다. */
const noticeOf = (error: AuthError): string | null => {
  switch (error.code) {
    case 'INVALID_REQUEST':
      return reasonsOf(error, FIELDS).length > 0 ? null : CHECK_INPUT_MESSAGE
    case 'INVALID_CREDENTIALS':
      return '이메일이나 비밀번호가 맞지 않습니다.'
    case 'LOGIN_UNAVAILABLE':
      return '지금은 로그인할 수 없습니다. 잠시 뒤 다시 해 주세요.'
    default:
      return '로그인하지 못했습니다. 잠시 뒤 다시 해 주세요.'
  }
}

export default function LoginPage() {
  const location = useLocation()
  const navigate = useNavigate()
  const login = useLogin()
  /** 버튼이 막히기 전의 두 번째 누름을 거른다 */
  const isSendingRef = useRef(false)
  const [signedUpEmail] = useState(() => signedUpEmailOf(location.state))
  const {
    register,
    handleSubmit,
    setError,
    setValue,
    formState: { errors },
  } = useForm<LoginRequest>({ defaultValues: { email: signedUpEmail ?? '', password: '' } })

  // 뒤로 가기나 새로고침으로 다시 열었을 때 이메일이 보이지 않도록 방문 기록에서 지운다.
  const hasSignedUpEmail = signedUpEmailOf(location.state) !== undefined
  useEffect(() => {
    if (hasSignedUpEmail) void navigate(location, { replace: true, state: authScreenStateFrom(location) })
  }, [hasSignedUpEmail, location, navigate])

  const onSubmit = (values: LoginRequest) => {
    if (isSendingRef.current) return
    isSendingRef.current = true
    login.mutate(values, {
      onError: (error) => {
        reasonsOf(error, FIELDS).forEach(({ field, message }) => setError(field, { message }))
        if (error.code !== 'INVALID_CREDENTIALS' && error.code !== 'INVALID_REQUEST') setValue('password', '')
      },
      onSettled: () => {
        isSendingRef.current = false
      },
    })
  }

  const signedUpNotice = signedUpEmail !== undefined && login.isIdle ? '가입됐습니다. 로그인해 주세요.' : null
  const notice = login.error ? noticeOf(login.error) : signedUpNotice

  return (
    <div className="min-h-screen flex items-center justify-center px-4">
      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.2, ease: 'easeOut' }}
        className="w-full max-w-sm"
      >
        <div className="text-center mb-8">
          <Link to="/" className="text-2xl font-bold tracking-widest">
            NOEY
          </Link>
        </div>
        <Card className="p-8">
          <h1 className="text-xl font-semibold mb-6">로그인</h1>
          <form noValidate onSubmit={(event) => void handleSubmit(onSubmit)(event)} className="flex flex-col gap-4">
            {notice && (
              <p role="alert" className="rounded-(--radius-md) bg-(--color-surface) p-4 text-sm">
                {notice}
              </p>
            )}
            <Input
              label="이메일"
              type="text"
              inputMode="email"
              autoComplete="username"
              placeholder="이메일을 입력하세요"
              error={errors.email?.message}
              {...register('email', { validate: (value) => !isBlank(value) || '이메일을 입력해 주세요' })}
            />
            <Input
              label="비밀번호"
              type="password"
              autoComplete="current-password"
              placeholder="비밀번호를 입력하세요"
              error={errors.password?.message}
              {...register('password', { required: '비밀번호를 입력해 주세요' })}
            />
            <Button type="submit" loading={login.isPending} className="w-full mt-2">
              로그인
            </Button>
          </form>
        </Card>
        <p className="text-center text-sm text-(--color-muted) mt-6">
          아직 계정이 없으신가요?{' '}
          <Link
            to={SIGNUP_PATH}
            state={authScreenStateFrom(location)}
            className="text-(--color-primary) font-medium hover:underline"
          >
            회원가입
          </Link>
        </p>
      </motion.div>
    </div>
  )
}
