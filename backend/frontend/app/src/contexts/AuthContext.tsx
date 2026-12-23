import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import axios from 'axios';
import { toast } from '@/components/ui/sonner';
import { forgetPushOnSignOut, relinkPush } from '@/lib/push';

// API base URL - use relative path for production, fallback to localhost for dev
const API_URL = '/api';

// Create axios instance
const api = axios.create({
  baseURL: API_URL,
  headers: {
    'Content-Type': 'application/json',
  },
});

// Types
export interface User {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  name?: string;
  avatar?: string;
  coverImage?: string;
  role: 'client' | 'creator' | 'admin';
  isEmailVerified: boolean;
  isOnboarded?: boolean;
  isVerified?: boolean;
  verificationSubscription?: {
    active: boolean;
    subscribedAt?: string;
    expiresAt?: string;
    lastRenewalAt?: string;
    autoRenew?: boolean;
    plan?: string;
  };
  location?: {
    localArea?: string;
    state?: string;
    country?: string;
  };
  category?: string | string[];
  bio?: string;
  skills?: string[];
  phoneNumber?: string;
  rating?: number;
  reviewCount?: number;
  portfolio?: PortfolioItem[];
  services?: Service[];
  createdAt: string;
  privacy?: {
    publicProfile: boolean;
    showActivity: boolean;
    allowMessages: boolean;
  };
}

export interface PortfolioItem {
  _id?: string;
  title: string;
  image: string;
  description: string;
  createdAt?: string;
}

export interface Service {
  _id: string;
  title: string;
  description: string;
  images: string[];
  directLink?: string;
  createdAt: string;
}

interface AuthState {
  user: User | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  token: string | null;
}

export interface GoogleAuthPayload {
  credential?: string;
  code?: string;
  redirectUri?: string;
  role?: 'client' | 'creator';
  category?: string;
}

export interface OnboardingData {
  role: 'client' | 'creator';
  category?: string | string[];
  location?: {
    localArea?: string;
    state?: string;
    country?: string;
    countryCode?: string;
  };
  bio?: string;
  phoneNumber?: string;
  firstName?: string;
  lastName?: string;
}

interface AuthContextType extends AuthState {
  login: (email: string, password: string, rememberMe?: boolean) => Promise<void>;
  loginWithGoogle: (data: GoogleAuthPayload) => Promise<User>;
  completeOnboarding: (data: OnboardingData) => Promise<User>;
  register: (userData: RegisterData) => Promise<void>;
  logout: () => void;
  verifyEmail: (code: string, email?: string) => Promise<void>;
  resendVerification: (email?: string) => Promise<void>;
  forgotPassword: (email: string) => Promise<void>;
  verifyResetCode: (email: string, code: string) => Promise<string>;
  resetPassword: (token: string, newPassword: string) => Promise<void>;
  updateProfile: (data: Partial<User>) => Promise<void>;
  refreshToken: () => Promise<void>;
  updateUser: (user: User) => void;
}

interface RegisterData {
  firstName: string;
  lastName: string;
  email: string;
  password: string;
  gender: 'male' | 'female' | 'other';
  avatar?: string;
  coverImage?: string;
  role: 'client' | 'creator';
  location: {
    localArea: string;
    state: string;
    country: string;
  };
  category?: string;
}

// Create context
const AuthContext = createContext<AuthContextType | undefined>(undefined);

