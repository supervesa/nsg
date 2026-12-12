import React, { useState, useEffect } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import { Users, Settings, LogOut, Image, Terminal, Home, Activity } from 'lucide-react';
import { supabase, macbase } from '../../config/supabaseClient';
import { useSentinel } from '../../context/SentinelContext';
import IconMapper from '../common/IconMapper';

function Sidebar({ isOpen, onClose }) {
  const navigate = useNavigate();
  const { hasRole, hasModule, systemModules } = useSentinel();
  const [errorCount, setErrorCount] = useState(0);

  const handleLogout = async () => {
    await supabase.auth.signOut();
    navigate('/login');
  };

  const handleLinkClick = () => {
    if (onClose) onClose();
  };

  // Oikeustarkistukset
  const hasHomeAccess = hasRole('superadmin') || hasModule('home');
  const hasTerminalAccess = hasRole('superadmin') || hasModule('terminal');
  const hasAutomationAccess = hasRole('superadmin') || hasRole('manager');

  // Suodatetaan 'home' pois alaosan moduulilistasta, koska sillä on oma osio ylhäällä
  const regularModules = systemModules.filter((mod) => mod.key !== 'home');
  const hasAnyModules = regularModules.some((mod) => hasModule(mod.key));

  // Haetaan virhetilassa olevien ajojen määrä Macbasesta
  useEffect(() => {
    if (!hasAutomationAccess) return;

    const fetchErrorCount = async () => {
      const { count, error } = await macbase
        .schema('nsg-central')
        .from('ajo_ohjaus')
        .select('id', { count: 'exact', head: true })
        .eq('status', 'virhe');

      if (!error && count !== null) {
        setErrorCount(count);
      }
    };

    fetchErrorCount();
    const interval = setInterval(fetchErrorCount, 30000);
    return () => clearInterval(interval);
  }, [hasAutomationAccess]);

  return (
    <aside className={`sidebar ${isOpen ? 'mobile-open' : ''}`}>
      <div className="sidebar-header">
        <h1 className="text-title" style={{ fontSize: '1.25rem' }}>NSG Admin</h1>
      </div>

      <nav className="sidebar-nav">
        {/* KOTI-OSIO */}
        {hasHomeAccess && (
          <>
            <div className="text-label mb-2" style={{ paddingLeft: '12px' }}>Koti</div>
            <NavLink
              to="/home"
              className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`}
              onClick={handleLinkClick}
            >
              <Home className="nav-icon" size={20} /> Kodin Yhteenveto
            </NavLink>
            <div style={{ marginBottom: '16px' }}></div>
          </>
        )}

        {/* HALLINTA-OSIO */}
        {(hasRole('admin') || hasTerminalAccess || hasAutomationAccess) && (
          <>
            <div className="text-label mb-2" style={{ paddingLeft: '12px' }}>Hallinta</div>

            {hasRole('admin') && (
              <>
                <NavLink
                  to="/dashboard"
                  className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`}
                  onClick={handleLinkClick}
                >
                  <Users className="nav-icon" size={20} /> Käyttäjät
                </NavLink>

                <NavLink
                  to="/media"
                  className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`}
                  onClick={handleLinkClick}
                >
                  <Image className="nav-icon" size={20} /> Media-oikeudet
                </NavLink>
              </>
            )}

            {/* Automaattiset suoritukset */}
            {hasAutomationAccess && (
              <NavLink
                to="/automations"
                className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`}
                onClick={handleLinkClick}
                style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}
              >
                <span style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <Activity className="nav-icon" size={20} /> Automaatiot
                </span>
                {errorCount > 0 && (
                  <span
                    style={{
                      backgroundColor: 'var(--color-rosso)',
                      color: '#fff',
                      fontSize: '0.72rem',
                      fontWeight: 700,
                      padding: '2px 7px',
                      borderRadius: '999px',
                      lineHeight: 1.2
                    }}
                  >
                    {errorCount}
                  </span>
                )}
              </NavLink>
            )}

            {/* Terminaali-linkki */}
            {hasTerminalAccess && (
              <NavLink
                to="/server"
                className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`}
                onClick={handleLinkClick}
              >
                <Terminal className="nav-icon" size={20} /> Terminaali
              </NavLink>
            )}
          </>
        )}

        {/* MODUULIT-OSIO */}
        {hasAnyModules && (
          <div className="text-label mb-2" style={{ paddingLeft: '12px', marginTop: '16px' }}>Moduulit</div>
        )}

        {regularModules.map((mod) => {
          if (!hasModule(mod.key)) return null;

          return (
            <NavLink
              key={mod.key}
              to={`/${mod.key}`}
              className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`}
              onClick={handleLinkClick}
            >
              <IconMapper name={mod.icon_name} className="nav-icon" size={20} /> {mod.label}
            </NavLink>
          );
        })}

        <div style={{ flex: 1 }}></div>

        {/* ASETUKSET JA ULOSKIRJAUTUMINEN */}
        <NavLink
          to="/settings"
          className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`}
          onClick={handleLinkClick}
        >
          <Settings className="nav-icon" size={20} /> Asetukset
        </NavLink>

        <button
          onClick={handleLogout}
          className="nav-item smooth-transition w-full"
          style={{ background: 'transparent', border: 'none', cursor: 'pointer', textAlign: 'left', marginTop: '8px' }}
        >
          <LogOut className="nav-icon" size={20} /> Kirjaudu Ulos
        </button>
      </nav>
    </aside>
  );
}

export default Sidebar;