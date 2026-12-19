import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Fingerprint, Check } from 'lucide-react';
import { browserSupportsWebAuthn, startAuthentication } from '@simplewebauthn/browser';
import axios from '../api';
import { MIN_PASSWORD_LENGTH, passwordError, passwordHint } from '../../../shared/password.js';

const field = 'mt-1 block w-full rounded-lg border border-gray-300 px-3 py-3 focus:ring-2 focus:ring-emerald-500 focus:border-transparent';
const action = 'block text-center w-full py-3 px-4 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white font-semibold';

export default function ForgotPassword() {
  const [account, setAccount] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);
  const supported = window.isSecureContext && browserSupportsWebAuthn();

  async function verify() {
    setError('');
    setBusy(true);
    try {
      const { data: optionsJSON } = await axios.post('/api/auth/passkey/recover/options', {});
      const credential = await startAuthentication({ optionsJSON });
      const { data } = await axios.post('/api/auth/passkey/recover', { credential, challenge: optionsJSON.challenge });
      setAccount(data.email);
    } catch (err) {
      setError(err.response?.data?.message || 'Could not verify a passkey. Choose the passkey you saved for this site and try again.');
    } finally {
      setBusy(false);
    }
  }

  async function reset(event) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const password = fields.get('password');
    const message = passwordError(password);
    if (message) {
      setError(message);
      return;
    }
    if (password !== fields.get('confirmPassword')) {
      setError('Passwords do not match.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await axios.post('/api/auth/reset-password', { password, account });
      setDone(true);
      localStorage.setItem('auth-change', String(Date.now()));
    } catch (err) {
      if (err.response?.data?.code === 'PASSKEY_REQUIRED') setAccount('');
      setError(err.response?.data?.message || 'Unable to reset your password. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-emerald-50 to-teal-50 flex items-center justify-center py-12 px-4">
      <main className="max-w-md w-full bg-white rounded-2xl shadow-xl p-6 sm:p-8">
        <div className="w-14 h-14 bg-emerald-500 rounded-full flex items-center justify-center mx-auto mb-4 text-white">
          {done ? <Check size={28} /> : <Fingerprint size={30} />}
        </div>
        <h1 className="text-center text-3xl font-bold text-gray-900">
          {done ? 'Password updated' : 'Reset your password'}
        </h1>
        {done ? (
          <div className="text-center" role="status">
            <p className="mt-3 mb-6 text-gray-600">You’re signed out on all devices. Sign in with your new password.</p>
            <a href="/login" className={action}>Sign in</a>
          </div>
        ) : (
          <div className="mt-4 space-y-5 text-gray-600">
            {!account ? (
              <>
                <p className="text-center">Use the recovery passkey you set up on your dashboard. Your device will ask you to verify it’s you.</p>
                {supported ? (
                  <button type="button" onClick={verify} className={action} disabled={busy}>
                    {busy ? 'Waiting for your device…' : 'Use a passkey'}
                  </button>
                ) : <p role="alert">Open this site over HTTPS or on localhost in a browser that supports passkeys.</p>}
                <details className="text-sm">
                  <summary className="cursor-pointer font-medium">Don’t have a passkey?</summary>
                  <p className="mt-2">Try another device or password manager where you saved it. If you never set one up, you’ll need your current password to sign in and enable Dashboard → Recovery passkey.</p>
                </details>
              </>
            ) : (
              <form onSubmit={reset} className="space-y-4 text-sm font-medium text-gray-700">
                <p className="text-center break-all">Passkey verified for <strong>{account}</strong>. Set a new password within five minutes.</p>
                <input type="hidden" name="email" autoComplete="username" value={account} />
                <label className="block">New password
                  <input name="password" type="password" required autoComplete="new-password"
                    minLength={MIN_PASSWORD_LENGTH} aria-describedby="password-hint" className={field} />
                </label>
                <p id="password-hint" className="font-normal text-gray-600">{passwordHint}</p>
                <label className="block">Confirm new password
                  <input name="confirmPassword" type="password" required autoComplete="new-password"
                    minLength={MIN_PASSWORD_LENGTH} className={field} />
                </label>
                <button type="submit" className={action} disabled={busy}>{busy ? 'Updating…' : 'Reset password'}</button>
              </form>
            )}
            {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
            <Link to="/login" className="block text-center font-medium text-emerald-700 hover:underline">Back to sign in</Link>
          </div>
        )}
      </main>
    </div>
  );
}
