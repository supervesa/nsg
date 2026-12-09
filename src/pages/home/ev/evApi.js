const BASE_URL = 'https://nsg.asuscomm.com/python/api';

export function getEvApiKey() {
  return import.meta.env?.VITE_PYTHON_API_KEY || process.env?.REACT_APP_PYTHON_API_KEY || '';
}

async function apiRequest(path, { method = 'GET', body = null, signal = null } = {}) {
  const apiKey = getEvApiKey();
  if (!apiKey) {
    throw new Error('API-avain puuttuu (.env)!');
  }

  const headers = { 'X-API-Key': apiKey };
  if (body !== null) {
    headers['Content-Type'] = 'application/json';
  }

  const response = await fetch(`${BASE_URL}${path}`, {
    method,
    headers,
    body: body !== null ? JSON.stringify(body) : undefined,
    signal
  });

  const data = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(data?.detail || `HTTP Error: ${response.status}`);
  }
  return data;
}

export const evApi = {
  fetchCarBattery: () => apiRequest('/car-battery'),
  fetchEvStats: () => apiRequest('/ev-stats'),
  optimizeCharging: (payload, signal) =>
    apiRequest('/optimize-charging', { method: 'POST', body: payload, signal }),
  applyChargingSchedule: (payload) =>
    apiRequest('/apply-charging-schedule', { method: 'POST', body: payload }),
  toggleSolarSwitch: (isActive) =>
    apiRequest('/solar-panels-switch', { method: 'POST', body: { is_active: isActive } }),
  fetchTripPlan: ({ days = 5, lookaheadDays = 14, soc = null } = {}) => {
    const params = new URLSearchParams({
      days: String(days),
      lookahead_days: String(lookaheadDays)
    });
    if (soc !== null && soc !== undefined) params.set('soc', String(soc));
    return apiRequest(`/trip-plan?${params.toString()}`);
  },
  saveRoute: (payload) =>
    apiRequest('/ev-routes', { method: 'POST', body: payload }),
  lookupRoute: (payload) =>
    apiRequest('/ev-routes/lookup', { method: 'POST', body: payload })
};