import { motion } from 'framer-motion'
import { useForm } from 'react-hook-form'
import { Link } from 'react-router-dom'
import Button from '../../components/ui/Button'
import Card from '../../components/ui/Card'
import Input from '../../components/ui/Input'
import { useSignup } from '../../hooks/useAuth'

interface SignupForm {
  email: string
  password: string
  passwordConfirm: string
}

export default function SignupPage() {
  const signup = useSignup()
  const {
    register,
    handleSubmit,
    getValues,
    trigger,
    formState: { errors, isSubmitting },
  } = useForm<SignupForm>()

  const onSubmit = async (data: SignupForm) => {
    signup(data.email)
  }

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
          <form onSubmit={handleSubmit(onSubmit)} className="flex flex-col gap-4">
            <Input
              label="이메일"
              type="email"
              placeholder="이메일을 입력하세요"
              error={errors.email?.message}
              {...register('email', { required: '이메일을 입력해주세요' })}
            />
            <Input
              label="비밀번호"
              type="password"
              placeholder="비밀번호를 입력하세요"
              error={errors.password?.message}
              {...register('password', {
                required: '비밀번호를 입력해주세요',
                minLength: { value: 8, message: '비밀번호는 8자 이상이어야 합니다' },
                onChange: () => { if (getValues('passwordConfirm')) trigger('passwordConfirm') },
              })}
            />
            <Input
              label="비밀번호 확인"
              type="password"
              placeholder="비밀번호를 다시 입력하세요"
              error={errors.passwordConfirm?.message}
              {...register('passwordConfirm', {
                required: '비밀번호를 다시 입력해주세요',
                validate: (v) => v === getValues('password') || '비밀번호가 일치하지 않습니다',
              })}
            />
            <Button type="submit" loading={isSubmitting} className="w-full mt-2">
              회원가입
            </Button>
          </form>
        </Card>
        <p className="text-center text-sm text-(--color-muted) mt-6">
          이미 계정이 있으신가요?{' '}
          <Link to="/login" className="text-(--color-primary) font-medium hover:underline">
            로그인
          </Link>
        </p>
      </motion.div>
    </div>
  )
}
