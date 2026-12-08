import React, { useState, useMemo, useEffect, useCallback } from 'react';
import {
  Battery, Sun, Cloud, CloudSun, CloudRain, Zap, Clock, Car,
  CheckCircle2, AlertCircle, RefreshCw, Copy, Check, Code,
  Send, XCircle, MinusCircle, ChevronDown, ChevronUp, SlidersHorizontal,
  BarChart3, RotateCcw
} from 'lucide-react';

export const meta = {
  id: 'EvCharge',
  title: 'EvCharge',
  icon: 'Car',
  order: 6
};

const EV_POWER_KW = 11;
const AC_LIMIT_OPTIONS = [50, 60, 70, 80, 90, 100];
const FALLBACK_PRICES = [
  3.2, 2.5, 1.8, 1.5, 1.9, 3.5, 8.0, 12.5, 15.0, 10.5, 8.0, 5.0,
  4.5, 4.0, 3.8, 4.2, 8.5, 14.0, 18.5, 15.0, 10.0, 6.0, 4.5, 3.5
];

const formatHourToHaTime = (hour) => {
  const normalized = ((hour % 24) + 24) % 24;
  return `${String(normalized).padStart(2, '0')}:00:00`;
};

const formatSwitchBadge = (state) => {
  if (state === 'on') return { text: 'Päällä', color: '#10b981', bg: 'rgba(16, 185, 129, 0.12)' };
  if (state === 'off') return { text: 'Pois', color: 'var(--color-text-muted)', bg: 'rgba(148, 163, 184, 0.15)' };
  return { text: state || '—', color: '#f59e0b', bg: 'rgba(245, 158, 11, 0.12)' };
};

const getActionStatusMeta = (status) => {
  switch (status) {
    case 'applied':
      return { label: 'Päivitetty', color: '#10b981', bg: 'rgba(16, 185, 129, 0.12)', Icon: CheckCircle2 };
    case 'skipped_unchanged':
      return { label: 'Ohitettu', color: '#64748b', bg: 'rgba(100, 116, 139, 0.14)', Icon: MinusCircle };
    case 'aborted':
      return { label: 'Keskeytetty', color: '#f59e0b', bg: 'rgba(245, 158, 11, 0.14)', Icon: AlertCircle };
    default:
      return { label: 'Virhe', color: '#ef4444', bg: 'rgba(239, 68, 68, 0.12)', Icon: XCircle };
  }
};

const formatSessionStatus = (status) => {
  switch (status) {
    case 'completed': return { text: 'Kuitti valmis', color: '#10b981' };
    case 'scheduled': return { text: 'Ajastettu', color: '#3b82f6' };
    case 'skipped_no_charge': return { text: 'Ei latausta', color: '#64748b' };
    case 'superseded': return { text: 'Korvattu', color: '#94a3b8' };
    default: return { text: 'Virhe', color: '#ef4444' };
  }
};

