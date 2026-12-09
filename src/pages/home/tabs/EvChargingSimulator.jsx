import React, { useState, useMemo, useEffect, useCallback } from 'react';
import {
  Battery, Sun, Cloud, CloudSun, CloudRain, Zap, Clock, Car,
  CheckCircle2, AlertCircle, RefreshCw, Copy, Check, Code,
  Send, XCircle, MinusCircle, ChevronDown, ChevronUp, SlidersHorizontal,
  BarChart3, RotateCcw, Snowflake, Calendar, Plug, Thermometer, Gauge
} from 'lucide-react';
import { evApi } from '../ev/evApi';
import EvTripPlanner from '../ev/EvTripPlanner';

export const meta = {
  id: 'EvCharge',
  title: 'EvCharge',
  icon: 'Car',
  order: 6
};

const AC_LIMIT_OPTIONS = [50, 60, 70, 80, 90, 100];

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

const formatHorizonRange = (startIso, endIso) => {
  if (!startIso || !endIso) return '';
  const s = new Date(startIso);
  const e = new Date(endIso);
  const dateOpts = { day: 'numeric', month: 'numeric' };
  const timeOpts = { hour: '2-digit', minute: '2-digit' };
  return `${s.toLocaleDateString('fi-FI', dateOpts)} ${s.toLocaleTimeString('fi-FI', timeOpts)} – ${e.toLocaleDateString('fi-FI', dateOpts)} ${e.toLocaleTimeString('fi-FI', timeOpts)}`;
};

