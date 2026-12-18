import React, { createContext, useContext, useState, useEffect } from 'react';
import axios from '../api';

const AuthContext = createContext();

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [recoveryCode, setRecoveryCode] = useState(null);

  useEffect(() => {
    if (!recoveryCode) return;
    const timer = setTimeout(() => setRecoveryCode(null), 5 * 60 * 1000);
    return () => clearTimeout(timer);
  }, [recoveryCode]);

  useEffect(() => {
    // Discard any bearer token left by the previous client.
    localStorage.removeItem('token');
    const controller = new AbortController();
    const interceptor = axios.interceptors.response.use(undefined, (error) => {
      if (error.response?.status === 401) {
        setUser(null);
        setRecoveryCode(null);
      }
      return Promise.reject(error);
    });
    axios.get('/api/auth/me', { signal: controller.signal })
      .then(({ data }) => { if (!controller.signal.aborted) setUser(data); })
      .catch(() => { if (!controller.signal.aborted) setUser(null); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    const sync = (event) => {
      if (event.key === 'auth-change') window.location.reload();
    };
    window.addEventListener('storage', sync);
    return () => {
      controller.abort();
      axios.interceptors.response.eject(interceptor);
      window.removeEventListener('storage', sync);
    };
  }, []);

  const updateIdentity = (identity, code = null) => {
    setUser(identity);
    setRecoveryCode(code);
    localStorage.setItem('auth-change', String(Date.now()));
  };

  const login = async (email, password, code) => {
    try {
      const route = code ? '/api/auth/admin-setup' : '/api/auth/login';
      const { data } = await axios.post(route, { email, password, code });
      const { user } = data;
      updateIdentity(user, data.recoveryCode);
      
      return { success: true, user };
    } catch (error) {
      return { 
        success: false, 
        message: error.response?.data?.message || 'Login failed' 
      };
    }
  };

  const register = async (userData) => {
    try {
      const formData = new FormData();
      
      // Append regular fields
      Object.keys(userData).forEach(key => {
        if (key !== 'documents' && userData[key] !== undefined && userData[key] !== '') {
          formData.append(key, userData[key]);
        }
      });
      
      // Append documents
      if (userData.documents && userData.documents.length > 0) {
        userData.documents.forEach(file => {
          formData.append('documents', file);
        });
      }

      const response = await axios.post('/api/auth/register', formData, {
        headers: {
          'Content-Type': 'multipart/form-data',
        },
      });
      
      const { user } = response.data;
      updateIdentity(user, response.data.recoveryCode);
      
      return { success: true, user, message: response.data.message };
    } catch (error) {
      return { 
        success: false, 
        message: error.response?.data?.message || 'Registration failed' 
      };
    }
  };

  const logout = async () => {
    await axios.post('/api/auth/logout');
    updateIdentity(null);
  };

  const value = {
    user,
    loading,
    recoveryCode,
    setRecoveryCode,
    login,
    register,
    logout
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};