// Auth Provider Component
export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<AuthState>({
    user: null,
    isAuthenticated: false,
    isLoading: true,
    token: null,
  });

  // Helper to normalize user onboarding status safely
  const normalizeUserOnboarding = (rawUser: any): User => {
    if (!rawUser) return rawUser;
    const isNewOAuthUser =
      rawUser.password === 'OAUTH_USER_NO_PASSWORD' &&
      rawUser.createdAt &&
      new Date(rawUser.createdAt) >= new Date('2026-10-23T15:00:00.000Z');

    const isEstablished =
      rawUser.isOnboarded === true ||
      (!isNewOAuthUser &&
        ((rawUser.role === 'creator' && (rawUser.bio || (rawUser.services && rawUser.services.length > 0) || (rawUser.category && rawUser.category.length > 0))) ||
        (rawUser.createdAt && new Date(rawUser.createdAt) < new Date('2026-10-23T15:00:00.000Z')) ||
        (rawUser.password && rawUser.password !== 'OAUTH_USER_NO_PASSWORD')));

    return {
      ...rawUser,
      isOnboarded: rawUser.isOnboarded === true ? true : (isEstablished ? true : false),
    };
  };

  // Initialize auth state from localStorage and sync profile in background
  useEffect(() => {
    const initAuth = async () => {
      const token = localStorage.getItem('token') || sessionStorage.getItem('token');
      const storedUser = localStorage.getItem('user') || sessionStorage.getItem('user');
      // Stay signed in after the app is closed: move any tab-only session into localStorage.
      if (token && storedUser && !localStorage.getItem('token')) {
        localStorage.setItem('token', token);
        localStorage.setItem('user', storedUser);
        sessionStorage.removeItem('token');
        sessionStorage.removeItem('user');
      }

      if (token && storedUser) {
        try {
          const parsedUser = normalizeUserOnboarding(JSON.parse(storedUser));
          api.defaults.headers.common['Authorization'] = `Bearer ${token}`;

          setState({
            user: parsedUser,
            isAuthenticated: true,
            isLoading: false,
            token,
          });

          // Background sync to fetch fresh user profile from backend
          api.get('/auth/me').then(response => {
            const freshUser = response.data?.data?.user || response.data?.data;
            if (freshUser) {
              const normalized = normalizeUserOnboarding(freshUser);
              const storage = localStorage.getItem('token') ? localStorage : sessionStorage;
              storage.setItem('user', JSON.stringify(normalized));
              setState(prev => ({
                ...prev,
                user: normalized,
                isAuthenticated: true,
              }));
            }
          }).catch(err => {
            // Keep cached session intact during network blips or server startup
            console.warn('[AuthContext] Background profile sync skipped:', err.message);
          });
        } catch {
          setState(prev => ({ ...prev, isLoading: false }));
        }
      } else {
        setState(prev => ({ ...prev, isLoading: false }));
      }
    };

    initAuth();
  }, []);

  // Axios interceptor for token refresh and error handling
  useEffect(() => {
    const interceptor = api.interceptors.response.use(
      (response) => {
        // The server renews the sign-in while it's used, so people stay signed in.
        const renewed = response.headers?.['x-auth-token'];
        if (typeof renewed === 'string' && renewed && localStorage.getItem('token')) {
          localStorage.setItem('token', renewed);
          api.defaults.headers.common['Authorization'] = `Bearer ${renewed}`;
        }
        return response;
      },
      async (error) => {
        const originalRequest = error.config;

        // Handle 401 errors
        if (error.response?.status === 401 && !originalRequest._retry) {
          originalRequest._retry = true;

          // Skip redirect for public auth routes (forgot-password, reset-password, etc.)
          const publicAuthEndpoints = ['/auth/forgot-password', '/auth/reset-password', '/auth/login', '/auth/register'];
          const isPublicAuthEndpoint = publicAuthEndpoints.some(endpoint => 
            originalRequest.url?.includes(endpoint)
          );

          if (!isPublicAuthEndpoint) {
            // Clear auth state on 401 (only for protected routes)
            logout();
            toast.error('Session expired. Sign in again');
            window.location.href = '/login';
          }
        }

        // Handle 502/503 errors (server down) - silently reject without logging
        if (error.response?.status === 502 || error.response?.status === 503) {
          return Promise.reject(error);
        }

        return Promise.reject(error);
      }
    );

    return () => {
      api.interceptors.response.eject(interceptor);
    };
  }, []);

  // Activity tracking - ping server every 5 minutes when user is active
  useEffect(() => {
    if (!state.isAuthenticated || !state.token) return;

    // Ping immediately on login
    api.post('/creators/ping').catch(() => {});

    // Set up interval to ping every 5 minutes
    const pingInterval = setInterval(() => {
      if (document.visibilityState === 'visible') {
        api.post('/creators/ping').catch(() => {});
      }
    }, 5 * 60 * 1000); // 5 minutes

    // Ping on user activity (throttled)
    let lastPing = Date.now();
    const pingOnActivity = () => {
      const now = Date.now();
      if (now - lastPing > 60000) { // Max once per minute
        lastPing = now;
        api.post('/creators/ping').catch(() => {});
      }
    };

    window.addEventListener('click', pingOnActivity);
    window.addEventListener('scroll', pingOnActivity);
    window.addEventListener('keypress', pingOnActivity);

    return () => {
      clearInterval(pingInterval);
      window.removeEventListener('click', pingOnActivity);
      window.removeEventListener('scroll', pingOnActivity);
      window.removeEventListener('keypress', pingOnActivity);
    };
  }, [state.isAuthenticated, state.token]);

  const login = useCallback(async (email: string, password: string, rememberMe = true) => {
    try {
      const response = await api.post('/auth/login', { email, password });
      const rawUser = response.data.data?.user || response.data?.user || response.data?.data;
      const { token } = response.data.data || response.data;
      const user = normalizeUserOnboarding(rawUser);

      const storage = rememberMe ? localStorage : sessionStorage;
      storage.setItem('token', token);
      storage.setItem('user', JSON.stringify(user));

      api.defaults.headers.common['Authorization'] = `Bearer ${token}`;

      setState({
        user,
        isAuthenticated: true,
        isLoading: false,
        token,
      });

      toast.success('Welcome back!');
    } catch (error: any) {
      const message = error.response?.data?.error || error.response?.data?.message || 'Login failed';
      toast.error(message);
      throw error;
    }
  }, []);

  const loginWithGoogle = useCallback(async (data: GoogleAuthPayload) => {
    try {
      const response = await api.post('/auth/google', data);
      const rawUser = response.data.data?.user || response.data?.user || response.data?.data;
      const { token } = response.data.data || response.data;
      const user = normalizeUserOnboarding(rawUser);

      localStorage.setItem('token', token);
      localStorage.setItem('user', JSON.stringify(user));

      api.defaults.headers.common['Authorization'] = `Bearer ${token}`;

      setState({
        user,
        isAuthenticated: true,
        isLoading: false,
        token,
      });

      toast.success(user.firstName ? `Welcome, ${user.firstName}!` : 'Authentication successful!');
      return user;
    } catch (error: any) {
      const message = error.response?.data?.error || error.response?.data?.message || 'Google authentication failed';
      toast.error(message);
      throw error;
    }
  }, []);

  // Errors are left to the onboarding page, which shows the reason under the form.
  const completeOnboarding = useCallback(async (data: OnboardingData) => {
    const response = await api.post('/auth/complete-onboarding', data);
    const updatedUser = response.data.data?.user || response.data.user;

    setState(prev => ({ ...prev, user: updatedUser }));

    const storage = localStorage.getItem('token') ? localStorage : sessionStorage;
    storage.setItem('user', JSON.stringify(updatedUser));

    toast.success('Welcome to MyArteLab');
    return updatedUser;
  }, []);

  const register = useCallback(async (userData: RegisterData) => {
    try {
      // Transform data to match backend expectations (flat structure)
      const { location, confirmPassword, agreeToTerms, gender, ...rest } = userData as any;
      
      // Auto-assign avatar based on gender (SWAPPED - avatar-1 is female, avatar-2 is male)
      const getAvatarUrl = (g: string) => {
        switch (g) {
          case 'male': return '/images/avatar-2.png';
          case 'female': return '/images/avatar-1.png';
          default: return '/images/avatar-3.png';
        }
      };
      
      // Auto-assign cover image (using hero-bg as default)
      const getCoverImageUrl = () => '/images/hero-bg.jpg';
      
      const transformedData = {
        ...rest,
        localArea: location?.localArea,
        state: location?.state,
        country: location?.country,
        avatar: getAvatarUrl(gender),
        coverImage: getCoverImageUrl(),
      };

      await api.post('/auth/register', transformedData);
      
      // DON'T auto-login - let user verify email first
      toast.success('Account created. Check your email for the code');
    } catch (error: any) {
      const message = error.response?.data?.error || error.response?.data?.message || 'Registration failed';
      
      // Provide helpful guidance for common errors
      if (message.toLowerCase().includes('already registered') || message.toLowerCase().includes('already in use')) {
        toast.error(
          <div className="space-y-2">
            <p className="font-medium">This email is already registered.</p>
            <p className="text-sm">Please <a href="/login" className="underline text-[#8A2BE2]">log in</a> instead, or use a different email.</p>
          </div>,
          { duration: 6000 }
        );
      } else {
        toast.error(message);
      }
      throw error;
    }
  }, []);

  // Signed in (or switched account): link this browser's push to the account, if push is on here.
  const userId = (state.user as { _id?: string; id?: string } | null)?._id || (state.user as { id?: string } | null)?.id;
  useEffect(() => {
    if (state.isAuthenticated && state.token && userId) relinkPush(api);
  }, [state.isAuthenticated, state.token, userId]);

  const logout = useCallback(() => {
    forgetPushOnSignOut(api, api.defaults.headers.common['Authorization']);
    localStorage.removeItem('token');
    localStorage.removeItem('user');
    sessionStorage.removeItem('token');
    sessionStorage.removeItem('user');
    delete api.defaults.headers.common['Authorization'];

    setState({
      user: null,
      isAuthenticated: false,
      isLoading: false,
      token: null,
    });

    toast.info('Logged out successfully');
  }, []);

  const verifyEmail = useCallback(async (code: string, email?: string) => {
    try {
      const response = await api.post('/auth/verify-email', { code, email });
      const data = response.data.data || response.data;
      const { token, user } = data;

      if (token && user) {
        const storage = localStorage;
        storage.setItem('token', token);
        storage.setItem('user', JSON.stringify(user));
        api.defaults.headers.common['Authorization'] = `Bearer ${token}`;
        setState({
          user,
          isAuthenticated: true,
          isLoading: false,
          token,
        });
      } else if (state.user) {
        const updatedUser = { ...state.user, isEmailVerified: true };
        setState(prev => ({ ...prev, user: updatedUser }));
        const storage = localStorage.getItem('token') ? localStorage : sessionStorage;
        storage.setItem('user', JSON.stringify(updatedUser));
      }

      toast.success('Email verified successfully!');
    } catch (error: any) {
      const message = error.response?.data?.error || error.response?.data?.message || 'Verification failed';
      toast.error(message);
      throw error;
    }
  }, [state.user]);

  const resendVerification = useCallback(async (email?: string) => {
    try {
      await api.post('/auth/resend-verification', email ? { email } : undefined);
      toast.success('Code sent!');
    } catch (error: any) {
      const message = error.response?.data?.error || error.response?.data?.message || 'Failed to resend code';
      toast.error(message);
      throw error;
    }
  }, []);

  const forgotPassword = useCallback(async (email: string) => {
    try {
      await api.post('/auth/forgot-password', { email });
      toast.success('Code sent. Check your email');
    } catch (error: any) {
      const message = error.response?.data?.error || error.response?.data?.message || 'Failed to send reset code';
      toast.error(message);
      throw error;
    }
  }, []);

  const verifyResetCode = useCallback(async (email: string, code: string) => {
    try {
      const response = await api.post('/auth/verify-reset-code', { email, code });
      const resetToken = response.data.data?.resetToken || response.data.resetToken;
      toast.success('Code verified successfully');
      return resetToken;
    } catch (error: any) {
      const message = error.response?.data?.error || error.response?.data?.message || 'Verification failed';
      toast.error(message);
      throw error;
    }
  }, []);

  const resetPassword = useCallback(async (token: string, newPassword: string) => {
    try {
      await api.post('/auth/reset-password', { token, newPassword });
      toast.success('Password reset! Please log in.');
    } catch (error: any) {
      const message = error.response?.data?.error || error.response?.data?.message || 'Password reset failed';
      toast.error(message);
      throw error;
    }
  }, []);

  const updateProfile = useCallback(async (data: Partial<User>) => {
    try {
      const response = await api.put('/auth/profile', data);
      const updatedUser = response.data.data?.user || response.data.user;

      setState(prev => ({ ...prev, user: updatedUser }));

      const storage = localStorage.getItem('token') ? localStorage : sessionStorage;
      storage.setItem('user', JSON.stringify(updatedUser));

      toast.success('Profile updated');
    } catch (error: any) {
      const message = error.response?.data?.error || error.response?.data?.message || 'Update failed';
      toast.error(message);
      throw error;
    }
  }, []);

  const refreshToken = useCallback(async () => {
    try {
      const response = await api.post('/auth/refresh-token');
      const { token } = response.data;

      const storage = localStorage.getItem('token') ? localStorage : sessionStorage;
      storage.setItem('token', token);

      api.defaults.headers.common['Authorization'] = `Bearer ${token}`;

      setState(prev => ({ ...prev, token }));
    } catch (error) {
      logout();
    }
  }, [logout]);

  // Direct user state update (for components that manage their own API calls)
  const updateUser = useCallback((user: User) => {
    setState(prev => ({ ...prev, user }));
    const storage = localStorage.getItem('token') ? localStorage : sessionStorage;
    storage.setItem('user', JSON.stringify(user));
  }, []);

  return (
    <AuthContext.Provider
      value={{
        ...state,
        login,
        loginWithGoogle,
        completeOnboarding,
        register,
        logout,
        verifyEmail,
        resendVerification,
        forgotPassword,
        verifyResetCode,
        resetPassword,
        updateProfile,
        refreshToken,
        updateUser,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

// Custom hook to use auth context
export function useAuth() {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}

// Export api instance for use in other services
export { api };
