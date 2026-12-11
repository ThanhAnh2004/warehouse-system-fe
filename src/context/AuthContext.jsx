import React, { createContext, useState, useEffect } from 'react';
import apiClient from '../api/client';
import Cookies from 'js-cookie';

export const AuthContext = createContext();

export const isSystemAdminUser = (userData) => {
  if (!userData) return false;
  if (userData.isSystemAdmin) return true;
  const normalized = (userData.role || '').trim().toLowerCase();
  return normalized === 'admin' || normalized === 'quản trị viên';
};

export const getLandingPath = (userData) => {
  if (!userData) return '/login';
  if (isSystemAdminUser(userData)) return '/';
  const perms = Array.isArray(userData.permissions) ? userData.permissions : [];
  const hasAny = (keys) => keys.some((k) => perms.includes(k));

  if (hasAny(['dashboard:read'])) return '/';
  if (hasAny(['stock:read', 'products:read'])) return '/inventory';
  if (hasAny(['orders:read'])) return '/orders';
  if (hasAny(['procurement:read'])) return '/procurement';
  if (hasAny(['locations:read', 'locations:allocate'])) return '/warehouse-map';
  if (hasAny(['transactions:read'])) return '/transactions';
  if (hasAny(['adjustments:read'])) return '/adjustments';
  if (hasAny(['locations:read'])) return '/locations';
  if (hasAny(['reports:read'])) return '/reports';
  if (hasAny(['alerts:read'])) return '/alerts';
  if (hasAny(['users:read'])) return '/users';
  if (hasAny(['roles:read', 'roles:manage'])) return '/role-management';
  if (hasAny(['system:read'])) return '/system-health';
  return '/profile';
};

