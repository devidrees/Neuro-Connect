import { useState } from 'react';
import { KeyRound } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import axios from '../api';

export function RecoveryNotice() {
  const { recoveryCode, setRecoveryCode } = useAuth();
  const [visible, setVisible] = useState(false);
  const [copyStatus, setCopyStatus] = useState('');

  async function copy() {
    try {
      await navigator.clipboard.writeText(recoveryCode);
      setCopyStatus('Copied');
    } catch {
      setCopyStatus('Select the code to copy it manually.');
    }
  }

  return (
    <section aria-label="Password recovery" className="bg-emerald-50 border-b border-emerald-200">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-5">
        <h2 className="flex items-center gap-2 font-semibold text-emerald-950">
          <KeyRound size={18} /> Save your recovery code
        </h2>
        <p className="text-sm text-emerald-900 mt-1">
          You’ll need this single-use code if you forget your password. Save it in a password manager now. This notice closes after five minutes.
        </p>
        {visible ? (
          <div className="flex flex-wrap items-center gap-3 mt-3 text-sm">
            <code className="bg-white border rounded-lg p-2 break-all select-all" dir="ltr">{recoveryCode}</code>
            <button type="button" onClick={copy} className="font-semibold text-emerald-800 hover:underline">
              Copy code
            </button>
            <span role="status">{copyStatus}</span>
            <button type="button" onClick={() => setRecoveryCode(null)}
              className="rounded-lg bg-emerald-700 px-4 py-2 text-white font-medium">
              I’ve saved it
            </button>
          </div>
        ) : (
          <button type="button" className="mt-2 text-sm font-semibold text-emerald-800 hover:underline"
            onClick={() => setVisible(true)}>
            Show recovery code
          </button>
        )}
      </div>
    </section>
  );
}

export function ReplaceRecoveryCode() {
  const { recoveryCode, setRecoveryCode } = useAuth();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  if (recoveryCode) return null;

  async function generate(event) {
    event.preventDefault();
    const form = event.currentTarget;
    setBusy(true);
    setError('');
    try {
      const { data } = await axios.post('/api/auth/recovery-code', {
        password: form.elements.currentPassword.value,
      });
      form.reset();
      form.closest('details').open = false;
      setRecoveryCode(data.recoveryCode);
      window.scrollTo(0, 0);
    } catch (err) {
      setError(err.response?.data?.message || 'Unable to replace the code. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <details className="bg-white rounded-xl shadow-md mb-8 p-5">
      <summary className="cursor-pointer font-semibold text-gray-900">Password recovery</summary>
      <p className="text-sm text-gray-600 mt-2">
        Lost your recovery code? Confirm your current password to create a new one. Your previous code will stop working.
      </p>
      <form onSubmit={generate} className="mt-4">
        <label htmlFor="currentPassword" className="text-sm font-medium text-gray-700">Current password</label>
        <div className="flex flex-wrap gap-3 mt-1">
          <input id="currentPassword" name="currentPassword" type="password" autoComplete="current-password"
            required className="w-full sm:max-w-xs rounded-lg border border-gray-300 px-3 py-2" />
          <button type="submit" disabled={busy}
            className="bg-emerald-700 text-white rounded-lg px-4 py-2 disabled:opacity-60">
            {busy ? 'Generating…' : 'Generate new code'}
          </button>
        </div>
        {error && <p className="text-sm text-red-700 mt-2" role="alert">{error}</p>}
      </form>
    </details>
  );
}
