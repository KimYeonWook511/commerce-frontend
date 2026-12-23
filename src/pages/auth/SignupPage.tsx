import { motion } from 'framer-motion'
import { useRef } from 'react'
import { useForm } from 'react-hook-form'
import { Link, useNavigate } from 'react-router-dom'
import type { AuthError, SignupRequest } from '../../api/auth'
import { CHECK_INPUT_MESSAGE, isBlank, reasonsOf } from '../../components/auth/authForm'
import { LOGIN_PATH, useAuthScreenState, type AuthScreenState } from '../../components/auth/returnTo'
import Button from '../../components/ui/Button'
import Card from '../../components/ui/Card'
import Input from '../../components/ui/Input'
import { useSignup } from '../../hooks/useAuth'

interface SignupForm extends SignupRequest {
  passwordConfirm: string
}

const FIELDS = ['email', 'password', 'username'] as const

/** 칸을 가리키지 않는 안내가 있으면 그 종류다. */
const noticeOf = (error: AuthError): 'checkInput' | 'unknown' | null => {
  switch (error.code) {
    case 'INVALID_REQUEST':
      return reasonsOf(error, FIELDS).length > 0 ? null : 'checkInput'
    case 'EMAIL_ALREADY_REGISTERED':
    case 'MEMBER_CREATED_WITHOUT_LOGIN':
      return null
    default:
      return 'unknown'
  }
}

export default function SignupPage() {
  const navigate = useNavigate()
  const authScreenState = useAuthScreenState()
  const signup = useSignup()
  /** 버튼이 막히기 전의 두 번째 누름을 거른다 */
  const isSendingRef = useRef(false)
  const {
    register,
    handleSubmit,
    getValues,
    setError,
    trigger,
    formState: { errors },
  } = useForm<SignupForm>({ defaultValues: { email: '', password: '', passwordConfirm: '', username: '' } })

  const onSubmit = ({ email, password, username }: SignupForm) => {
    if (isSendingRef.current) return
    isSendingRef.current = true
    signup.mutate(
      { email, password, username },
      {
        onError: (error) => {
          if (error.code === 'MEMBER_CREATED_WITHOUT_LOGIN') {
            const state: AuthScreenState = { ...authScreenState, signedUpEmail: email }
            void navigate(LOGIN_PATH, { replace: true, state })
          } else if (error.code === 'EMAIL_ALREADY_REGISTERED') {
            setError('email', { message: '이미 가입된 이메일입니다.' })
          } else {
            reasonsOf(error, FIELDS).forEach(({ field, message }) => setError(field, { message }))
          }
        },
        onSettled: () => {
          isSendingRef.current = false
        },
      },
    )
  }

  const notice = signup.error && noticeOf(signup.error)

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
          <h1 className="text-xl font-semibold mb-6">회원가입</h1>
          <form noValidate onSubmit={(event) => void handleSubmit(onSubmit)(event)} className="flex flex-col gap-4">
            {notice && (
              <div role="alert" className="rounded-(--radius-md) bg-(--color-surface) p-4 text-sm">
                {notice === 'checkInput' ? (
                  <p>{CHECK_INPUT_MESSAGE}</p>
                ) : (
                  <>
                    <p>가입됐는지 확인하지 못했습니다. 로그인해 보고, 안 되면 다시 가입해 주세요.</p>
                    <Link to={LOGIN_PATH} state={authScreenState} className="mt-2 inline-block font-medium underline">
                      로그인
                    </Link>
                  </>
                )}
              </div>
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
              label="비밀번호(8~20자)"
              type="password"
              autoComplete="new-password"
              placeholder="비밀번호를 입력하세요"
              error={errors.password?.message}
              {...register('password', {
                required: '비밀번호를 입력해 주세요',
                onChange: () => {
                  if (getValues('passwordConfirm')) void trigger('passwordConfirm')
                },
              })}
            />
            <Input
              label="비밀번호 확인"
              type="password"
              autoComplete="new-password"
              placeholder="비밀번호를 다시 입력하세요"
              error={errors.passwordConfirm?.message}
              {...register('passwordConfirm', {
                required: '비밀번호를 다시 입력해 주세요',
                validate: (value) => value === getValues('password') || '비밀번호가 일치하지 않습니다',
              })}
            />
            <Input
              label="이름(1~12자)"
              type="text"
              placeholder="이름을 입력하세요"
              error={errors.username?.message}
              {...register('username', { validate: (value) => !isBlank(value) || '이름을 입력해 주세요' })}
            />
            <Button type="submit" loading={signup.isPending} className="w-full mt-2">
              회원가입
            </Button>
          </form>
        </Card>
        <p className="text-center text-sm text-(--color-muted) mt-6">
          이미 계정이 있으신가요?{' '}
          <Link
            to={LOGIN_PATH}
            state={authScreenState}
            className="text-(--color-primary) font-medium hover:underline"
          >
            로그인
          </Link>
        </p>
      </motion.div>
    </div>
  )
}