const decodeJwtPayload = (token) => {
  const base64Url = token.split('.')[1] || '';
  const base64 = base64Url.replace(/-/g, '+').replace(/_/g, '/');
  const padded = base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), '=');
  const binary = atob(padded);
  const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
  return JSON.parse(new TextDecoder('utf-8').decode(bytes));
};

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  const performLoginState = (token, refreshToken) => {
    // Decode UTF-8 JWT payload safely so Vietnamese roles/names never mojibake
    const payload = decodeJwtPayload(token);
    const userData = { 
      email: payload.email, 
      id: payload.sub, 
      role: payload.role, 
      isSystemAdmin: Boolean(payload.isSystemAdmin),
      permissions: payload.permissions || [],
      fullname: payload.fullname 
    };
    
    localStorage.setItem('token', token);
    localStorage.setItem('user', JSON.stringify(userData));
    if (refreshToken) {
      Cookies.set('refreshToken', refreshToken, { expires: 30 }); // expires in 30 days
    }
    setUser(userData);

    if (payload.sub) {
      apiClient.get(`/users/${payload.sub}`)
        .then(res => {
          if (res.data) {
            const updated = {
              ...userData,
              avatarUrl: res.data.avatarUrl || userData.avatarUrl,
              fullname: res.data.fullname || userData.fullname,
              role: res.data.role || userData.role,
              isSystemAdmin: res.data.isSystemAdmin !== undefined ? Boolean(res.data.isSystemAdmin) : userData.isSystemAdmin,
              permissions: res.data.permissions || userData.permissions || [],
            };
            localStorage.setItem('user', JSON.stringify(updated));
            setUser(updated);
          }
        })
        .catch(() => {});
    }

    return userData;
  };

  const refreshAuthToken = async (refreshToken) => {
    try {
      const response = await apiClient.post('/auth/refresh', { refreshToken });
      if (response.data.success && response.data.token) {
        performLoginState(response.data.token, response.data.refreshToken);
        return true;
      }
    } catch (e) {
      console.error("Failed to refresh token", e);
    }
    return false;
  };

  useEffect(() => {
    const initializeAuth = async () => {
      const token = localStorage.getItem('token');
      const storedUser = localStorage.getItem('user');
      const refreshToken = Cookies.get('refreshToken');

      // Attempt to load from localStorage first
      if (token && storedUser && storedUser !== "undefined") {
        try {
          const parsedUser = JSON.parse(storedUser);
          setUser(parsedUser);

          // Fetch latest user profile to sync avatarUrl, fullname & permissions from backend
          if (parsedUser.id) {
            apiClient.get(`/users/${parsedUser.id}`)
              .then(res => {
                if (res.data) {
                  const updated = {
                    ...parsedUser,
                    fullname: res.data.fullname || parsedUser.fullname,
                    avatarUrl: res.data.avatarUrl || parsedUser.avatarUrl,
                    role: res.data.role || parsedUser.role,
                    isSystemAdmin: res.data.isSystemAdmin !== undefined ? Boolean(res.data.isSystemAdmin) : parsedUser.isSystemAdmin,
                    permissions: res.data.permissions || parsedUser.permissions || [],
                  };
                  localStorage.setItem('user', JSON.stringify(updated));
                  setUser(updated);
                }
              })
              .catch(() => {});
          }
        } catch (e) {
          console.error("Failed to parse stored user", e);
          localStorage.removeItem('user');
          localStorage.removeItem('token');
        }
      } else if (refreshToken) {
        // If no token but we have a refresh token, try to refresh
        await refreshAuthToken(refreshToken);
      }
      setLoading(false);
    };

    initializeAuth();

    const handleUnauthorized = async () => {
      const refreshToken = Cookies.get('refreshToken');
      if (refreshToken) {
        // Try refreshing if access token expires
        const refreshed = await refreshAuthToken(refreshToken);
        if (refreshed) {
          // Note: The failed request would need to be retried here ideally,
          // but for simplicity, we just refresh state so the user can click again.
          return;
        }
      }
      // If no refresh token or refresh failed, log out entirely
      logout();
    };

    window.addEventListener('auth:unauthorized', handleUnauthorized);
    return () => window.removeEventListener('auth:unauthorized', handleUnauthorized);
  }, []);

  const login = async (email, password) => {
    const response = await apiClient.post('/auth/login', { email, password });
    if (!response.data.success || !response.data.token) {
       throw new Error(response.data.message || 'Login failed');
    }
    
    return performLoginState(response.data.token, response.data.refreshToken);
  };

  const logout = async () => {
    const refreshToken = Cookies.get('refreshToken');
    const userStored = localStorage.getItem('user');
    
    // Attempt backend logout if possible
    if (userStored || refreshToken) {
       let userId;
       try { userId = JSON.parse(userStored)?.id; } catch(e){}
       
       try {
         await apiClient.post('/auth/logout', { userId, refreshToken });
       } catch (e) {
         console.error("Backend logout failed", e);
       }
    }

    localStorage.removeItem('token');
    localStorage.removeItem('user');
    Cookies.remove('refreshToken');
    setUser(null);
  };

  const updateUser = (newUserData) => {
    const storedUser = localStorage.getItem('user');
    if (storedUser) {
      const updated = { ...JSON.parse(storedUser), ...newUserData };
      localStorage.setItem('user', JSON.stringify(updated));
      setUser(updated);
    }
  };

  const isSystemAdmin = isSystemAdminUser(user);

  const hasPermission = (permKey) => {
    if (!user) return false;
    if (isSystemAdmin) return true;
    if (!permKey) return true;
    const perms = user.permissions || [];
    return perms.includes(permKey);
  };

  const hasAnyPermission = (permKeys = []) => {
    if (!user) return false;
    if (isSystemAdmin) return true;
    if (!permKeys || permKeys.length === 0) return true;
    const perms = user.permissions || [];
    return permKeys.some((k) => perms.includes(k));
  };

  return (
    <AuthContext.Provider value={{ user, isSystemAdmin, login, logout, loading, updateUser, hasPermission, hasAnyPermission }}>
      {!loading && children}
    </AuthContext.Provider>
  );
};

