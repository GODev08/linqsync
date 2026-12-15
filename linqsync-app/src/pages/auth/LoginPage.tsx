import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Mail, Lock, ArrowRight } from 'lucide-react';
import { LinqLogo } from '../../components/brand/LinqLogo';
import toast from 'react-hot-toast';

import { supabase } from '../../lib/supabase';
import { formatAuthError, withAuthTimeout } from '../../lib/authErrors';
import { afterAuthLock } from '../../lib/authUtils';
import { registerUserInDatabase } from '../../lib/registerUser';
import { PROFILE_SETUP_FAILED, setupError } from '../../lib/setupError';
import { useAuthStore } from '../../store/authStore';

export function LoginPage() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const refCode = params.get('ref');

  const [tab, setTab] = useState<'password' | 'magic'>('password');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [magicSent, setMagicSent] = useState(false);

  const handlePasswordLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    try {
      const { data, error } = await withAuthTimeout(
        supabase.auth.signInWithPassword({ email, password }),
      );

      if (error) {
        toast.error(formatAuthError(error, 'Sign in failed'));
        return;
      }

      if (!data.session?.user) {
        toast.error('Sign in failed. Please try again.');
        return;
      }

      await afterAuthLock(() => useAuthStore.getState().fetchProfile(data.session!.user.id));

      if (!useAuthStore.getState().user) {
        const meta = data.session.user.user_metadata as Record<string, string | null> | undefined;
        const registerResult = await registerUserInDatabase(data.session.user.id, {
          email: data.session.user.email ?? email,
          fullName: meta?.full_name ?? data.session.user.email?.split('@')[0] ?? 'User',
          role: meta?.role ?? 'other',
          specialty: meta?.specialty ?? null,
          referrerCode: meta?.referrer_code ?? meta?.referral_code ?? null,
        });

        if (registerResult.ok === false) {
          toast.error(registerResult.message);
          await supabase.auth.signOut();
          return;
        }

        await afterAuthLock(() => useAuthStore.getState().fetchProfile(data.session!.user.id));
      }

      if (!useAuthStore.getState().user) {
        toast.error(
          setupError(
            PROFILE_SETUP_FAILED,
            'Signed in but no public.users row — check the on_auth_user_created trigger and the ensure-profile function',
          ),
        );
        await supabase.auth.signOut();
        return;
      }

      navigate('/dashboard');
    } catch (err) {
      toast.error(formatAuthError(err, 'Sign in failed'));
    } finally {
      setLoading(false);
    }
  };

  const handleMagicLink = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    try {
      const { error } = await withAuthTimeout(
        supabase.auth.signInWithOtp({
          email,
          options: { emailRedirectTo: `${window.location.origin}/dashboard` },
        }),
      );
      if (error) {
        toast.error(formatAuthError(error, 'Could not send magic link'));
        return;
      }
      setMagicSent(true);
    } catch (err) {
      toast.error(formatAuthError(err, 'Could not send magic link'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-gray-50 flex">
      {/* Left brand panel */}
      <div className="hidden lg:flex lg:w-1/2 bg-primary-600 flex-col justify-between p-12">
        <LinqLogo variant="dark" linkTo="/" className="[&_span]:text-[1.35rem]" />
        <div>
          <h1 className="text-4xl font-bold text-white leading-tight mb-4">
            Connect. Collaborate.<br />Build Together.
          </h1>
          <p className="text-primary-100 text-lg">
            The professional network built for the construction and real estate industry.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-4 text-primary-100 text-sm">
          <span>Free to join</span>
          <span aria-hidden>·</span>
          <span>Share project briefs</span>
          <span aria-hidden>·</span>
          <span>Earn referral commissions</span>
        </div>
      </div>

      {/* Right auth panel */}
      <div className="flex-1 flex items-center justify-center p-8">
        <div className="w-full max-w-sm">
          <div className="lg:hidden mb-8">
            <LinqLogo variant="light" linkTo="/" />
          </div>

          <h2 className="text-2xl font-bold text-gray-900 mb-1">Welcome back</h2>
          <p className="text-gray-500 text-sm mb-6">Sign in to your account</p>

          {/* Tabs */}
          <div className="flex bg-gray-100 rounded-lg p-1 mb-6">
            <button
              onClick={() => {
                setTab('password');
                setMagicSent(false);
              }}
              className={`flex-1 py-2 text-sm font-medium rounded-md transition-all ${tab === 'password' ? 'bg-white shadow-xs text-gray-900' : 'text-gray-500 hover:text-gray-700'}`}
            >
              Password
            </button>
            <button
              onClick={() => setTab('magic')}
              className={`flex-1 py-2 text-sm font-medium rounded-md transition-all ${tab === 'magic' ? 'bg-white shadow-xs text-gray-900' : 'text-gray-500 hover:text-gray-700'}`}
            >
              Magic Link
            </button>
          </div>

          {tab === 'password' ? (
            <form onSubmit={handlePasswordLogin} className="space-y-4">
              <div className="form-group">
                <label className="label">Email address</label>
                <div className="relative">
                  <Mail size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                  <input
                    type="email"
                    className="input pl-10"
                    placeholder="you@example.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    required
                  />
                </div>
              </div>
              <div className="form-group">
                <label className="label">Password</label>
                <div className="relative">
                  <Lock size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                  <input
                    type="password"
                    className="input pl-10"
                    placeholder="••••••••"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    required
                  />
                </div>
              </div>
              <button type="submit" className="btn-primary w-full" disabled={loading}>
                {loading ? 'Signing in…' : 'Sign in'}
                {!loading && <ArrowRight size={16} />}
              </button>
            </form>
          ) : magicSent ? (
            <div className="text-center py-8">
              <div className="w-12 h-12 bg-success-50 rounded-full flex items-center justify-center mx-auto mb-4">
                <Mail size={24} className="text-success-500" />
              </div>
              <h3 className="font-semibold text-gray-900 mb-1">Check your email</h3>
              <p className="text-sm text-gray-500">
                We sent a magic link to <strong>{email}</strong>
              </p>
            </div>
          ) : (
            <form onSubmit={handleMagicLink} className="space-y-4">
              <div className="form-group">
                <label className="label">Email address</label>
                <div className="relative">
                  <Mail size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                  <input
                    type="email"
                    className="input pl-10"
                    placeholder="you@example.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    required
                  />
                </div>
              </div>
              <button type="submit" className="btn-primary w-full" disabled={loading}>
                {loading ? 'Sending…' : 'Send magic link'}
                {!loading && <ArrowRight size={16} />}
              </button>
            </form>
          )}

          <p className="text-sm text-gray-500 text-center mt-6">
            Don&apos;t have an account?{' '}
            <Link
              to={refCode ? `/join?ref=${refCode}` : '/signup'}
              className="text-primary-600 font-semibold hover:underline"
            >
              Sign up
            </Link>
          </p>
        </div>
      </div>
    </div>
  );
}

