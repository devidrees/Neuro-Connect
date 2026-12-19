import { useEffect, useState } from 'react';
import { Fingerprint } from 'lucide-react';
import { browserSupportsWebAuthn, startRegistration } from '@simplewebauthn/browser';
import axios from '../api';

export default function RecoveryPasskey() {
  const [enrolled, setEnrolled] = useState(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const supported = window.isSecureContext && browserSupportsWebAuthn();

  useEffect(() => {
    axios.get('/api/auth/passkey').then(({ data }) => setEnrolled(Boolean(data.enrolledAt)))
      .catch(() => setError('Unable to load passkey settings. Refresh the page to try again.'));
  }, []);

  async function update(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const password = new FormData(form).get('password');
    const remove = event.nativeEvent.submitter?.value === 'remove';
    if (remove && !window.confirm('Remove password recovery for this account? You will need your password to set up another passkey.')) return;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      if (remove) {
        await axios.post('/api/auth/passkey/remove', { password });
        setEnrolled(false);
        setMessage('Passkey removed. You can delete the saved copy in your device settings.');
      } else {
        const { data: optionsJSON } = await axios.post('/api/auth/passkey/enroll/options', { password });
        const credential = await startRegistration({ optionsJSON });
        await axios.post('/api/auth/passkey/enroll', { challenge: optionsJSON.challenge, credential });
        setEnrolled(true);
        setMessage('Recovery passkey enabled. Use Forgot password? to reset your password.');
      }
    } catch (err) {
      setError(err.response?.data?.message || 'Passkey setup did not finish. Unlock your device and try again.');
    } finally {
      form.reset();
      setBusy(false);
    }
  }

  return (
    <details className="mb-8 rounded-xl bg-white p-5 shadow-md text-gray-700">
      <summary className="cursor-pointer font-semibold text-gray-900">
        <Fingerprint className="inline mx-2 text-emerald-600" size={22} />
        Recovery passkey
        {enrolled !== null && <span className="inline-block ml-3 text-sm font-medium text-emerald-700">{enrolled ? 'Enabled' : 'Set up'}</span>}
      </summary>
      <div className="mt-4 max-w-lg space-y-3 text-sm">
        <p>Use your device’s screen lock or a security key if you forget your password.
          {enrolled ? ' Replacing your passkey immediately disables the previous one.' : ' Set this up before you lose access. Use a device you control.'}</p>
        {!supported && <p>Open this site over HTTPS or on localhost in a browser that supports passkeys.</p>}
        {enrolled !== null && (supported || enrolled) && (
          <form onSubmit={update} className="space-y-3">
            <label className="block font-medium">Current password
              <input required type="password" name="password" autoComplete="current-password" disabled={busy}
                className="mt-1 block w-full rounded-lg border border-gray-300 p-3 focus:ring-2 focus:ring-emerald-500" />
            </label>
            <div className="flex gap-3 flex-wrap">
              {supported && <button type="submit" value="enroll" disabled={busy}
                className="rounded-lg bg-emerald-600 px-4 py-2 text-white font-semibold hover:bg-emerald-700 disabled:opacity-60">
                {enrolled ? 'Replace passkey' : 'Create passkey'}
              </button>}
              {enrolled && <button type="submit" value="remove" disabled={busy}
                className="rounded-lg px-4 py-2 text-red-700 hover:bg-red-50 disabled:opacity-60">Remove passkey</button>}
            </div>
          </form>
        )}
        {message && <p role="status" className="text-emerald-700">{message}</p>}
        {error && <p role="alert" className="text-red-700">{error}</p>}
      </div>
    </details>
  );
}
