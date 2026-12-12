import React from 'react';
import { Navigate } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth';
import { useSentinel } from '../../context/SentinelContext';

const ProtectedRoute = ({ children, requiredRoles = null, requiredPermission = null }) => {
  const { user, loading: authLoading } = useAuth();
  const {
    userProfile,
    isSentinelLoading,
    sentinelError,
    hasRole,
    hasModule,
    refreshSentinel
  } = useSentinel();

  if (authLoading || (user && isSentinelLoading)) {
    return (
      <div className="layout-center">
        <div className="text-technical">Tarkistetaan oikeuksia...</div>
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  if (sentinelError || !userProfile) {
    return (
      <div className="layout-center">
        <div className="ui-panel p-8" style={{ textAlign: 'center', maxWidth: '400px' }}>
          <div className="text-error">Käyttäjäprofiilin lataus epäonnistui.</div>
          <button type="button" className="btn-secondary" onClick={refreshSentinel}>
            Yritä uudelleen
          </button>
        </div>
      </div>
    );
  }

  // Jos reitille on annettu rooli- tai moduulivaatimus, riittää että jompikumpi täyttyy
  if (requiredRoles || requiredPermission) {
    const roleAllowed = requiredRoles ? requiredRoles.some((role) => hasRole(role)) : false;
    const permAllowed = requiredPermission
      ? hasRole('superadmin') || hasModule(requiredPermission)
      : false;

    if (!roleAllowed && !permAllowed) {
      return (
        <div className="layout-center">
          <div className="ui-panel p-8" style={{ textAlign: 'center', maxWidth: '400px' }}>
            <div className="text-error" style={{ marginBottom: 0 }}>
              Sinulla ei ole käyttöoikeutta tähän näkymään.
            </div>
          </div>
        </div>
      );
    }
  }

  return children;
};

export default ProtectedRoute;