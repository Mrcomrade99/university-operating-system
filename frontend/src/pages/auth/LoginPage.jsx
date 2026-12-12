import { zodResolver } from '@hookform/resolvers/zod';
import { Eye, EyeOff, GraduationCap, LogIn, ShieldCheck } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { z } from 'zod';
import { Alert, Button, Field, Input } from '../../components/common/ui';
import { homeFor, useAuth } from '../../context/AuthContext';
import { errorMessage } from '../../services/api';

const schema = z.object({
  identifier: z.string().trim().min(3, 'Enter your roll number or email'),
  password: z.string().min(1, 'Enter your password')
});

export default function LoginPage() {
  const { login, status, user } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [error, setError] = useState(null);
  const [show, setShow] = useState(false);
  const { register, handleSubmit, formState } = useForm({ resolver: zodResolver(schema), defaultValues: { identifier: '', password: '' } });

  if (status === 'authenticated') return <Navigate to={homeFor(user.role)} replace />;

  const onSubmit = async ({ identifier, password }) => {
    setError(null);
    try {
      const u = await login(identifier, password);
      const from = location.state?.from;
      navigate(from && from.startsWith(homeFor(u.role)) ? from : homeFor(u.role), { replace: true });
    } catch (err) {
      setError(errorMessage(err, 'Login failed'));
    }
  };

  return (
    <div className="grid min-h-screen lg:grid-cols-2">
      <div className="relative hidden flex-col justify-between overflow-hidden bg-brand-900 p-12 text-white lg:flex">
        <div className="flex items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-white/10">
            <GraduationCap className="h-6 w-6" aria-hidden />
          </span>
          <div>
            <p className="font-semibold">UniversityOS</p>
            <p className="text-xs text-brand-200">COMSATS University Islamabad, Abbottabad Campus</p>
          </div>
        </div>
        <div className="max-w-md">
          <h1 className="text-3xl font-semibold leading-tight">Registration, fees and results in one fair, reliable portal.</h1>
          <ul className="mt-6 space-y-3 text-sm text-brand-100">
            <li>• Staggered registration slots — seats go by schedule, not internet speed.</li>
            <li>• Verifiable fee challans with QR codes.</li>
            <li>• Clash-free date sheets and secure online exams.</li>
          </ul>
        </div>
        <p className="text-xs text-brand-300">CITE 2026 · University Chaos Challenge</p>
      </div>

      <div className="flex items-center justify-center px-6 py-12">
        <div className="w-full max-w-sm">
          <div className="mb-8 lg:hidden">
            <GraduationCap className="h-8 w-8 text-brand-700" aria-hidden />
            <p className="mt-2 font-semibold text-brand-900">UniversityOS</p>
          </div>
          <h2 className="text-2xl font-semibold text-slate-900">Sign in</h2>
          <p className="mt-1 text-sm text-slate-500">Use your roll number or university email.</p>

          <form onSubmit={handleSubmit(onSubmit)} className="mt-8 space-y-4" noValidate>
            {error && <Alert tone="red">{error}</Alert>}
            <Field label="Roll number or email" htmlFor="identifier" error={formState.errors.identifier?.message}>
              <Input id="identifier" autoComplete="username" placeholder="FA24-BCS-001" aria-invalid={Boolean(formState.errors.identifier)} {...register('identifier')} />
            </Field>
            <Field label="Password" htmlFor="password" error={formState.errors.password?.message}>
              <div className="relative">
                <Input id="password" type={show ? 'text' : 'password'} autoComplete="current-password" aria-invalid={Boolean(formState.errors.password)} {...register('password')} />
                <button type="button" onClick={() => setShow((s) => !s)} className="absolute inset-y-0 right-0 flex items-center px-3 text-slate-400 hover:text-slate-600" aria-label={show ? 'Hide password' : 'Show password'}>
                  {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </Field>
            <Button type="submit" className="w-full" size="lg" icon={LogIn} loading={formState.isSubmitting}>
              Sign in
            </Button>
          </form>

          <Link to="/verify-challan" className="mt-8 flex items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-3 text-sm font-medium text-slate-700 hover:bg-slate-50">
            <ShieldCheck className="h-4 w-4 text-emerald-600" aria-hidden />
            Verify a fee challan
          </Link>
        </div>
      </div>
    </div>
  );
}
