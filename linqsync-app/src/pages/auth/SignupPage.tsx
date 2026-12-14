import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { supabase } from '../../lib/supabase';
import { formatAuthError } from '../../lib/authErrors';
import { registerUserInDatabase } from '../../lib/registerUser';
import { resolveSignupReferrer, linkPendingInvitesForEmail } from '../../lib/referral';
import { clearReferrerCode, readReferrerCode, storeReferrerCode } from '../../lib/referralStorage';
import { ArrowRight, ArrowLeft, Check } from 'lucide-react';
import { LinqLogo } from '../../components/brand/LinqLogo';
import toast from 'react-hot-toast';
import { USER_ROLES } from '../../lib/constants';

type SignupStep = 'account' | 'profile' | 'done';

export function SignupPage() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const emailFromUrl = params.get('email')?.trim() ?? '';
  const refFromUrl = emailFromUrl ? '' : (params.get('ref')?.trim() ?? '');
  const projectInviteByEmail = !!emailFromUrl;

  const [step, setStep] = useState<SignupStep>('account');
  const [loading, setLoading] = useState(false);

  const [email, setEmail] = useState(emailFromUrl);
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [role, setRole] = useState('');
  const [specialty, setSpecialty] = useState('');
  /** Code of the member who referred you — NOT your own share code */
  const [referrerCode, setReferrerCode] = useState(
    () => refFromUrl || (emailFromUrl ? '' : readReferrerCode() ?? ''),
  );
  /** Email confirmation is on: the account exists but has no session until the link is clicked. */
  const [needsEmailConfirm, setNeedsEmailConfirm] = useState(false);

  // Keep ?ref= for the whole signup (profile may be created after email confirmation).
  useEffect(() => {
    storeReferrerCode(refFromUrl);
  }, [refFromUrl]);

  const handleAccountStep = async (e: React.FormEvent) => {
    e.preventDefault();
    if (password.length < 8) {
      toast.error('Password must be at least 8 characters');
      return;
    }
    setStep('profile');
  };

  const handleProfileStep = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!role) {
      toast.error('Please select your role');
      return;
    }

    const trimmedReferrer = referrerCode.trim();

    const referrer = await resolveSignupReferrer({
      referrerCode: trimmedReferrer,
      signupEmail: email,
    });

    if (referrer.invalidCode) {
      toast.error(
        projectInviteByEmail
          ? `No pending invite found for ${email}. Ask the sender to re-invite this exact address, or leave the share code blank if you were not given one.`
          : 'That share code was not found. If you were invited by email to a project, leave the share code blank and use the same email as the invite.',
        { duration: 8000 },
      );
      return;
    }

    const codeForRegister =
      referrer.referralCodeForRegister ?? (trimmedReferrer || null);
    storeReferrerCode(codeForRegister);

    setLoading(true);

    try {
      const { data, error } = await supabase.auth.signUp({
        email,
        password,
        options: {
          emailRedirectTo: `${window.location.origin}/dashboard`,
          data: {
            full_name: fullName,
            role,
            specialty: specialty || null,
            referrer_code: codeForRegister,
            // The on_auth_user_created trigger (handle_new_user) reads this key to
            // set referred_by when the profile is created at signup.
            referral_code: codeForRegister,
          },
        },
      });

      if (error) {
        toast.error(formatAuthError(error, 'Sign up failed'));
        return;
      }

      if (!data.user) {
        toast.error(
          'Could not create account. This email may already be registered — try signing in instead.',
        );
        return;
      }

      if (!data.session) {
        // Confirmation email sent. The auth signup trigger creates the profile
        // (with referred_by from referrer_code); ensure-profile covers it on first login.
        setNeedsEmailConfirm(true);
        setStep('done');
        return;
      }

      await supabase.auth.setSession({
        access_token: data.session.access_token,
        refresh_token: data.session.refresh_token,
      });

      const registerResult = await registerUserInDatabase(data.user.id, {
        email,
        fullName,
        role,
        specialty: specialty || null,
        referrerCode: codeForRegister,
        referredById: referrer.referrerId,
      });

      if (registerResult.ok === false) {
        toast.error(registerResult.message);
        return;
      }

      await linkPendingInvitesForEmail(registerResult.userId, email);
      clearReferrerCode();
      const msg =
        referrer.source === 'project_invite'
          ? `Welcome! Your share code is ${registerResult.referralCode} — linked to your project invite.`
          : trimmedReferrer || referrer.source === 'referral_code'
            ? `Welcome! Your share code is ${registerResult.referralCode} (referral link applied).`
            : `Welcome! Your share code is ${registerResult.referralCode} — share it to earn commissions.`;
      toast.success(msg);
      setStep('done');
    } finally {
      setLoading(false);
    }
  };

  if (step === 'done' && needsEmailConfirm) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center p-8">
        <div className="max-w-md w-full text-center">
          <div className="w-16 h-16 bg-success-50 rounded-full flex items-center justify-center mx-auto mb-6">
            <Check size={32} className="text-success-500" />
          </div>
          <h2 className="text-2xl font-bold text-gray-900 mb-2">Check your email</h2>
          <p className="text-gray-500 mb-6">
            We sent a confirmation link to <strong>{email}</strong>. Open it to finish creating your
            account{referrerCode.trim() ? ' — your referral is saved' : ''}.
          </p>
          <button type="button" onClick={() => navigate('/login')} className="btn-primary w-full">
            Go to sign in <ArrowRight size={16} />
          </button>
        </div>
      </div>
    );
  }

  if (step === 'done') {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center p-8">
        <div className="max-w-md w-full text-center">
          <div className="w-16 h-16 bg-success-50 rounded-full flex items-center justify-center mx-auto mb-6">
            <Check size={32} className="text-success-500" />
          </div>
          <h2 className="text-2xl font-bold text-gray-900 mb-2">You&apos;re in!</h2>
          <p className="text-gray-500 mb-6">
            LinqSync is free to join. Post projects and share your card at no cost. Activate Tier 2
            later if you want to participate in commissions.
          </p>
          <button
            type="button"
            onClick={() => navigate('/dashboard')}
            className="btn-primary mb-3 w-full"
          >
            Go to dashboard <ArrowRight size={16} />
          </button>
          <button type="button" onClick={() => navigate('/dashboard')} className="btn-secondary w-full">
            Go to dashboard
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-50 flex">
      <div className="hidden lg:flex lg:w-1/2 bg-primary-600 flex-col justify-between p-12">
        <LinqLogo variant="dark" linkTo="/" className="[&_span]:text-[1.35rem]" />

        <div className="space-y-4">
          {(['account', 'profile'] as const).map((s, i) => {
            const stepStr = step as string;
            return (
              <div key={s} className="flex items-center gap-3">
                <div
                  className={`w-8 h-8 rounded-full flex items-center justify-center text-sm font-semibold border-2 ${
                    step === s
                      ? 'bg-white text-primary-600 border-white'
                      : (step === 'profile' && i === 0) || stepStr === 'done'
                        ? 'bg-primary-400 border-primary-400 text-white'
                        : 'border-primary-400 text-primary-300'
                  }`}
                >
                  {(step === 'profile' && i === 0) || stepStr === 'done' ? (
                    <Check size={14} />
                  ) : (
                    i + 1
                  )}
                </div>
                <span
                  className={`text-sm font-medium ${step === s ? 'text-white' : 'text-primary-200'}`}
                >
                  {s === 'account' ? 'Create account' : 'Your profile'}
                </span>
              </div>
            );
          })}
        </div>

        <div>
          <h1 className="text-3xl font-bold text-white leading-tight mb-3">
            Join the network built for builders.
          </h1>
          <p className="text-primary-100">
            Get your professional card, post projects, and earn referral commissions.
          </p>
        </div>
      </div>

      <div className="flex-1 flex items-center justify-center p-8">
        <div className="w-full max-w-sm">
          <div className="lg:hidden mb-8">
            <LinqLogo variant="light" linkTo="/" />
          </div>

          {step === 'account' ? (
            <>
              <h2 className="text-2xl font-bold text-gray-900 mb-1">Create your account</h2>
              <p className="text-gray-500 text-sm mb-6">Step 1 of 2</p>
              <form onSubmit={handleAccountStep} className="space-y-4">
                <div className="form-group">
                  <label className="label">Full name</label>
                  <input
                    type="text"
                    className="input"
                    placeholder="John Donovan"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    required
                  />
                </div>
                <div className="form-group">
                  <label className="label">Email address</label>
                  <input
                    type="email"
                    className="input"
                    placeholder="you@example.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    required
                  />
                </div>
                <div className="form-group">
                  <label className="label">Password</label>
                  <input
                    type="password"
                    className="input"
                    placeholder="Min. 8 characters"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    required
                    minLength={8}
                  />
                </div>
                {projectInviteByEmail && (
                  <div className="bg-brand-orange/10 border border-brand-orange/25 rounded-lg px-3 py-2 text-sm text-gray-800">
                    <strong>Project invite:</strong> use this email exactly —{' '}
                    <strong>{emailFromUrl}</strong>. Leave the share code blank on the next step.
                  </div>
                )}
                {refFromUrl && !projectInviteByEmail && (
                  <div className="bg-success-50 border border-success-500/20 rounded-lg px-3 py-2 text-sm text-success-700">
                    Referral code from link: <strong>{refFromUrl}</strong>
                  </div>
                )}
                <button type="submit" className="btn-primary w-full">
                  Continue <ArrowRight size={16} />
                </button>
              </form>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={() => setStep('account')}
                className="flex items-center gap-1 text-sm text-gray-500 hover:text-gray-700 mb-4"
              >
                <ArrowLeft size={14} /> Back
              </button>
              <h2 className="text-2xl font-bold text-gray-900 mb-1">Your profile</h2>
              <p className="text-gray-500 text-sm mb-6">Step 2 of 2</p>
              <form onSubmit={handleProfileStep} className="space-y-4">
                <div className="form-group">
                  <label className="label">Your role</label>
                  <select
                    className="input"
                    value={role}
                    onChange={(e) => setRole(e.target.value)}
                    required
                  >
                    <option value="">Select a role…</option>
                    {USER_ROLES.map((r) => (
                      <option key={r.value} value={r.value}>
                        {r.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="form-group">
                  <label className="label">
                    Specialty <span className="text-gray-400">(optional)</span>
                  </label>
                  <input
                    type="text"
                    className="input"
                    placeholder="e.g. High-rise structural design"
                    value={specialty}
                    onChange={(e) => setSpecialty(e.target.value)}
                  />
                </div>
                <div className="form-group">
                  <label className="label">
                    Friend&apos;s LinqSync share code <span className="text-gray-400">(optional)</span>
                  </label>
                  <input
                    type="text"
                    className="input"
                    placeholder="8-character code — not your invite email"
                    value={referrerCode}
                    onChange={(e) => setReferrerCode(e.target.value)}
                    autoComplete="off"
                  />
                  <p className="text-xs text-gray-500 mt-1.5">
                    <strong>Project invite by email?</strong> Use the same email as step 1 and leave
                    this blank. <strong>Referral link?</strong> Enter your friend&apos;s share code only.
                  </p>
                </div>
                <button type="submit" className="btn-primary w-full" disabled={loading}>
                  {loading ? 'Creating account…' : 'Create account'}
                  {!loading && <ArrowRight size={16} />}
                </button>
              </form>
            </>
          )}

          <p className="text-sm text-gray-500 text-center mt-6">
            Already have an account?{' '}
            <Link to="/login" className="text-primary-600 font-semibold hover:underline">
              Sign in
            </Link>
          </p>
        </div>
      </div>
    </div>
  );
}