export default function EvChargingSimulator({ data }) {
  const [soc, setSoc] = useState(50);
  const [weather, setWeather] = useState('cloudy');

  // Auton reaaliaikaiset tiedot HA:sta
  const [carRange, setCarRange] = useState(null);
  const [carHaData, setCarHaData] = useState(null);
  const [carError, setCarError] = useState(null);
  const [isFetchingCar, setIsFetchingCar] = useState(false);

  // Supabase-kuukausitilastot & viimeisimmät istunnot
  const [evStats, setEvStats] = useState(null);

  // Python API -optimointi (dynaamiset profiilit: saasto / arki / reissu_100)
  const [apiResponse, setApiResponse] = useState(null);
  const [isOptimizing, setIsOptimizing] = useState(false);
  const [apiError, setApiError] = useState(null);
  const [manualProfile, setManualProfile] = useState(null);

  // Lähetysasetukset ja suoritusraportti
  const [targetAcLimit, setTargetAcLimit] = useState(80);
  const [resetLimitTo80, setResetLimitTo80] = useState(false);
  const [enableDeparture1, setEnableDeparture1] = useState(true);
  const [enableScheduledCharging, setEnableScheduledCharging] = useState(true);
  const [showAdvancedOptions, setShowAdvancedOptions] = useState(false);
  const [isApplying, setIsApplying] = useState(false);
  const [applyReport, setApplyReport] = useState(null);
  const [applyError, setApplyError] = useState(null);

  // Taitettava debug-JSON
  const [showDebugJson, setShowDebugJson] = useState(false);
  const [jsonTab, setJsonTab] = useState('fetched'); // 'fetched' | 'planned' | 'report'
  const [copiedJson, setCopiedJson] = useState(false);

  const getApiKey = () => import.meta.env?.VITE_PYTHON_API_KEY || process.env?.REACT_APP_PYTHON_API_KEY;

  const prices = useMemo(() => {
    if (data?.nordpoolPrices?.length >= 24) {
      return data.nordpoolPrices.slice(0, 24).map(p => p.price);
    }
    return FALLBACK_PRICES;
  }, [data]);

  const pricesKey = useMemo(() => prices.join(','), [prices]);

  // =====================================================================
  // 1. TILASTOJEN HAKU & AUTOMAATTINEN PYTHON-OPTIMOINTI
  // =====================================================================
  const fetchEvStats = useCallback(async () => {
    const apiKey = getApiKey();
    if (!apiKey) return;
    try {
      const response = await fetch("https://nsg.asuscomm.com/python/api/ev-stats", {
        method: 'GET',
        headers: { 'X-API-Key': apiKey }
      });
      if (response.ok) {
        const statsData = await response.json();
        setEvStats(statsData);
      }
    } catch (err) {
      console.error("EV-tilastojen haku epäonnistui:", err);
    }
  }, []);

  useEffect(() => {
    fetchEvStats();
  }, [fetchEvStats]);

  const runOptimization = useCallback(async (signal = null) => {
    const apiKey = getApiKey();
    if (!apiKey) {
      setApiError("API-avain puuttuu (.env)!");
      return;
    }

    setIsOptimizing(true);
    setApiError(null);

    try {
      const response = await fetch("https://nsg.asuscomm.com/python/api/optimize-charging", {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-API-Key': apiKey },
        body: JSON.stringify({ car_soc_percent: soc, weather_forecast: weather, prices }),
        signal
      });

      if (!response.ok) throw new Error(`HTTP Error: ${response.status}`);
      const responseData = await response.json();
      setApiResponse(responseData);
    } catch (err) {
      if (err.name === 'AbortError') return;
      console.error("Python-optimointi epäonnistui:", err);
      setApiError(err.message);
    } finally {
      if (!signal?.aborted) setIsOptimizing(false);
    }
  }, [soc, weather, prices]);

  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(() => {
      runOptimization(controller.signal);
    }, 350);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [soc, weather, pricesKey, runOptimization]);

  // =====================================================================
  // 2. VALITTU PROFIILI & GRAAFIDATA (Suoraan Python API:sta)
  // =====================================================================
  const activeProfileKey = manualProfile ?? apiResponse?.selected_profile ?? 'arki';

  const selectedOption = useMemo(() => {
    if (!apiResponse?.target_options?.length) return null;
    return (
      apiResponse.target_options.find(opt => opt.profile === activeProfileKey) ||
      apiResponse.target_options[0]
    );
  }, [apiResponse, activeProfileKey]);

  // Synkronoidaan AC-raja ja 80 % -palautus valitun profiilin mukaan
  useEffect(() => {
    if (!selectedOption) return;
    if (AC_LIMIT_OPTIONS.includes(selectedOption.ac_charging_limit)) {
      setTargetAcLimit(selectedOption.ac_charging_limit);
    }
    setResetLimitTo80(Boolean(selectedOption.reset_limit_to_80));
  }, [selectedOption?.profile, selectedOption?.ac_charging_limit, selectedOption?.reset_limit_to_80]);

  const selectedWindowSpec = useMemo(() => {
    if (!selectedOption || selectedOption.hours_needed <= 0 || selectedOption.start_index === null) {
      return null;
    }
    const startHour = selectedOption.start_index;
    const endHourExclusive = selectedOption.end_index + 1;
    return {
      profile: selectedOption.profile,
      hoursNeeded: selectedOption.hours_needed,
      startHour,
      endHourExclusive,
      startTime: formatHourToHaTime(startHour),
      endTime: formatHourToHaTime(endHourExclusive),
      totalCostEuros: selectedOption.total_cost_euros,
      avgPriceCents: selectedOption.avg_price_cents,
      estimatedNetKwh: selectedOption.estimated_net_kwh,
      estimatedGridKwh: selectedOption.estimated_grid_kwh,
      targetSoc: selectedOption.target_soc
    };
  }, [selectedOption]);

  const chartHours = useMemo(() => {
    const solarArr = apiResponse?.solar_yield_kw;
    const purchasedArr = apiResponse?.purchased_kw;

    return prices.map((price, idx) => {
      const solarYield = solarArr?.[idx] ?? 0;
      const purchasedKw = purchasedArr?.[idx] ?? EV_POWER_KW;
      const effectivePrice = (purchasedKw / EV_POWER_KW) * price;
      return { price, solarYield, effectivePrice };
    });
  }, [prices, apiResponse]);

  const maxPrice = Math.max(...prices.map(p => Math.max(p, 0)), 1);
  const maxSolarScale = 5.0;

  const requestPayload = useMemo(() => {
    if (!selectedWindowSpec) return null;
    return {
      start_time: selectedWindowSpec.startTime,
      end_time: selectedWindowSpec.endTime,
      ac_charging_limit: targetAcLimit,
      enable_departure_1: enableDeparture1,
      enable_scheduled_charging: enableScheduledCharging,
      force: false,
      profile: selectedWindowSpec.profile,
      planned_start_soc: soc,
      target_soc: selectedWindowSpec.targetSoc,
      reset_limit_to_80: resetLimitTo80,
      estimated_net_kwh: selectedWindowSpec.estimatedNetKwh,
      estimated_grid_kwh: selectedWindowSpec.estimatedGridKwh,
      estimated_cost_eur: Number(selectedWindowSpec.totalCostEuros)
    };
  }, [selectedWindowSpec, targetAcLimit, enableDeparture1, enableScheduledCharging, soc, resetLimitTo80]);

  // =====================================================================
  // 3. HA-LUKU JA OHJAUKSEN LÄHETYS
  // =====================================================================
  const fetchRealCarData = async () => {
    setIsFetchingCar(true);
    setCarError(null);
    const apiKey = getApiKey();

    try {
      const response = await fetch("https://nsg.asuscomm.com/python/api/car-battery", {
        method: 'GET',
        headers: { 'X-API-Key': apiKey }
      });
      if (!response.ok) throw new Error(`Yhteysvirhe HA-dataan (HTTP ${response.status})`);

      const responseData = await response.json();
      setSoc(responseData.real_soc);
      setCarRange(responseData.real_range);
      setCarHaData(responseData);
      setManualProfile(null);
      fetchEvStats();
    } catch (err) {
      console.error("HA-tietojen haku epäonnistui:", err);
      setCarError(err.message);
    } finally {
      setIsFetchingCar(false);
    }
  };

  const applyChargingSchedule = async () => {
    if (!requestPayload) return;
    setIsApplying(true);
    setApplyError(null);
    const apiKey = getApiKey();

    if (!apiKey) {
      setApplyError("API-avain puuttuu (.env)!");
      setIsApplying(false);
      return;
    }

    try {
      const response = await fetch("https://nsg.asuscomm.com/python/api/apply-charging-schedule", {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-API-Key': apiKey },
        body: JSON.stringify(requestPayload)
      });

      const responseData = await response.json().catch(() => null);
      if (!response.ok) {
        throw new Error(responseData?.detail || `HTTP Error: ${response.status}`);
      }

      setApplyReport(responseData);
      setJsonTab('report');
      fetchEvStats();
    } catch (err) {
      console.error("Latausikkunan lähetys epäonnistui:", err);
      setApplyError(err.message);
    } finally {
      setIsApplying(false);
    }
  };

  const activeJsonText = useMemo(() => {
    if (jsonTab === 'fetched') {
      return carHaData
        ? JSON.stringify(carHaData, null, 2)
        : '// Paina "Hae Kian tila" lukeaksesi entiteetit Home Assistantista.';
    }
    if (jsonTab === 'report') {
      return applyReport
        ? JSON.stringify(applyReport, null, 2)
        : '// Ei vielä lähetettyjä ohjausraportteja tässä istunnossa.';
    }
    return requestPayload
      ? JSON.stringify(requestPayload, null, 2)
      : '// Valitulle profiilille ei ole lataustarvetta tai laskenta on kesken.';
  }, [jsonTab, carHaData, requestPayload, applyReport]);

  const handleCopyJson = async () => {
    try {
      await navigator.clipboard.writeText(activeJsonText);
      setCopiedJson(true);
      setTimeout(() => setCopiedJson(false), 2000);
    } catch (err) {
      console.error('JSON-kopiointi epäonnistui:', err);
    }
  };

  const getWeatherButtonStyle = (currentWeather) => ({
    flex: '1 1 calc(25% - 6px)', minWidth: '100px', padding: '7px 10px', borderRadius: '6px',
    border: '1px solid var(--color-border)',
    backgroundColor: weather === currentWeather ? 'var(--color-bg-inverse, #333)' : 'transparent',
    color: weather === currentWeather ? 'var(--color-text-inverse, #fff)' : 'inherit',
    cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px', fontSize: '0.82rem'
  });

  const summary = carHaData?.summary;
  const schedBadge = formatSwitchBadge(summary?.scheduled_charging);
  const dep1Badge = formatSwitchBadge(summary?.scheduled_departure_1);
  const monthly = evStats?.current_month;

  return (
    <section className="ui-panel" style={{ padding: '16px', display: 'flex', flexDirection: 'column', gap: '18px' }}>

      {/* 1. OTSIKKO & AUTON TILA */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
        <h3 style={{ margin: 0, fontSize: '1.15rem', display: 'flex', alignItems: 'center', gap: '8px' }}>
          <Zap size={20} style={{ color: '#eab308' }} /> EV Latausoptimoija (77 kWh)
        </h3>
        <button
          onClick={fetchRealCarData}
          disabled={isFetchingCar}
          style={{
            display: 'flex', alignItems: 'center', gap: '6px', padding: '8px 14px', borderRadius: '6px',
            border: 'none', backgroundColor: 'var(--color-bg-inverse, #333)', color: 'var(--color-text-inverse, #fff)',
            fontWeight: 600, fontSize: '0.85rem', cursor: isFetchingCar ? 'wait' : 'pointer'
          }}
        >
          <RefreshCw size={15} className={isFetchingCar ? "spin" : ""} />
          {isFetchingCar ? 'Haetaan HA:sta...' : 'Hae Kian tila'}
        </button>
      </div>

      {carError && (
        <div style={{ padding: '10px 12px', backgroundColor: 'rgba(239, 68, 68, 0.1)', color: '#ef4444', borderRadius: '6px', fontSize: '0.82rem', display: 'flex', alignItems: 'center', gap: '8px' }}>
          <AlertCircle size={15} /> <span><strong>HA-haku epäonnistui:</strong> {carError}</span>
        </div>
      )}

      {/* KUUKAUDEN TOTEUTUNUT KULUTUS (Supabasesta) */}
      {monthly && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(135px, 1fr))', gap: '8px' }}>
          <div style={{ padding: '8px 10px', borderRadius: '6px', backgroundColor: 'var(--color-bg-clean)', border: '1px solid var(--color-border)' }}>
            <div style={{ fontSize: '0.7rem', color: 'var(--color-text-muted)', marginBottom: '2px', display: 'flex', alignItems: 'center', gap: '4px' }}>
              <BarChart3 size={11} /> Kuukauden lataus
            </div>
            <strong style={{ fontSize: '0.88rem' }}>{Number(monthly.total_grid_kwh || 0).toFixed(1)} kWh</strong>
          </div>

          <div style={{ padding: '8px 10px', borderRadius: '6px', backgroundColor: 'var(--color-bg-clean)', border: '1px solid var(--color-border)' }}>
            <div style={{ fontSize: '0.7rem', color: 'var(--color-text-muted)', marginBottom: '2px' }}>Toteutunut kustannus</div>
            <strong style={{ fontSize: '0.88rem' }}>{Number(monthly.total_cost_eur || 0).toFixed(2)} €</strong>
          </div>

          <div style={{ padding: '8px 10px', borderRadius: '6px', backgroundColor: 'var(--color-bg-clean)', border: '1px solid var(--color-border)' }}>
            <div style={{ fontSize: '0.7rem', color: 'var(--color-text-muted)', marginBottom: '2px' }}>Keskihinta</div>
            <strong style={{ fontSize: '0.88rem' }}>{Number(monthly.weighted_avg_cents_kwh || 0).toFixed(2)} snt/kWh</strong>
          </div>

          <div style={{ padding: '8px 10px', borderRadius: '6px', backgroundColor: 'var(--color-bg-clean)', border: '1px solid var(--color-border)' }}>
            <div style={{ fontSize: '0.7rem', color: 'var(--color-text-muted)', marginBottom: '2px' }}>Edellinen 100 %</div>
            <strong style={{ fontSize: '0.88rem', color: (monthly.days_since_full_charge ?? 0) >= 30 ? '#f59e0b' : 'inherit' }}>
              {monthly.days_since_full_charge !== null && monthly.days_since_full_charge !== undefined
                ? `${monthly.days_since_full_charge} pv sitten`
                : 'Ei merkintää'}
            </strong>
          </div>
        </div>
      )}

      {/* KOMPAKTI AUTON HA-TILAPALKKI (näkyy kun haettu) */}
      {summary && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: '8px' }}>
          <div style={{ padding: '8px 10px', borderRadius: '6px', backgroundColor: 'var(--color-bg-clean)', border: '1px solid var(--color-border)' }}>
            <div style={{ fontSize: '0.7rem', color: 'var(--color-text-muted)', marginBottom: '3px', display: 'flex', alignItems: 'center', gap: '4px' }}>
              <Clock size={11} /> Nykyinen ikkuna
            </div>
            <strong style={{ fontSize: '0.86rem' }}>
              {(summary.off_peak_start || '--:--').slice(0, 5)} – {(summary.off_peak_end || '--:--').slice(0, 5)}
            </strong>
          </div>

          <div style={{ padding: '8px 10px', borderRadius: '6px', backgroundColor: 'var(--color-bg-clean)', border: '1px solid var(--color-border)' }}>
            <div style={{ fontSize: '0.7rem', color: 'var(--color-text-muted)', marginBottom: '3px' }}>AC-raja autossa</div>
            <strong style={{ fontSize: '0.86rem' }}>
              {summary.ac_charging_limit ? `${summary.ac_charging_limit} %` : '—'}
            </strong>
          </div>

          <div style={{ padding: '8px 10px', borderRadius: '6px', backgroundColor: 'var(--color-bg-clean)', border: '1px solid var(--color-border)' }}>
            <div style={{ fontSize: '0.7rem', color: 'var(--color-text-muted)', marginBottom: '3px' }}>Ajastettu lataus</div>
            <span style={{ fontSize: '0.76rem', fontWeight: 600, padding: '1px 7px', borderRadius: '999px', color: schedBadge.color, backgroundColor: schedBadge.bg }}>
              {schedBadge.text}
            </span>
          </div>

          <div style={{ padding: '8px 10px', borderRadius: '6px', backgroundColor: 'var(--color-bg-clean)', border: '1px solid var(--color-border)' }}>
            <div style={{ fontSize: '0.7rem', color: 'var(--color-text-muted)', marginBottom: '3px' }}>Lähtöaika 1</div>
            <span style={{ fontSize: '0.76rem', fontWeight: 600, padding: '1px 7px', borderRadius: '999px', color: dep1Badge.color, backgroundColor: dep1Badge.bg }}>
              {dep1Badge.text}
            </span>
          </div>
        </div>
      )}

      {/* 2. PARAMETRIT (SoC + Sää) */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '14px', backgroundColor: 'var(--color-bg-clean)', padding: '14px', borderRadius: '8px', border: '1px solid var(--color-border)' }}>
        <div>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: '8px', fontWeight: 600 }}>
            <span style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.9rem' }}>
              <Battery size={17} /> Akun tila (SoC)
            </span>
            <div style={{ display: 'flex', alignItems: 'baseline', gap: '8px' }}>
              {carRange > 0 && <span style={{ fontSize: '0.78rem', color: 'var(--color-text-muted)', fontWeight: 400 }}>{carRange} km</span>}
              <span style={{ fontSize: '1.05rem', color: 'var(--color-electric, #eab308)' }}>{soc} %</span>
            </div>
          </div>
          <input
            type="range"
            min="0"
            max="100"
            value={soc}
            onChange={(e) => { setSoc(Number(e.target.value)); setManualProfile(null); }}
            style={{ width: '100%', cursor: 'pointer', accentColor: '#eab308' }}
          />
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
          <button onClick={() => setWeather('sunny')} style={getWeatherButtonStyle('sunny')}><Sun size={15} /> Aurinko</button>
          <button onClick={() => setWeather('partlyCloudy')} style={getWeatherButtonStyle('partlyCloudy')}><CloudSun size={15} /> Puolipilvi</button>
          <button onClick={() => setWeather('cloudy')} style={getWeatherButtonStyle('cloudy')}><Cloud size={15} /> Pilvinen</button>
          <button onClick={() => setWeather('rainy')} style={getWeatherButtonStyle('rainy')}><CloudRain size={15} /> Sade/Pimeä</button>
        </div>
      </div>

      {/* 3. PYTHON API:N DYNAAMISET TAVOITEPROFIILIT + LÄHETYS */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
          <h4 style={{ margin: 0, fontSize: '0.95rem', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Car size={17} /> Python API:n latausehdotukset
            {isOptimizing && <RefreshCw size={14} className="spin" style={{ color: 'var(--color-text-muted)' }} />}
          </h4>
          {manualProfile !== null && apiResponse && (
            <button
              onClick={() => setManualProfile(null)}
              style={{ fontSize: '0.75rem', padding: '3px 8px', borderRadius: '4px', border: '1px solid var(--color-border)', background: 'transparent', color: 'var(--color-text-muted)', cursor: 'pointer' }}
            >
              Palauta suositus
            </button>
          )}
        </div>

        {apiResponse?.reasoning && (
          <div style={{ fontSize: '0.8rem', color: 'var(--color-text-muted)', marginTop: '-6px' }}>
            {apiResponse.reasoning}
          </div>
        )}

        {apiError && (
          <div style={{ padding: '10px 12px', backgroundColor: 'rgba(239, 68, 68, 0.1)', color: '#ef4444', borderRadius: '6px', fontSize: '0.82rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
            <span><strong>Optimointivirhe:</strong> {apiError}</span>
            <button
              onClick={() => runOptimization()}
              style={{ padding: '4px 10px', borderRadius: '4px', border: '1px solid #ef4444', background: 'transparent', color: '#ef4444', fontSize: '0.78rem', cursor: 'pointer' }}
            >
              Yritä uudelleen
            </button>
          </div>
        )}

        {apiResponse?.target_options && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            {apiResponse.target_options.map(option => {
              const isSelected = option.profile === selectedOption?.profile;
              const isRecommended = option.profile === apiResponse.selected_profile;
              const hasNeed = option.hours_needed > 0 && option.start_index !== null;
              return (
                <div
                  key={option.profile}
                  onClick={() => setManualProfile(option.profile)}
                  style={{
                    display: 'flex', alignItems: 'flex-start', padding: '12px', borderRadius: '8px',
                    backgroundColor: isSelected ? 'rgba(16, 185, 129, 0.06)' : 'var(--color-bg-clean)',
                    border: isSelected ? '2px solid #10b981' : '1px solid var(--color-border)',
                    cursor: 'pointer', transition: 'all 0.2s ease'
                  }}
                >
                  <div style={{ marginRight: '12px', marginTop: '2px', color: isSelected ? '#10b981' : 'var(--color-text-muted)' }}>
                    {isSelected ? <CheckCircle2 size={20} /> : <div style={{ width: 20, height: 20, borderRadius: '50%', border: '2px solid var(--color-border)' }} />}
                  </div>
                  <div style={{ flex: 1 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '3px', flexWrap: 'wrap', gap: '6px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                        <strong style={{ color: isSelected ? 'var(--color-text-main)' : 'var(--color-text-muted)', fontSize: '0.95rem' }}>
                          {option.label}
                        </strong>
                        {isRecommended && (
                          <span style={{ fontSize: '0.7rem', fontWeight: 600, padding: '1px 6px', borderRadius: '999px', backgroundColor: 'rgba(59, 130, 246, 0.14)', color: '#3b82f6' }}>
                            Suositus
                          </span>
                        )}
                        {option.profile === 'reissu_100' && apiResponse.balance_reminder && (
                          <span style={{ fontSize: '0.7rem', fontWeight: 600, padding: '1px 6px', borderRadius: '999px', backgroundColor: 'rgba(245, 158, 11, 0.16)', color: '#d97706' }}>
                            Tasaus suositeltava
                          </span>
                        )}
                      </div>
                      <strong style={{ color: isSelected ? '#10b981' : 'var(--color-text-main)', fontSize: '1.02rem' }}>
                        {hasNeed ? `${option.total_cost_euros} €` : '0.00 €'}
                      </strong>
                    </div>

                    <div style={{ fontSize: '0.8rem', color: 'var(--color-text-muted)' }}>
                      {hasNeed ? (
                        <>
                          Klo {String(option.start_index).padStart(2, '0')}:00 – {String((option.end_index + 1) % 24).padStart(2, '0')}:00
                          {' '}({option.hours_needed}h, ~{option.estimated_grid_kwh} kWh verkosta, {option.avg_price_cents} snt/kWh)
                        </>
                      ) : (
                        'Ei lataustarvetta tälle tavoitteelle'
                      )}
                    </div>

                    {isSelected && (
                      <p style={{ margin: '5px 0 0 0', fontSize: '0.8rem', color: 'var(--color-text-main)', fontStyle: 'italic' }}>
                        {option.explanation}
                      </p>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* KOMPAKTI LÄHETYSPALKKI */}
        <div style={{ padding: '12px 14px', backgroundColor: 'var(--color-bg-clean)', border: '1px solid var(--color-border)', borderRadius: '8px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
              <span style={{ fontSize: '0.8rem', fontWeight: 600 }}>AC-raja:</span>
              {AC_LIMIT_OPTIONS.map(limit => (
                <button
                  key={limit}
                  onClick={() => {
                    setTargetAcLimit(limit);
                    if (limit <= 80) setResetLimitTo80(false);
                  }}
                  disabled={isApplying}
                  style={{
                    padding: '4px 8px', borderRadius: '4px', fontSize: '0.78rem', cursor: 'pointer',
                    border: '1px solid var(--color-border)',
                    backgroundColor: targetAcLimit === limit ? '#10b981' : 'transparent',
                    color: targetAcLimit === limit ? '#fff' : 'inherit',
                    fontWeight: targetAcLimit === limit ? 600 : 400
                  }}
                >
                  {limit}%
                </button>
              ))}
              <button
                onClick={() => setShowAdvancedOptions(prev => !prev)}
                title="Kytkinasetukset"
                style={{
                  display: 'inline-flex', alignItems: 'center', gap: '4px', padding: '4px 8px', marginLeft: '4px',
                  borderRadius: '4px', border: '1px solid var(--color-border)', background: 'transparent',
                  color: 'var(--color-text-muted)', fontSize: '0.75rem', cursor: 'pointer'
                }}
              >
                <SlidersHorizontal size={13} /> Asetukset
              </button>
            </div>

            <button
              onClick={applyChargingSchedule}
              disabled={isApplying || !selectedWindowSpec}
              style={{
                display: 'flex', alignItems: 'center', gap: '8px', padding: '9px 16px', borderRadius: '6px',
                border: 'none', backgroundColor: '#10b981', color: '#fff', fontWeight: 600, fontSize: '0.86rem',
                cursor: isApplying || !selectedWindowSpec ? 'not-allowed' : 'pointer',
                opacity: isApplying || !selectedWindowSpec ? 0.6 : 1
              }}
            >
              {isApplying ? <RefreshCw size={15} className="spin" /> : <Send size={15} />}
              {isApplying
                ? 'Lähetetään Kialle...'
                : selectedWindowSpec
                  ? `Lähetä (${selectedWindowSpec.startTime.slice(0, 5)}–${selectedWindowSpec.endTime.slice(0, 5)}, ${targetAcLimit}%)`
                  : 'Ei lataustarvetta'}
            </button>
          </div>

          {targetAcLimit > 80 && (
            <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.78rem', color: 'var(--color-text-main)', cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={resetLimitTo80}
                disabled={isApplying}
                onChange={(e) => setResetLimitTo80(e.target.checked)}
              />
              <RotateCcw size={13} style={{ color: '#10b981' }} />
              Palauta AC-latausraja automaattisesti 80 %:iin latauksen kuittauksen yhteydessä
            </label>
          )}

          {showAdvancedOptions && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '16px', paddingTop: '8px', borderTop: '1px dashed var(--color-border)', fontSize: '0.8rem' }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer' }}>
                <input type="checkbox" checked={enableDeparture1} disabled={isApplying} onChange={(e) => setEnableDeparture1(e.target.checked)} />
                Aktivoi <code>scheduled_departure_1</code>
              </label>
              <label style={{ display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer' }}>
                <input type="checkbox" checked={enableScheduledCharging} disabled={isApplying} onChange={(e) => setEnableScheduledCharging(e.target.checked)} />
                Aktivoi <code>scheduled_charging</code>
              </label>
            </div>
          )}

          {applyError && (
            <div style={{ padding: '10px', backgroundColor: 'rgba(239, 68, 68, 0.1)', color: '#ef4444', borderRadius: '6px', fontSize: '0.82rem', display: 'flex', alignItems: 'center', gap: '8px' }}>
              <AlertCircle size={15} /> <span><strong>Lähetys epäonnistui:</strong> {applyError}</span>
            </div>
          )}

          {applyReport && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', paddingTop: '8px', borderTop: '1px solid var(--color-border)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
                <strong style={{ fontSize: '0.82rem' }}>
                  Valmis: {applyReport.applied_count} päivitetty, {applyReport.skipped_count} ohitettu, {applyReport.failed_count} virhettä
                  {applyReport.db_logged ? ` (loki #${applyReport.session_id})` : ''}
                </strong>
                <button
                  onClick={fetchRealCarData}
                  disabled={isFetchingCar}
                  style={{
                    display: 'inline-flex', alignItems: 'center', gap: '5px', padding: '4px 9px', borderRadius: '5px',
                    border: '1px solid var(--color-border)', background: 'transparent', color: 'var(--color-text-main)',
                    fontSize: '0.75rem', cursor: 'pointer'
                  }}
                >
                  <RefreshCw size={12} className={isFetchingCar ? "spin" : ""} /> Päivitä tila
                </button>
              </div>
              {!applyReport.db_logged && applyReport.db_note && (
                <div style={{ fontSize: '0.74rem', color: '#d97706' }}>
                  Huom: Supabase-lokitus ohitettiin ({applyReport.db_note}).
                </div>
              )}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                {applyReport.results?.map(item => {
                  const metaInfo = getActionStatusMeta(item.status);
                  const StatusIcon = metaInfo.Icon;
                  return (
                    <div
                      key={item.step}
                      style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '6px', fontSize: '0.76rem', padding: '5px 8px', borderRadius: '5px', border: '1px solid var(--color-border)' }}
                    >
                      <span>
                        <code>{item.entity_id.replace(/^[^.]+\.autotalli_eve_6_/, '')}</code>:{' '}
                        {item.previous_value ?? '—'} &rarr; <strong>{item.target_value}</strong>
                      </span>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', padding: '1px 7px', borderRadius: '999px', fontWeight: 600, color: metaInfo.color, backgroundColor: metaInfo.bg }}>
                        <StatusIcon size={12} /> {metaInfo.label}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* 4. 24H GRAAFI (Tuntikohtainen hinta ja aurinkotuotto Python API:sta) */}
      <div>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px', flexWrap: 'wrap', gap: '8px' }}>
          <h4 style={{ margin: 0, fontSize: '0.9rem', color: 'var(--color-text-muted)' }}>Tuntikohtainen hinta ja aurinkotuotto</h4>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px', fontSize: '0.72rem', color: 'var(--color-text-muted)' }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}><span style={{ width: 8, height: 8, borderRadius: 2, backgroundColor: '#10b981' }} /> Valittu</span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}><span style={{ width: 8, height: 8, borderRadius: 2, backgroundColor: '#3b82f6' }} /> Tehollinen hinta</span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}><span style={{ width: 7, height: 7, borderRadius: '50%', backgroundColor: '#eab308' }} /> Aurinko</span>
          </div>
        </div>
        <div style={{ overflowX: 'auto', paddingBottom: '24px', WebkitOverflowScrolling: 'touch' }}>
          <div style={{ display: 'flex', height: '160px', alignItems: 'flex-end', gap: '2px', borderBottom: '1px solid var(--color-border)', minWidth: '450px' }}>
            {chartHours.map((hour, idx) => {
              const isSelected = selectedWindowSpec
                ? idx >= selectedWindowSpec.startHour && idx < selectedWindowSpec.endHourExclusive
                : false;
              const originalHeight = Math.min(100, Math.max((Math.max(hour.price, 0) / maxPrice) * 100, 2));
              const effectiveHeight = Math.min(100, Math.max((Math.max(hour.effectivePrice, 0) / maxPrice) * 100, 2));
              const solarHeight = Math.min(100, (hour.solarYield / maxSolarScale) * 100);
              return (
                <div key={idx} style={{ flex: 1, display: 'flex', flexDirection: 'column', height: '100%', position: 'relative' }}>
                  <div style={{ position: 'absolute', bottom: 0, width: '100%', height: `${originalHeight}%`, backgroundColor: 'var(--color-border)', opacity: 0.4, borderRadius: '2px 2px 0 0' }} />
                  <div style={{ position: 'absolute', bottom: 0, width: '100%', height: `${effectiveHeight}%`, backgroundColor: isSelected ? '#10b981' : '#3b82f6', borderRadius: '2px 2px 0 0', transition: 'all 0.3s ease' }} />
                  {hour.solarYield > 0 && (
                    <div style={{ position: 'absolute', bottom: `${solarHeight}%`, left: '50%', transform: 'translateX(-50%)', width: '6px', height: '6px', borderRadius: '50%', backgroundColor: '#eab308', boxShadow: '0 0 4px rgba(234, 179, 8, 0.8)' }} />
                  )}
                  <div style={{ position: 'absolute', bottom: '-22px', width: '100%', textAlign: 'center', fontSize: '0.65rem', color: isSelected ? '#10b981' : 'var(--color-text-muted)', fontWeight: isSelected ? 'bold' : 'normal', backgroundColor: isSelected ? 'rgba(16, 185, 129, 0.1)' : 'transparent', height: 'calc(100% + 22px)', zIndex: -1 }}>
                    <span style={{ position: 'absolute', bottom: 2, left: '50%', transform: 'translateX(-50%)' }}>{idx}</span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* 5. VIIMEISIMMÄT LATAUSISTUNNOT (Kompakti kuittilista) */}
      {evStats?.recent_sessions?.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', borderTop: '1px solid var(--color-border)', paddingTop: '12px' }}>
          <h4 style={{ margin: '0 0 4px 0', fontSize: '0.85rem', color: 'var(--color-text-muted)' }}>Viimeisimmät lataustapahtumat</h4>
          {evStats.recent_sessions.map(sess => {
            const st = formatSessionStatus(sess.status);
            const startD = new Date(sess.window_start_at);
            const endD = new Date(sess.window_end_at);
            const timeLabel = `${startD.toLocaleDateString('fi-FI', { day: 'numeric', month: 'numeric' })} ${startD.toLocaleTimeString('fi-FI', { hour: '2-digit', minute: '2-digit' })}–${endD.toLocaleTimeString('fi-FI', { hour: '2-digit', minute: '2-digit' })}`;
            return (
              <div
                key={sess.id}
                style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '6px', padding: '6px 10px', borderRadius: '6px', backgroundColor: 'var(--color-bg-clean)', border: '1px solid var(--color-border)', fontSize: '0.76rem' }}
              >
                <span>
                  <strong>{timeLabel}</strong> · {sess.profile} ({sess.actual_start_soc ?? sess.planned_start_soc ?? '—'}% &rarr; {sess.actual_end_soc ?? sess.target_soc}%)
                </span>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
                  {sess.status === 'completed' && (
                    <span>
                      <strong>{Number(sess.actual_grid_kwh || 0).toFixed(1)} kWh</strong> · {sess.actual_cost_eur !== null ? `${Number(sess.actual_cost_eur).toFixed(2)} €` : '—'}
                    </span>
                  )}
                  <span style={{ fontWeight: 600, color: st.color }}>{st.text}</span>
                </span>
              </div>
            );
          })}
        </div>
      )}

      {/* 6. TAITETTAVA TEKNINEN JSON */}
      <div style={{ borderTop: '1px solid var(--color-border)', paddingTop: '10px' }}>
        <button
          onClick={() => setShowDebugJson(prev => !prev)}
          style={{
            display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%',
            padding: '4px 0', border: 'none', background: 'transparent', color: 'var(--color-text-muted)',
            fontSize: '0.8rem', cursor: 'pointer'
          }}
        >
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
            <Code size={14} /> Tekninen HA- & ohjaus-JSON
          </span>
          {showDebugJson ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
        </button>

        {showDebugJson && (
          <div style={{ marginTop: '10px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
              <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                {[
                  { id: 'fetched', label: 'HA-tila' },
                  { id: 'planned', label: 'Lähetettävä' },
                  { id: 'report', label: 'Raportti' }
                ].map(tab => (
                  <button
                    key={tab.id}
                    onClick={() => setJsonTab(tab.id)}
                    style={{
                      padding: '4px 10px', borderRadius: '5px', fontSize: '0.76rem', fontWeight: 600, cursor: 'pointer',
                      border: '1px solid var(--color-border)',
                      backgroundColor: jsonTab === tab.id ? 'var(--color-bg-inverse, #333)' : 'transparent',
                      color: jsonTab === tab.id ? 'var(--color-text-inverse, #fff)' : 'inherit'
                    }}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
              <button
                onClick={handleCopyJson}
                style={{
                  display: 'inline-flex', alignItems: 'center', gap: '5px', padding: '4px 10px', borderRadius: '5px',
                  border: '1px solid var(--color-border)', background: 'transparent', color: 'var(--color-text-main)',
                  fontSize: '0.76rem', cursor: 'pointer'
                }}
              >
                {copiedJson ? <Check size={13} style={{ color: '#10b981' }} /> : <Copy size={13} />}
                {copiedJson ? 'Kopioitu' : 'Kopioi'}
              </button>
            </div>

            <pre
              style={{
                margin: 0, padding: '12px', borderRadius: '6px',
                backgroundColor: 'rgba(15, 23, 42, 0.92)', color: '#e2e8f0',
                fontSize: '0.74rem', lineHeight: '1.45', maxHeight: '260px',
                overflow: 'auto', whiteSpace: 'pre-wrap', wordBreak: 'break-word'
              }}
            >
              {activeJsonText}
            </pre>
          </div>
        )}
      </div>
    </section>
  );
}