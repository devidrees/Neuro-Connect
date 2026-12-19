import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Brain, Mail, Lock } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { MIN_PASSWORD_LENGTH, passwordError, passwordHint } from '../../../shared/password.js';

const Login = ({ setup = false }) => {
  const [code] = useState(() => setup ? window.location.hash.slice(1) : '');
  useEffect(() => {
    if (setup && window.location.hash) {
      window.history.replaceState(window.history.state, '', window.location.pathname);
    }
  }, [setup]);
  const [formData, setFormData] = useState({
    email: '',
    password: '',
    confirmPassword: ''
  });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  
  const { login, loading: checkingSession } = useAuth();
  const navigate = useNavigate();

  const handleChange = (e) => {
    setFormData({
      ...formData,
      [e.target.name]: e.target.value
    });
    setError('');
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    const message = setup && passwordError(formData.password);
    if (message) {
      setError(message);
      return;
    }
    if (setup && formData.password !== formData.confirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    setLoading(true);
    setError('');

    try {
      const result = await login(formData.email, formData.password, code);
      
      if (result.success) {
        navigate(result.user.role === 'admin' ? '/admin' : '/dashboard', { replace: true });
      } else {
        setError(result.message);
      }
    } catch (error) {
      setError('An unexpected error occurred');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-emerald-50 to-teal-50 flex items-center justify-center py-12 px-4 sm:px-6 lg:px-8">
      <div className="max-w-md w-full">
        <div className="bg-white rounded-2xl shadow-xl p-8">
          {/* Header */}
          <div className="text-center mb-8">
            <div className="w-16 h-16 bg-emerald-500 rounded-full flex items-center justify-center mx-auto mb-4">
              <Brain className="h-8 w-8 text-white" />
            </div>
            <h2 className="text-3xl font-bold text-gray-900">{setup ? 'Set up admin access' : 'Welcome Back'}</h2>
            <p className="text-gray-600 mt-2">
              {setup ? 'Use your invited email and create a new Neuro Connect password.' : 'Sign in to your Neuro Connect account'}
            </p>
          </div>

          {/* Error Message */}
          {error && (
            <div role="alert" className="bg-red-50 border border-red-200 text-red-600 px-4 py-3 rounded-lg mb-6">
              {error}
            </div>
          )}

          {/* Form */}
          {setup && !/^[a-f0-9]{64}$/.test(code) ? (
            <p className="text-center text-gray-700">Open your private setup link to continue.</p>
          ) : (
          <form onSubmit={handleSubmit} className="space-y-6">
            <div>
              <label htmlFor="email" className="block text-sm font-medium text-gray-700 mb-2">
                Email Address
              </label>
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                  <Mail className="h-5 w-5 text-gray-400" />
                </div>
                <input
                  id="email"
                  name="email"
                  type="email"
                  autoComplete="username"
                  required
                  className="w-full pl-10 pr-3 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-emerald-500 focus:border-transparent"
                  placeholder="Enter your email"
                  value={formData.email}
                  onChange={handleChange}
                />
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-2 text-sm font-medium">
                <label htmlFor="password" className="text-gray-700">
                  {setup ? 'New password' : 'Password'}
                </label>
                {!setup && (
                  <Link to="/forgot-password"
                    className="text-emerald-700 hover:underline">
                    Forgot password?
                  </Link>
                )}
              </div>
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                  <Lock className="h-5 w-5 text-gray-400" />
                </div>
                <input
                  id="password"
                  name="password"
                  type="password"
                  autoComplete={setup ? 'new-password' : 'current-password'}
                  minLength={setup ? MIN_PASSWORD_LENGTH : undefined}
                  aria-describedby={setup ? 'password-hint' : undefined}
                  required
                  className="w-full pl-10 pr-3 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-emerald-500 focus:border-transparent"
                  placeholder={setup ? 'Create a password' : 'Enter your password'}
                  value={formData.password}
                  onChange={handleChange}
                />
              </div>
              {setup && <p id="password-hint" className="mt-2 text-sm text-gray-600">{passwordHint}</p>}
            </div>

            {setup && (
              <div>
                <label htmlFor="confirmPassword" className="block text-sm font-medium text-gray-700 mb-2">
                  Confirm new password
                </label>
                <input id="confirmPassword" name="confirmPassword" type="password" required
                  autoComplete="new-password" value={formData.confirmPassword} onChange={handleChange}
                  className="w-full px-4 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-emerald-500 focus:border-transparent" />
              </div>
            )}
            <button
              type="submit"
              disabled={loading || checkingSession}
              className="w-full bg-emerald-500 hover:bg-emerald-600 disabled:bg-emerald-300 text-white font-semibold py-3 px-4 rounded-lg transition-colors"
            >
              {loading ? 'Signing In...' : setup ? 'Set password and sign in' : 'Sign In'}
            </button>
          </form>
          )}

          {/* Footer */}
          <div className="mt-6 text-center">
            {setup ? (
              <Link to="/login" className="text-emerald-600 hover:text-emerald-700 font-medium">
                Already set up? Sign in
              </Link>
            ) : <p className="text-gray-600">
              Don't have an account?{' '}
              <Link to="/register" className="text-emerald-600 hover:text-emerald-700 font-medium">
                Sign up here
              </Link>
            </p>}
          </div>
        </div>
      </div>
    </div>
  );
};

export default Login;
