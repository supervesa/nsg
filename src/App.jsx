import React, { useState } from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate } from 'react-router-dom';

// Tuodaan Sentinel!
import { SentinelProvider } from './context/SentinelContext';

import Login from './pages/Login';
import Dashboard from './pages/Dashboard';
import SetPassword from './pages/SetPassword';
import Media from './pages/media';
import ProtectedRoute from './components/layout/ProtectedRoute';
import AdminLayout from './components/layout/AdminLayout';
import Launchpad from './pages/server';
import AutomationsPage from './pages/AutomationsPage';
import Home from './pages/home';

// =========================================================
// VOITTAMATON SIEPPAUS (Global Photocopy)
// =========================================================
let globalIntent = '';
if (typeof window !== 'undefined') {
  const hashString = window.location.hash;
  if (hashString.includes('type=recovery') || hashString.includes('type=invite')) {
    globalIntent = 'set-password';
  }
}

function App() {
  const [initialDestination] = useState(globalIntent);

  return (
    <SentinelProvider>
      <Router>
        <Routes>
          <Route path="/login" element={<Login />} />
          <Route path="/set-password" element={<SetPassword />} />

          <Route element={<ProtectedRoute><AdminLayout /></ProtectedRoute>}>
            <Route
              path="/dashboard"
              element={
                <ProtectedRoute requiredRoles={['admin']}>
                  <Dashboard />
                </ProtectedRoute>
              }
            />
            <Route
              path="/home"
              element={
                <ProtectedRoute requiredPermission="home">
                  <Home />
                </ProtectedRoute>
              }
            />
            <Route
              path="/media"
              element={
                <ProtectedRoute requiredRoles={['admin']} requiredPermission="media">
                  <Media />
                </ProtectedRoute>
              }
            />
            <Route
              path="/jobs"
              element={
                <ProtectedRoute requiredPermission="jobs">
                  <div className="p-8">Työt-moduuli tulossa...</div>
                </ProtectedRoute>
              }
            />
            <Route
              path="/fitness"
              element={
                <ProtectedRoute requiredPermission="fitness">
                  <div className="p-8">Kuntoilu-moduuli tulossa...</div>
                </ProtectedRoute>
              }
            />
            <Route path="/settings" element={<div className="p-8">Asetukset tulossa...</div>} />
            <Route
              path="/server"
              element={
                <ProtectedRoute requiredPermission="terminal">
                  <Launchpad />
                </ProtectedRoute>
              }
            />
            <Route
              path="/automations"
              element={
                <ProtectedRoute requiredRoles={['superadmin', 'manager']}>
                  <AutomationsPage />
                </ProtectedRoute>
              }
            />
          </Route>

          <Route
            path="/"
            element={
              initialDestination === 'set-password'
                ? <Navigate to="/set-password" replace />
                : <Navigate to="/dashboard" replace />
            }
          />
        </Routes>
      </Router>
    </SentinelProvider>
  );
}

export default App;