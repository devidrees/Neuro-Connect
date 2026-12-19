import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Mail, Check } from 'lucide-react';
import axios from '../api';

const field = 'mt-1 block w-full rounded-lg border border-gray-300 px-3 py-3 focus:ring-2 focus:ring-emerald-500 focus:border-transparent';
const action = 'block text-center w-full py-3 px-4 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white font-semibold';
const secondary = 'font-medium text-emerald-700 hover:underline disabled:opacity-60 disabled:no-underline';

export default function ForgotPassword() {
  const { state } = useLocation();
  const [email, setEmail] = useState(state?.email || '');
  const [step, setStep] = useState('email');
  const [code, setCode] = useState('');
  const [seconds, setSeconds] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!seconds) return;
    const timer = setTimeout(() => setSeconds(seconds - 1), 1000);
    return () => clearTimeout(timer);
  }, [seconds]);

  async function sendCode(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      await axios.post('/api/auth/forgot-password', { email: email.trim() });
      setCode('');
      setSeconds(60);
      setStep('verify');
    } catch (err) {
      setError(err.response?.data?.message || 'Unable to request a code. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  async function resetPassword(event) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const password = fields.get('password');
    if (password !== fields.get('confirmPassword')) {
      setError('Passwords do not match.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await axios.post('/api/auth/reset-password', { email, code, password });
      setCode('');
      setStep('done');
      setSeconds(0);
      localStorage.setItem('auth-change', String(Date.now()));
    } catch (err) {
      setError(err.response?.data?.message || 'Unable to reset your password. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-emerald-50 to-teal-50 flex items-center justify-center py-12 px-4">
      <main className="max-w-md w-full bg-white rounded-2xl shadow-xl p-6 sm:p-8">
        <div className="w-14 h-14 bg-emerald-500 rounded-full flex items-center justify-center mx-auto mb-4 text-white">
          {step === 'done' ? <Check size={28} /> : <Mail size={28} />}
        </div>
        <h1 className="text-center text-3xl font-bold text-gray-900">
          {step === 'done' ? 'Password updated' : step === 'verify' ? 'Check your email' : 'Reset your password'}
        </h1>
        {step === 'done' ? (
          <div className="text-center" role="status">
            <p className="mt-3 mb-6 text-gray-600">
              You’re signed out on all devices. Sign in with your new password.
            </p>
            <a href="/login" className={action}>Sign in</a>
          </div>
        ) : (
          <>
            {step === 'email' ? (
              <p className="text-center text-gray-600 mt-2 mb-6">
                Enter your account email to receive a six-digit code.
              </p>
            ) : (
              <div className="text-center text-gray-600 mt-2 mb-6" role="status">
                <p>If an account exists for <strong className="break-all">{email}</strong>, check your inbox and spam folder. The code expires in 10 minutes.</p>
                <button type="button" className={secondary + ' mt-2 text-sm'} disabled={busy}
                  onClick={() => { setStep('email'); setCode(''); setSeconds(0); setError(''); }}>
                  Use a different email
                </button>
              </div>
            )}
            <form key={step} onSubmit={step === 'email' ? sendCode : resetPassword} className="space-y-4 text-sm font-medium text-gray-700">
              {step === 'email' ? (
                <label className="block">Email address
                  <input type="email" name="email" required autoComplete="username" maxLength={254}
                    value={email} disabled={busy} onChange={event => setEmail(event.target.value)} className={field} />
                </label>
              ) : (
                <>
                  <input type="hidden" autoComplete="username" name="email" value={email} />
                  <label className="block">Email code (OTP)
                    <input name="code" type="text" required autoComplete="one-time-code" inputMode="numeric"
                      pattern="[0-9]{6}" placeholder="6 digits" maxLength={6} value={code}
                      onChange={event => setCode(event.target.value.replace(/[^0-9]/g, ''))}
                      className={field + ' text-center text-lg tracking-widest'} />
                  </label>
                  <label className="block">New password
                    <input name="password" type="password" required autoComplete="new-password"
                      minLength={15} placeholder="At least 15 characters" className={field} />
                  </label>
                  <label className="block">Confirm new password
                    <input name="confirmPassword" type="password" required autoComplete="new-password"
                      minLength={15} className={field} />
                  </label>
                </>
              )}
              {error && <p role="alert" className="text-red-700">{error}</p>}
              <button type="submit" className={action} disabled={busy}>
                {busy ? 'Please wait…' : step === 'email' ? 'Send code' : 'Reset password'}
              </button>
              {step === 'verify' && (
                <button type="button" disabled={busy || seconds > 0} onClick={sendCode} className={secondary + ' w-full'}>
                  {seconds ? `Resend code in ${seconds}s` : 'Resend code'}
                </button>
              )}
            </form>
            <Link to="/login" className="mt-6 block text-center font-medium text-emerald-700 hover:underline">
              Back to sign in
            </Link>
          </>
        )}
      </main>
    </div>
  );
}
