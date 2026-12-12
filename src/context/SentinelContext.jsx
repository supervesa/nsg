import React, { createContext, useContext, useState, useEffect, useRef, useCallback } from 'react';
import { supabase } from '../config/supabaseClient';

const SentinelContext = createContext();
const ROLE_HIERARCHY = ['user', 'moderator', 'admin', 'superadmin'];

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export function SentinelProvider({ children }) {
  const [authUserId, setAuthUserId] = useState(undefined); // undefined = auth ei ole vielä vastannut
  const [userProfile, setUserProfile] = useState(null);
  const [systemModules, setSystemModules] = useState([]);
  const [isSentinelLoading, setIsSentinelLoading] = useState(true);
  const [sentinelError, setSentinelError] = useState(null);

  const [circleOptions, setCircleOptions] = useState([]);
  const [roleOptions, setRoleOptions] = useState([]);

  const lastUserIdRef = useRef(undefined);

  // 1. Kuunnellaan vain kirjautumistilan muutoksia synkronisesti (ei tietokantahakuja callbackin sisällä)
  useEffect(() => {
    const { data: authListener } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'PASSWORD_RECOVERY') {
        setIsSentinelLoading(false);
        return;
      }

      const nextUserId = session?.user?.id ?? null;

      if (!nextUserId) {
        lastUserIdRef.current = null;
        setAuthUserId(null);
        setUserProfile(null);
        setSentinelError(null);
        setIsSentinelLoading(false);
        return;
      }

      // Käynnistetään haku vain, kun käyttäjä oikeasti vaihtuu (ohittaa TOKEN_REFRESHED-välähdykset)
      if (nextUserId !== lastUserIdRef.current) {
        lastUserIdRef.current = nextUserId;
        setIsSentinelLoading(true);
        setSentinelError(null);
        setAuthUserId(nextUserId);
      }
    });

    return () => {
      authListener.subscription.unsubscribe();
    };
  }, []);

  const loadSentinelData = useCallback(async (userId, { isBackground = false, isCancelled = () => false } = {}) => {
    if (!isBackground) {
      setIsSentinelLoading(true);
    }
    setSentinelError(null);

    const maxAttempts = 3;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        const [profileRes, modulesRes, circlesRes, rolesRes] = await Promise.all([
          supabase.from('profiles').select('*').eq('id', userId).single(),
          supabase.from('system_modules').select('*').eq('is_active', true),
          supabase.from('security_circles').select('*').order('sort_order'),
          supabase.from('role_permissions').select('*')
        ]);

        if (isCancelled()) return;

        if (profileRes.error || !profileRes.data) {
          throw profileRes.error || new Error('Profiilia ei löytynyt');
        }

        setUserProfile(profileRes.data);
        setSystemModules(modulesRes.data || []);

        if (circlesRes.data) {
          setCircleOptions(circlesRes.data.map((c) => ({ value: c.value, label: c.label })));
        }
        if (rolesRes.data) {
          setRoleOptions(rolesRes.data.map((r) => ({ value: r.role, label: r.label || r.role })));
        }

        setIsSentinelLoading(false);
        return;
      } catch (error) {
        if (isCancelled()) return;

        if (attempt < maxAttempts) {
          await wait(400 * attempt);
        } else {
          console.error('Sentinel kohtasi virheen:', error);
          setSentinelError(error?.message || 'Profiilin lataus epäonnistui');
          setIsSentinelLoading(false);
        }
      }
    }
  }, []);

  // 2. Haetaan profiili ja järjestelmätiedot erillisessä efektissä heti kun authUserId on tiedossa
  useEffect(() => {
    if (authUserId === undefined) return;

    if (authUserId === null) {
      setUserProfile(null);
      setIsSentinelLoading(false);
      return;
    }

    let cancelled = false;
    loadSentinelData(authUserId, {
      isBackground: false,
      isCancelled: () => cancelled
    });

    return () => {
      cancelled = true;
    };
  }, [authUserId, loadSentinelData]);

  const refreshSentinel = useCallback(async () => {
    const targetId = authUserId || (await supabase.auth.getUser()).data?.user?.id;
    if (targetId) {
      await loadSentinelData(targetId, { isBackground: false });
    }
  }, [authUserId, loadSentinelData]);

  const hasModule = (moduleKey) => {
    const perms = typeof userProfile?.permissions === 'string'
      ? JSON.parse(userProfile.permissions || '{}')
      : (userProfile?.permissions || {});
    return perms?.[moduleKey] === true;
  };

  const hasRole = (requiredRole) => {
    if (!userProfile?.role) return false;
    if (userProfile.role === requiredRole) return true;

    const currentLevel = ROLE_HIERARCHY.indexOf(userProfile.role);
    const requiredLevel = ROLE_HIERARCHY.indexOf(requiredRole);
    if (currentLevel === -1 || requiredLevel === -1) return false;

    return currentLevel >= requiredLevel;
  };

  const value = {
    userProfile,
    profile: userProfile, // Yhteensopivuus Sidebarin ja muiden komponenttien kanssa
    systemModules,
    isSentinelLoading,
    sentinelError,
    hasModule,
    hasRole,
    refreshSentinel,
    circleOptions,
    roleOptions
  };

  return (
    <SentinelContext.Provider value={value}>
      {children}
    </SentinelContext.Provider>
  );
}

export const useSentinel = () => {
  return useContext(SentinelContext);
};