export default function EvChargingSimulator({ data }) {
  const [activeView, setActiveView] = useState('charge'); // 'charge' | 'trips'
  const [tripBadge, setTripBadge] = useState({ tripCount: 0, unknownCount: 0 });

  const [soc, setSoc] = useState(50);
  const [weather, setWeather] = useState('cloudy');

  // Auton reaaliaikaiset tiedot HA:sta
  const [carRange, setCarRange] = useState(null);
  const [carHaData, setCarHaData] = useState(null);
  const [carError, setCarError] = useState(null);
  const [isFetchingCar, setIsFetchingCar] = useState(false);

  // Supabase-kuukausitilastot & switchboard (solar_panels_active)
  const [evStats, setEvStats] = useState(null);
  const [isTogglingSolar, setIsTogglingSolar] = useState(false);

  // Python API -optimointi
  const [apiResponse, setApiResponse] = useState(null);
  const [isOptimizing, setIsOptimizing] = useState(false);
  const [apiError, setApiError] = useState(null);
  const [manualProfile, setManualProfile] = useState(null);

  // Lähetysasetukset
  const [targetAcLimit, setTargetAcLimit] = useState(80);
  const [resetLimitTo80, setResetLimitTo80] = useState(false);
  const [enableDeparture1, setEnableDeparture1] = useState(true);
  const [enableScheduledCharging, setEnableScheduledCharging] = useState(true);
  const [enableClimate, setEnableClimate] = useState(false);
  const [enableDefrost, setEnableDefrost] = useState(false);
  const [openChargePort, setOpenChargePort] = useState(false); // Oletus aina false
  const [showAdvancedOptions, setShowAdvancedOptions] = useState(false);

  const [isApplying, setIsApplying] = useState(false);
  const [applyReport, setApplyReport] = useState(null);
  const [applyError, setApplyError] = useState(null);

  // Taitettava debug-JSON
  const [showDebugJson, setShowDebugJson] = useState(false);
  const [jsonTab, setJsonTab] = useState('fetched');
  const [copiedJson, setCopiedJson] = useState(false);

  const fallbackPrices = useMemo(() => {
    if (data?.nordpoolPrices?.length >= 24) {
      return data.nordpoolPrices.slice(0, 24).map(p => p.price);
    }
    return null;
  }, [data]);

  const solarPanelsActive = apiResponse?.solar_panels_active ?? evStats?.solar_panels_active ?? false;

  // =====================================================================
  // 1. TILASTOT & LIUKUVA 24H PYTHON-OPTIMOINTI
  // =====================================================================
  const fetchEvStats = useCallback(async () => {
    try {
      const statsData = await evApi.fetchEvStats();
      setEvStats(statsData);
    } catch (err) {
      console.error('EV-tilastojen haku epäonnistui:', err);
    }
  }, []);

  useEffect(() => {
    fetchEvStats();
  }, [fetchEvStats]);

  const runOptimization = useCallback(async (signal = null) => {
    setIsOptimizing(true);
    setApiError(null);
    try {
      const payload = { car_soc_percent: soc, weather_forecast: weather };
      if (fallbackPrices) payload.prices = fallbackPrices;
      const responseData = await evApi.optimizeCharging(payload, signal);
      setApiResponse(responseData);
    } catch (err) {
      if (err.name === 'AbortError') return;
      console.error('Python-optimointi epäonnistui:', err);
      setApiError(err.message);
    } finally {
      if (!signal?.aborted) setIsOptimizing(false);
    }
  }, [soc, weather, fallbackPrices]);

  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(() => {
      runOptimization(controller.signal);
    }, 350);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [soc, weather, runOptimization]);

  const handleToggleSolarSwitch = async () => {
    if (isTogglingSolar) return;
    setIsTogglingSolar(true);
    try {
      await evApi.toggleSolarSwitch(!solarPanelsActive);
      await runOptimization();
      fetchEvStats();
    } catch (err) {
      setApiError(`Talvitelakan vaihto epäonnistui: ${err.message}`);
    } finally {
      setIsTogglingSolar(false);
    }
  };

  // =====================================================================
  // 2. VALITTU PROFIILI & GRAAFIDATA
  // =====================================================================
  const activeProfileKey = manualProfile ?? apiResponse?.selected_profile ?? 'arki';

  const selectedOption = useMemo(() => {
    if (!apiResponse?.target_options?.length) return null;
    return (
      apiResponse.target_options.find(opt => opt.profile === activeProfileKey) ||
      apiResponse.target_options[0]
    );
  }, [apiResponse, activeProfileKey]);

  useEffect(() => {
    if (!selectedOption) return;
    if (AC_LIMIT_OPTIONS.includes(selectedOption.ac_charging_limit)) {
      setTargetAcLimit(selectedOption.ac_charging_limit);
    }
    setResetLimitTo80(Boolean(selectedOption.reset_limit_to_80));
  }, [selectedOption?.profile, selectedOption?.ac_charging_limit, selectedOption?.reset_limit_to_80]);

  const selectedWindowSpec = useMemo(() => {
    if (
      !selectedOption ||
      selectedOption.hours_needed <= 0 ||
      selectedOption.insufficient_horizon ||
      selectedOption.start_index === null ||
      !selectedOption.window_start_local ||
      !selectedOption.window_end_local
    ) {
      return null;
    }
    return {
      profile: selectedOption.profile,
      hoursNeeded: selectedOption.hours_needed,
      startIndex: selectedOption.start_index,
      endIndex: selectedOption.end_index,
      startTime: `${selectedOption.window_start_local}:00`,
      endTime: `${selectedOption.window_end_local}:00`,
      startLocalLabel: selectedOption.window_start_local,
      endLocalLabel: selectedOption.window_end_local,
      dateLabel: selectedOption.window_date_label,
      windowStartAt: selectedOption.window_start_at,
      windowEndAt: selectedOption.window_end_at,
      totalCostEuros: selectedOption.total_cost_euros,
      avgPriceCents: selectedOption.avg_price_cents,
      estimatedNetKwh: selectedOption.estimated_net_kwh,
      estimatedGridKwh: selectedOption.estimated_grid_kwh,
      targetSoc: selectedOption.target_soc
    };
  }, [selectedOption]);

  const chartSlots = apiResponse?.hourly_slots || [];
  const maxPrice = Math.max(...chartSlots.map(s => Math.max(s.price_cents, 0)), 1);
  const maxSolarScale = 5.0;

  const requestPayload = useMemo(() => {
    if (!selectedWindowSpec) return null;
    return {
      start_time: selectedWindowSpec.startTime,
      end_time: selectedWindowSpec.endTime,
      window_start_at: selectedWindowSpec.windowStartAt,
      window_end_at: selectedWindowSpec.windowEndAt,
      ac_charging_limit: targetAcLimit,
      enable_departure_1: enableDeparture1,
      enable_scheduled_charging: enableScheduledCharging,
      enable_climate: enableClimate,
      enable_defrost: enableDefrost,
      open_charge_port: openChargePort,
      force: false,
      profile: selectedWindowSpec.profile,
      planned_start_soc: soc,
      target_soc: selectedWindowSpec.targetSoc,
      reset_limit_to_80: resetLimitTo80,
      estimated_net_kwh: selectedWindowSpec.estimatedNetKwh,
      estimated_grid_kwh: selectedWindowSpec.estimatedGridKwh,
      estimated_cost_eur: Number(selectedWindowSpec.totalCostEuros)
    };
  }, [
    selectedWindowSpec, targetAcLimit, enableDeparture1, enableScheduledCharging,
    enableClimate, enableDefrost, openChargePort, soc, resetLimitTo80
  ]);

  // =====================================================================
  // 3. HA-LUKU, OHJAUKSEN LÄHETYS & 5 PV SUOSITUKSEN TUONTI
  // =====================================================================
  const fetchRealCarData = async () => {
    setIsFetchingCar(true);
    setCarError(null);
    try {
      const responseData = await evApi.fetchCarBattery();
      setSoc(responseData.real_soc);
      setCarRange(responseData.real_range);
      setCarHaData(responseData);
      setManualProfile(null);
      fetchEvStats();
    } catch (err) {
      console.error('HA-tietojen haku epäonnistui:', err);
      setCarError(err.message);
    } finally {
      setIsFetchingCar(false);
    }
  };

  const applyChargingSchedule = async () => {
    if (!requestPayload) return;
    setIsApplying(true);
    setApplyError(null);
    try {
      const responseData = await evApi.applyChargingSchedule(requestPayload);
      setApplyReport(responseData);
      setJsonTab('report');
      // Nollataan kertaluonteinen luukun avaus heti lähetyksen jälkeen
      setOpenChargePort(false);
      fetchEvStats();
    } catch (err) {
      console.error('Latausikkunan lähetys epäonnistui:', err);
      setApplyError(err.message);
    } finally {
      setIsApplying(false);
    }
  };

  const handleApplyTripRecommendation = ({ profile, targetSoc, suggestClimate }) => {
    if (profile) setManualProfile(profile);
    if (AC_LIMIT_OPTIONS.includes(targetSoc)) {
      setTargetAcLimit(targetSoc);
      setResetLimitTo80(targetSoc > 80);
    }
    if (suggestClimate) {
      setEnableClimate(true);
      setShowAdvancedOptions(true);
    }
    setActiveView('charge');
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
  const consumption = carHaData?.consumption;
  const schedBadge = formatSwitchBadge(summary?.scheduled_charging);
  const dep1Badge = formatSwitchBadge(summary?.scheduled_departure_1);
  const climateBadge = formatSwitchBadge(summary?.first_departure_climate);
  const portBadge = formatSwitchBadge(summary?.charge_port);
  const monthly = evStats?.current_month;

  return (
    <section className="ui-panel" style={{ padding: '16px', display: 'flex', flexDirection: 'column', gap: '18px' }}>

      {/* 1. OTSIKKO, TALVITELAKKAKYTKIN & AUTON TILA */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
        <h3 style={{ margin: 0, fontSize: '1.15rem', display: 'flex', alignItems: 'center', gap: '8px' }}>
          <Zap size={20} style={{ color: '#eab308' }} /> EV Latausoptimoija (77 kWh)
        </h3>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          <button
            onClick={handleToggleSolarSwitch}
            disabled={isTogglingSolar}
            title="Switchboard: solar_panels_active (vaikuttaa myös ILPin ohituskaistaan)"
            style={{
              display: 'inline-flex', alignItems: 'center', gap: '6px', padding: '7px 12px', borderRadius: '6px',
              border: solarPanelsActive ? '1px solid rgba(234, 179, 8, 0.45)' : '1px solid rgba(56, 189, 248, 0.45)',
              backgroundColor: solarPanelsActive ? 'rgba(234, 179, 8, 0.12)' : 'rgba(56, 189, 248, 0.1)',
              color: solarPanelsActive ? '#eab308' : '#38bdf8',
              fontWeight: 600, fontSize: '0.8rem', cursor: isTogglingSolar ? 'wait' : 'pointer'
            }}
          >
            {solarPanelsActive ? <Sun size={15} /> : <Snowflake size={15} />}
            {isTogglingSolar
              ? 'Päivitetään...'
              : solarPanelsActive
                ? 'Paneelit: Päällä'
                : 'Talvitelakka (paneelit pois)'}
          </button>

          <button
            onClick={fetchRealCarData}
            disabled={isFetchingCar}
            style={{
              display: 'flex', alignItems: 'center', gap: '6px', padding: '8px 14px', borderRadius: '6px',
              border: 'none', backgroundColor: 'var(--color-bg-inverse, #333)', color: 'var(--color-text-inverse, #fff)',
              fontWeight: 600, fontSize: '0.85rem', cursor: isFetchingCar ? 'wait' : 'pointer'
            }}
          >
            <RefreshCw size={15} className={isFetchingCar ? 'spin' : ''} />
            {isFetchingCar ? 'Haetaan HA:sta...' : 'Hae Kian tila'}
          </button>
        </div>
      </div>

      {/* ALAVÄLILEHDET: 24H OHJAUS | 5 PV MATKAT */}
      <div style={{ display: 'flex', gap: '8px', borderBottom: '1px solid var(--color-border)', paddingBottom: '10px' }}>
        <button
          onClick={() => setActiveView('charge')}
          style={{
            display: 'inline-flex', alignItems: 'center', gap: '6px', padding: '7px 14px', borderRadius: '6px',
            border: '1px solid var(--color-border)', fontWeight: 600, fontSize: '0.84rem', cursor: 'pointer',
            backgroundColor: activeView === 'charge' ? 'var(--color-bg-inverse, #333)' : 'transparent',
            color: activeView === 'charge' ? 'var(--color-text-inverse, #fff)' : 'inherit'
          }}
        >
          <Car size={15} /> 24h Ohjaus
        </button>

        <button
          onClick={() => setActiveView('trips')}
          style={{
            display: 'inline-flex', alignItems: 'center', gap: '6px', padding: '7px 14px', borderRadius: '6px',
            border: '1px solid var(--color-border)', fontWeight: 600, fontSize: '0.84rem', cursor: 'pointer',
            backgroundColor: activeView === 'trips' ? 'var(--color-bg-inverse, #333)' : 'transparent',
            color: activeView === 'trips' ? 'var(--color-text-inverse, #fff)' : 'inherit'
          }}
        >
          <Calendar size={15} /> 5 pv Matkat
          {tripBadge.tripCount > 0 && (
            <span style={{ fontSize: '0.7rem', padding: '1px 6px', borderRadius: '999px', backgroundColor: 'rgba(16, 185, 129, 0.2)', color: '#10b981' }}>
              {tripBadge.tripCount}
            </span>
          )}
          {tripBadge.unknownCount > 0 && (
            <span style={{ fontSize: '0.7rem', padding: '1px 6px', borderRadius: '999px', backgroundColor: 'rgba(245, 158, 11, 0.2)', color: '#f59e0b' }}>
              !
            </span>
          )}
        </button>
      </div>

      {carError && (
        <div style={{ padding: '10px 12px', backgroundColor: 'rgba(239, 68, 68, 0.1)', color: '#ef4444', borderRadius: '6px', fontSize: '0.82rem', display: 'flex', alignItems: 'center', gap: '8px' }}>
          <AlertCircle size={15} /> <span><strong>HA-haku epäonnistui:</strong> {carError}</span>
        </div>
      )}

      {/* VÄLILEHTI 2: 5 PÄIVÄN MATKASUUNNITTELIJA */}
      {activeView === 'trips' && (
        <EvTripPlanner
          currentSoc={soc}
          onApplyRecommendation={handleApplyTripRecommendation}
          onSummaryChange={setTripBadge}
        />
      )}

      {/* VÄLILEHTI 1: 24H OHJAUS */}
      {activeView === 'charge' && (
        <>
          {/* KUUKAUDEN TOTEUTUNUT KULUTUS */}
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

          {/* KOMPAKTI AUTON HA-TILAPALKKI */}
          {summary && (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: '8px' }}>
              <div style={{ padding: '8px 10px', borderRadius: '6px', backgroundColor: 'var(--color-bg-clean)', border: '1px solid var(--color-border)' }}>
                <div style={{ fontSize: '0.7rem', color: 'var(--color-text-muted)', marginBottom: '3px', display: 'flex', alignItems: 'center', gap: '4px' }}>
                  <Clock size={11} /> Nykyinen ikkuna
                </div>
                <strong style={{ fontSize: '0.84rem' }}>
                  {(summary.off_peak_start || '--:--').slice(0, 5)} – {(summary.off_peak_end || '--:--').slice(0, 5)}
                </strong>
              </div>

              <div style={{ padding: '8px 10px', borderRadius: '6px', backgroundColor: 'var(--color-bg-clean)', border: '1px solid var(--color-border)' }}>
                <div style={{ fontSize: '0.7rem', color: 'var(--color-text-muted)', marginBottom: '3px' }}>AC-raja autossa</div>
                <strong style={{ fontSize: '0.84rem' }}>
                  {summary.ac_charging_limit ? `${summary.ac_charging_limit} %` : '—'}
                </strong>
              </div>

              <div style={{ padding: '8px 10px', borderRadius: '6px', backgroundColor: 'var(--color-bg-clean)', border: '1px solid var(--color-border)' }}>
                <div style={{ fontSize: '0.7rem', color: 'var(--color-text-muted)', marginBottom: '3px', display: 'flex', alignItems: 'center', gap: '4px' }}>
                  <Gauge size={11} /> Kulutus
                </div>
                <strong style={{ fontSize: '0.84rem' }}>
                  {consumption ? `${consumption.effective_kwh_100km} kWh/100` : '—'}
                </strong>
              </div>

              <div style={{ padding: '8px 10px', borderRadius: '6px', backgroundColor: 'var(--color-bg-clean)', border: '1px solid var(--color-border)' }}>
                <div style={{ fontSize: '0.7rem', color: 'var(--color-text-muted)', marginBottom: '3px' }}>Ajastus / Lähtö 1</div>
                <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap' }}>
                  <span style={{ fontSize: '0.72rem', fontWeight: 600, padding: '1px 6px', borderRadius: '999px', color: schedBadge.color, backgroundColor: schedBadge.bg }}>
                    {schedBadge.text}
                  </span>
                  <span style={{ fontSize: '0.72rem', fontWeight: 600, padding: '1px 6px', borderRadius: '999px', color: dep1Badge.color, backgroundColor: dep1Badge.bg }}>
                    {dep1Badge.text}
                  </span>
                </div>
              </div>

              <div style={{ padding: '8px 10px', borderRadius: '6px', backgroundColor: 'var(--color-bg-clean)', border: '1px solid var(--color-border)' }}>
                <div style={{ fontSize: '0.7rem', color: 'var(--color-text-muted)', marginBottom: '3px' }}>Esilämmitys / Luukku</div>
                <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap' }}>
                  <span style={{ fontSize: '0.72rem', fontWeight: 600, padding: '1px 6px', borderRadius: '999px', color: climateBadge.color, backgroundColor: climateBadge.bg }}>
                    {climateBadge.text}
                  </span>
                  <span style={{ fontSize: '0.72rem', fontWeight: 600, padding: '1px 6px', borderRadius: '999px', color: portBadge.color, backgroundColor: portBadge.bg }}>
                    {portBadge.text}
                  </span>
                </div>
              </div>
            </div>
          )}

          {/* 2. PARAMETRIT (SoC + Sää vain kun aurinkopaneelit aktiivisena) */}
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

            {solarPanelsActive && (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                <button onClick={() => setWeather('sunny')} style={getWeatherButtonStyle('sunny')}><Sun size={15} /> Aurinko</button>
                <button onClick={() => setWeather('partlyCloudy')} style={getWeatherButtonStyle('partlyCloudy')}><CloudSun size={15} /> Puolipilvi</button>
                <button onClick={() => setWeather('cloudy')} style={getWeatherButtonStyle('cloudy')}><Cloud size={15} /> Pilvinen</button>
                <button onClick={() => setWeather('rainy')} style={getWeatherButtonStyle('rainy')}><CloudRain size={15} /> Sade/Pimeä</button>
              </div>
            )}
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
                  const hasWindow = option.hours_needed > 0 && !option.insufficient_horizon && option.window_start_local;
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
                            {hasWindow ? `${option.total_cost_euros} €` : '—'}
                          </strong>
                        </div>

                        <div style={{ fontSize: '0.8rem', color: 'var(--color-text-muted)' }}>
                          {hasWindow ? (
                            <>
                              <strong>{option.window_date_label}</strong> klo {option.window_start_local} – {option.window_end_local}
                              {' '}({option.hours_needed}h, ~{option.estimated_grid_kwh} kWh verkosta, {option.avg_price_cents} snt/kWh)
                            </>
                          ) : option.insufficient_horizon ? (
                            `Odottaa lisää tulevia hintatunteja (tarve ${option.hours_needed}h)`
                          ) : (
                            'Ei lataustarvetta tälle tavoitteelle'
                          )}
                        </div>

                        {isSelected && (
                          <div style={{ margin: '5px 0 0 0', fontSize: '0.8rem', color: 'var(--color-text-main)', fontStyle: 'italic' }}>
                            {option.explanation}
                          </div>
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
                    title="Esilämmitys ja kytkinasetukset"
                    style={{
                      display: 'inline-flex', alignItems: 'center', gap: '4px', padding: '4px 8px', marginLeft: '4px',
                      borderRadius: '4px', border: '1px solid var(--color-border)', background: 'transparent',
                      color: (enableClimate || enableDefrost) ? '#38bdf8' : 'var(--color-text-muted)',
                      fontSize: '0.75rem', cursor: 'pointer'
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
                      ? `Lähetä (${selectedWindowSpec.dateLabel} ${selectedWindowSpec.startLocalLabel}–${selectedWindowSpec.endLocalLabel}, ${targetAcLimit}%)`
                      : 'Ei lähetettävää ikkunaa'}
                </button>
              </div>

              {/* Valinnainen latausluukun avaus (oletus false, nollautuu lähetyksessä) + 80 % palautus */}
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '16px', alignItems: 'center' }}>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '0.78rem', color: openChargePort ? '#eab308' : 'var(--color-text-muted)', cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={openChargePort}
                    disabled={isApplying}
                    onChange={(e) => setOpenChargePort(e.target.checked)}
                  />
                  <Plug size={13} /> Avaa latausluukku samalla (<code>charge_port</code>)
                </label>

                {targetAcLimit > 80 && (
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '0.78rem', color: 'var(--color-text-main)', cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={resetLimitTo80}
                      disabled={isApplying}
                      onChange={(e) => setResetLimitTo80(e.target.checked)}
                    />
                    <RotateCcw size={13} style={{ color: '#10b981' }} />
                    Palauta 80 %:iin kuittauksessa
                  </label>
                )}
              </div>

              {showAdvancedOptions && (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '14px', paddingTop: '8px', borderTop: '1px dashed var(--color-border)', fontSize: '0.79rem' }}>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', cursor: 'pointer' }}>
                    <input type="checkbox" checked={enableClimate} disabled={isApplying} onChange={(e) => setEnableClimate(e.target.checked)} />
                    <Thermometer size={13} style={{ color: '#38bdf8' }} /> Esilämmitys (<code>first_departure_climate</code>)
                  </label>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', cursor: 'pointer' }}>
                    <input type="checkbox" checked={enableDefrost} disabled={isApplying} onChange={(e) => setEnableDefrost(e.target.checked)} />
                    Sulatus (<code>first_departure_defrost</code>)
                  </label>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', cursor: 'pointer' }}>
                    <input type="checkbox" checked={enableDeparture1} disabled={isApplying} onChange={(e) => setEnableDeparture1(e.target.checked)} />
                    <code>scheduled_departure_1</code>
                  </label>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', cursor: 'pointer' }}>
                    <input type="checkbox" checked={enableScheduledCharging} disabled={isApplying} onChange={(e) => setEnableScheduledCharging(e.target.checked)} />
                    <code>scheduled_charging</code>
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
                      <RefreshCw size={12} className={isFetchingCar ? 'spin' : ''} /> Päivitä tila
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

          {/* 4. LIUKUVA 24H GRAAFI */}
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px', flexWrap: 'wrap', gap: '8px' }}>
              <div>
                <h4 style={{ margin: 0, fontSize: '0.9rem', color: 'var(--color-text-muted)' }}>
                  Tulevien tuntien pörssihinta{solarPanelsActive ? ' ja aurinkotuotto' : ''}
                </h4>
                {apiResponse && (
                  <span style={{ fontSize: '0.72rem', color: 'var(--color-text-muted)' }}>
                    {formatHorizonRange(apiResponse.horizon_start_at, apiResponse.horizon_end_at)} ({apiResponse.horizon_hours}h ·{' '}
                    {apiResponse.price_source === 'supabase_nordpool' ? 'Nord Pool DB' : 'Varahinnat'})
                  </span>
                )}
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '12px', fontSize: '0.72rem', color: 'var(--color-text-muted)' }}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}><span style={{ width: 8, height: 8, borderRadius: 2, backgroundColor: '#10b981' }} /> Valittu</span>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}><span style={{ width: 8, height: 8, borderRadius: 2, backgroundColor: '#3b82f6' }} /> Hinta</span>
                {solarPanelsActive && (
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}><span style={{ width: 7, height: 7, borderRadius: '50%', backgroundColor: '#eab308' }} /> Aurinko</span>
                )}
              </div>
            </div>
            <div style={{ overflowX: 'auto', paddingBottom: '32px', WebkitOverflowScrolling: 'touch' }}>
              <div style={{ display: 'flex', height: '160px', alignItems: 'flex-end', gap: '2px', borderBottom: '1px solid var(--color-border)', minWidth: '450px' }}>
                {chartSlots.map((slot, idx) => {
                  const isSelected = selectedWindowSpec
                    ? idx >= selectedWindowSpec.startIndex && idx <= selectedWindowSpec.endIndex
                    : false;
                  const isDayBoundary = idx > 0 && slot.local_hour === 0;
                  const originalHeight = Math.min(100, Math.max((Math.max(slot.price_cents, 0) / maxPrice) * 100, 3));
                  const effectiveHeight = Math.min(100, Math.max((Math.max(slot.effective_price_cents, 0) / maxPrice) * 100, 3));
                  const solarHeight = Math.min(100, (slot.solar_yield_kw / maxSolarScale) * 100);
                  const barColor = isSelected ? '#10b981' : slot.price_cents <= 0 ? '#06b6d4' : '#3b82f6';
                  const tooltip = `${slot.local_date_short} klo ${String(slot.local_hour).padStart(2, '0')}:00 — ${slot.price_cents.toFixed(2)} snt/kWh${solarPanelsActive && slot.solar_yield_kw > 0 ? ` (Aurinko ${slot.solar_yield_kw.toFixed(1)} kW)` : ''}`;

                  return (
                    <div
                      key={slot.start_time}
                      title={tooltip}
                      style={{
                        flex: 1, display: 'flex', flexDirection: 'column', height: '100%', position: 'relative',
                        borderLeft: isDayBoundary ? '1px dashed var(--color-text-muted)' : 'none'
                      }}
                    >
                      {solarPanelsActive && (
                        <div style={{ position: 'absolute', bottom: 0, width: '100%', height: `${originalHeight}%`, backgroundColor: 'var(--color-border)', opacity: 0.4, borderRadius: '2px 2px 0 0' }} />
                      )}
                      <div style={{ position: 'absolute', bottom: 0, width: '100%', height: `${effectiveHeight}%`, backgroundColor: barColor, borderRadius: '2px 2px 0 0', transition: 'all 0.3s ease' }} />
                      {solarPanelsActive && slot.solar_yield_kw > 0 && (
                        <div style={{ position: 'absolute', bottom: `${solarHeight}%`, left: '50%', transform: 'translateX(-50%)', width: '6px', height: '6px', borderRadius: '50%', backgroundColor: '#eab308', boxShadow: '0 0 4px rgba(234, 179, 8, 0.8)' }} />
                      )}
                      <div style={{ position: 'absolute', bottom: '-20px', width: '100%', textAlign: 'center', fontSize: '0.65rem', color: isSelected ? '#10b981' : 'var(--color-text-muted)', fontWeight: isSelected ? 'bold' : 'normal', backgroundColor: isSelected ? 'rgba(16, 185, 129, 0.1)' : 'transparent', height: 'calc(100% + 20px)', zIndex: -1 }}>
                        <span style={{ position: 'absolute', bottom: 2, left: '50%', transform: 'translateX(-50%)' }}>
                          {String(slot.local_hour).padStart(2, '0')}
                        </span>
                      </div>
                      {(idx === 0 || isDayBoundary) && (
                        <span style={{ position: 'absolute', bottom: '-32px', left: 2, fontSize: '0.62rem', color: 'var(--color-text-muted)', whiteSpace: 'nowrap' }}>
                          {slot.local_date_short}
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {/* 5. VIIMEISIMMÄT LATAUSISTUNNOT */}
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
        </>
      )}
    </section>
  );
}