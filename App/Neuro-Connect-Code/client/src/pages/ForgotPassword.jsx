import { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { KeyRound, Check } from 'lucide-react';
import axios from '../api';

const field = 'mt-1 block w-full rounded-lg border border-gray-300 px-3 py-3 focus:ring-2 focus:ring-emerald-500 focus:border-transparent';
const action = 'block text-center w-full py-3 px-4 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white font-semibold';

export default function ForgotPassword() {
  const { state } = useLocation();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);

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
      await axios.post('/api/auth/reset-password', {
        email: fields.get('email'),
        code: fields.get('code'),
        password,
      });
      setDone(true);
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
          {done ? <Check size={28} /> : <KeyRound size={28} />}
        </div>
        <h1 className="text-center text-3xl font-bold text-gray-900">
          {done ? 'Password updated' : 'Reset your password'}
        </h1>
        {done ? (
          <div className="text-center" role="status">
            <p className="mt-3 mb-6 text-gray-600">
              You’re signed out on all devices. Sign in with your new password to get a fresh recovery code.
            </p>
            <a href="/login" className={action}>Sign in</a>
          </div>
        ) : (
          <>
            <p className="text-center text-gray-600 mt-2 mb-6">
              Enter your email and the single-use recovery code you saved from Neuro Connect.
            </p>
            <form onSubmit={resetPassword} className="space-y-4 text-sm font-medium text-gray-700">
              <label className="block">Email address
                <input type="email" name="email" required autoComplete="username" defaultValue={state?.email || ''} className={field} />
              </label>
              <label className="block">Recovery code
                <input name="code" type="text" required autoComplete="one-time-code" spellCheck="false"
                  autoCapitalize="none" maxLength={80} className={field} />
              </label>
              <label className="block">New password
                <input name="password" type="password" required autoComplete="new-password"
                  minLength={15} placeholder="At least 15 characters" className={field} />
              </label>
              <label className="block">Confirm new password
                <input name="confirmPassword" type="password" required autoComplete="new-password"
                  minLength={15} className={field} />
              </label>
              {error && <p role="alert" className="text-red-700">{error}</p>}
              <button type="submit" className={action} disabled={busy}>
                {busy ? 'Updating…' : 'Reset password'}
              </button>
            </form>
            <details className="mt-5 text-sm text-gray-600">
              <summary className="cursor-pointer font-medium">Can’t find your code?</summary>
              <p className="mt-2">
                Check your password manager or saved notes. If you still know your password, sign in and open Dashboard → Password recovery to replace your code.
              </p>
            </details>
            <Link to="/login" className="mt-6 block text-center font-medium text-emerald-700 hover:underline">
              Back to sign in
            </Link>
          </>
        )}
      </main>
    </div>
  );
}
