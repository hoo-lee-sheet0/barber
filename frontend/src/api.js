export const API_URL = window.location.origin;
export const ADMIN_API_KEY = import.meta.env.VITE_API_KEY || '';

export const fetchWithAuth = async (url, options = {}) => {
  const token = localStorage.getItem('whatabotz_token');
  
  const headers = {
    'Content-Type': 'application/json',
    ...options.headers,
  };

  // Se houver um token JWT, usamos ele (Prioridade para o Dashboard)
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  } else {
    // Caso contrário, tentamos usar a API Key injetada no build (Fallback)
    const apiKey = import.meta.env.VITE_API_KEY || '';
    if (apiKey) {
      headers['x-api-key'] = apiKey;
    }
  }

  const response = await fetch(url, { ...options, headers });
  
  if (response.status === 401 || response.status === 403) {
    // Se o token expirou ou é inválido, limpamos e redirecionamos para login
    if (token && !url.includes('/api/auth/login')) {
      localStorage.removeItem('whatabotz_token');
      localStorage.removeItem('whatabotz_user');
      window.location.href = '/login';
    }
  }

  return response;
};

// Helpers de Autenticação
export const login = async (loginIdentifier, password) => {
  const response = await fetch(`${API_URL}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ login: loginIdentifier, password }),
  });

  if (response.ok) {
    const data = await response.json();
    localStorage.setItem('whatabotz_token', data.token);
    localStorage.setItem('whatabotz_user', JSON.stringify(data.user));
    return data;
  } else {
    const error = await response.json();
    throw new Error(error.error || 'Falha no login');
  }
};

export const logout = () => {
  localStorage.removeItem('whatabotz_token');
  localStorage.removeItem('whatabotz_user');
  window.location.href = '/login';
};

export const getCurrentUser = () => {
  const user = localStorage.getItem('whatabotz_user');
  return user ? JSON.parse(user) : null;
};
