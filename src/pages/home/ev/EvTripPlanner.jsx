import React, { useState, useEffect, useCallback } from 'react';
import {
  Calendar, MapPin, RefreshCw, AlertCircle, Zap, Thermometer,
  ArrowRight, Plus, CheckCircle2, Gauge, Search
} from 'lucide-react';
import { evApi } from './evApi';

const formatConsumptionSource = (source) => {
  switch (source) {
    case 'ha_max_avg_90d_winter': return 'HA (talvi max: keskiarvo / 90 pv)';
    case 'ha_average': return 'HA keskiarvo';
    case 'ha_90d': return 'HA 90 pv';
    case 'fallback_winter': return 'Talvioletus';
    case 'fallback_summer': return 'Kesäoletus';
    default: return source || 'Arvio';
  }
};

const getActionBadge = (action, targetSoc) => {
  switch (action) {
    case 'charge_for_trip':
      return {
        label: `Lataa ${targetSoc} % (matka)`,
        color: targetSoc >= 90 ? '#f59e0b' : '#10b981',
        bg: targetSoc >= 90 ? 'rgba(245, 158, 11, 0.14)' : 'rgba(16, 185, 129, 0.14)'
      };
    case 'charge_cheap':
      return { label: `Halpa sähkö (${targetSoc} %)`, color: '#06b6d4', bg: 'rgba(6, 182, 212, 0.14)' };
    case 'charge_routine':
      return { label: `Täydennä ${targetSoc} %`, color: '#3b82f6', bg: 'rgba(59, 130, 246, 0.14)' };
    default:
      return { label: 'Ei lataustarvetta', color: 'var(--color-text-muted)', bg: 'rgba(148, 163, 184, 0.14)' };
  }
};

export default function EvTripPlanner({ currentSoc, onApplyRecommendation, onSummaryChange }) {
  const [viewDays, setViewDays] = useState(5); // 5 | 14
  const [plan, setPlan] = useState(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState(null);

  // Tuntemattomien reittien pikasyöttö ja Google Routes -haku
  const [routeDrafts, setRouteDrafts] = useState({});
  const [savingRouteKey, setSavingRouteKey] = useState(null);
  const [lookingUpRouteKey, setLookingUpRouteKey] = useState(null);
  const [routeMessage, setRouteMessage] = useState(null);
  const [routeError, setRouteError] = useState(null);

  const loadPlan = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const res = await evApi.fetchTripPlan({ days: viewDays, lookaheadDays: 14, soc: currentSoc });
      setPlan(res);
      if (onSummaryChange) {
        onSummaryChange({
          tripCount: res.total_trips_in_horizon ?? (res.days || []).reduce((acc, d) => acc + (d.trips?.length || 0), 0),
          unknownCount: res.unknown_routes?.length || 0
        });
      }
    } catch (err) {
      console.error('Matkasuunnitelman haku epäonnistui:', err);
      setError(err.message);
    } finally {
      setIsLoading(false);
    }
  }, [viewDays, currentSoc, onSummaryChange]);

  useEffect(() => {
    loadPlan();
  }, [loadPlan]);

  const handleSaveUnknownRoute = async (route) => {
    const key = `${route.place_a}-${route.place_b}`;
    const rawKm = routeDrafts[key];
    const km = parseInt(rawKm, 10);
    if (!km || km <= 0) return;

    setSavingRouteKey(key);
    setRouteMessage(null);
    setRouteError(null);
    try {
      await evApi.saveRoute({
        origin: route.origin,
        destination: route.destination,
        distance_km: km
      });
      setRouteDrafts(prev => ({ ...prev, [key]: '' }));
      setRouteMessage(`Reitti ${route.place_a}–${route.place_b} (${km} km) tallennettu.`);
      await loadPlan();
    } catch (err) {
      setRouteError(`Reitin tallennus epäonnistui: ${err.message}`);
    } finally {
      setSavingRouteKey(null);
    }
  };

  const handleLookupGoogleRoute = async (route) => {
    const key = `${route.place_a}-${route.place_b}`;
    setLookingUpRouteKey(key);
    setRouteMessage(null);
    setRouteError(null);
    try {
      const res = await evApi.lookupRoute({
        origin: route.origin,
        destination: route.destination
      });
      setRouteMessage(
        `Google Routes (${res.key_source}): ${res.place_a}–${res.place_b} = ${res.distance_km} km tallennettu.`
      );
      await loadPlan();
    } catch (err) {
      setRouteError(err.message);
    } finally {
      setLookingUpRouteKey(null);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>

      {/* YLÄPALKKI: KULUTUS, 5/14 PV VALITSIN & PÄIVITYS */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
          <h4 style={{ margin: 0, fontSize: '0.98rem', display: 'flex', alignItems: 'center', gap: '7px' }}>
            <Calendar size={17} /> {viewDays} päivän matka- ja lataussuunnitelma
          </h4>
          {plan?.consumption && (
            <span style={{ fontSize: '0.76rem', color: 'var(--color-text-muted)', display: 'inline-flex', alignItems: 'center', gap: '5px', flexWrap: 'wrap' }}>
              <Gauge size={13} />
              Laskentakulutus: <strong>{plan.consumption.effective_kwh_100km} kWh/100 km</strong>
              {' '}({formatConsumptionSource(plan.consumption.source)})
              {plan.consumption.avg_kwh_100km && plan.consumption.day90_kwh_100km && (
                <span> · HA keskiarvo {plan.consumption.avg_kwh_100km} / 90 pv {plan.consumption.day90_kwh_100km}</span>
              )}
            </span>
          )}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          <div style={{ display: 'inline-flex', borderRadius: '6px', overflow: 'hidden', border: '1px solid var(--color-border)' }}>
            {[5, 14].map(d => (
              <button
                key={d}
                onClick={() => setViewDays(d)}
                style={{
                  padding: '6px 10px', border: 'none', fontSize: '0.78rem', fontWeight: 600, cursor: 'pointer',
                  backgroundColor: viewDays === d ? 'var(--color-bg-inverse, #333)' : 'transparent',
                  color: viewDays === d ? 'var(--color-text-inverse, #fff)' : 'var(--color-text-muted)'
                }}
              >
                {d} pv
              </button>
            ))}
          </div>

          <button
            onClick={loadPlan}
            disabled={isLoading}
            style={{
              display: 'inline-flex', alignItems: 'center', gap: '6px', padding: '7px 12px', borderRadius: '6px',
              border: '1px solid var(--color-border)', background: 'transparent', color: 'var(--color-text-main)',
              fontSize: '0.8rem', cursor: isLoading ? 'wait' : 'pointer'
            }}
          >
            <RefreshCw size={14} className={isLoading ? 'spin' : ''} />
            {isLoading ? 'Päivitetään...' : 'Päivitä suunnitelma'}
          </button>
        </div>
      </div>

      {error && (
        <div style={{ padding: '10px 12px', backgroundColor: 'rgba(239, 68, 68, 0.1)', color: '#ef4444', borderRadius: '6px', fontSize: '0.82rem', display: 'flex', alignItems: 'center', gap: '8px' }}>
          <AlertCircle size={15} /> <span><strong>Virhe:</strong> {error}</span>
        </div>
      )}

      {plan?.db_error && (
        <div style={{ padding: '10px 12px', backgroundColor: 'rgba(245, 158, 11, 0.1)', color: '#d97706', borderRadius: '6px', fontSize: '0.8rem' }}>
          Kalenterimatkojen luku kannasta epäonnistui (varmista SQL-taulut): {plan.db_error}
        </div>
      )}

      {routeMessage && (
        <div style={{ padding: '8px 12px', backgroundColor: 'rgba(16, 185, 129, 0.1)', color: '#10b981', borderRadius: '6px', fontSize: '0.8rem', display: 'flex', alignItems: 'center', gap: '6px' }}>
          <CheckCircle2 size={14} /> {routeMessage}
        </div>
      )}

      {routeError && (
        <div style={{ padding: '10px 12px', backgroundColor: 'rgba(239, 68, 68, 0.1)', color: '#ef4444', borderRadius: '6px', fontSize: '0.8rem', display: 'flex', alignItems: 'flex-start', gap: '8px' }}>
          <AlertCircle size={15} style={{ flexShrink: 0, marginTop: '2px' }} />
          <span><strong>Reittihaku epäonnistui:</strong> {routeError}</span>
        </div>
      )}

      {/* TUNTEMATTOMAT REITIT KOKO 14 PV HORISONTILTA */}
      {plan?.unknown_routes?.length > 0 && (
        <div style={{ padding: '12px', borderRadius: '8px', backgroundColor: 'rgba(245, 158, 11, 0.08)', border: '1px solid rgba(245, 158, 11, 0.35)', display: 'flex', flexDirection: 'column', gap: '10px' }}>
          <div style={{ fontSize: '0.84rem', fontWeight: 600, color: '#d97706', display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
            <AlertCircle size={15} />
            <span>Tuntemattomia reittejä (14 pv) — hae Google Routes API:sta tai syötä yksisuuntainen etäisyys:</span>
          </div>
          {plan.unknown_routes.map(route => {
            const key = `${route.place_a}-${route.place_b}`;
            const isBusy = savingRouteKey === key || lookingUpRouteKey === key;
            return (
              <div key={key} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px', fontSize: '0.8rem' }}>
                <span>
                  <strong>{route.origin} &rarr; {route.destination}</strong> ({route.next_departure})
                </span>
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                  <button
                    onClick={() => handleLookupGoogleRoute(route)}
                    disabled={isBusy}
                    title={plan.google_routes_key_source ? `Käyttää avainta: ${plan.google_routes_key_source}` : 'API-avain tarkistetaan palvelimella'}
                    style={{
                      display: 'inline-flex', alignItems: 'center', gap: '5px', padding: '5px 10px', borderRadius: '5px',
                      border: '1px solid #3b82f6', backgroundColor: 'rgba(59, 130, 246, 0.12)', color: '#3b82f6',
                      fontSize: '0.78rem', fontWeight: 600, cursor: isBusy ? 'wait' : 'pointer',
                      opacity: isBusy ? 0.6 : 1
                    }}
                  >
                    {lookingUpRouteKey === key ? <RefreshCw size={13} className="spin" /> : <Search size={13} />}
                    {lookingUpRouteKey === key ? 'Haetaan...' : 'Hae Google Routes'}
                  </button>

                  <input
                    type="number"
                    min="1"
                    max="2000"
                    placeholder="km (1 suunta)"
                    value={routeDrafts[key] || ''}
                    disabled={isBusy}
                    onChange={(e) => setRouteDrafts(prev => ({ ...prev, [key]: e.target.value }))}
                    style={{
                      width: '110px', padding: '5px 8px', borderRadius: '5px',
                      border: '1px solid var(--color-border)', backgroundColor: 'var(--color-bg-clean)',
                      color: 'var(--color-text-main)', fontSize: '0.8rem'
                    }}
                  />
                  <button
                    onClick={() => handleSaveUnknownRoute(route)}
                    disabled={isBusy || !routeDrafts[key]}
                    style={{
                      display: 'inline-flex', alignItems: 'center', gap: '4px', padding: '5px 10px', borderRadius: '5px',
                      border: 'none', backgroundColor: '#10b981', color: '#fff', fontSize: '0.78rem', fontWeight: 600,
                      cursor: 'pointer', opacity: isBusy || !routeDrafts[key] ? 0.6 : 1
                    }}
                  >
                    <Plus size={13} /> Tallenna
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* PÄIVÄKORTIT (5 pv tai 14 pv) */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '10px' }}>
        {(plan?.days || []).map(day => {
          const badge = getActionBadge(day.recommended_action, day.recommended_target_soc);
          const canApplyToToday = day.recommended_profile && day.day_index <= 1;

          return (
            <div
              key={day.date}
              style={{
                padding: '12px', borderRadius: '8px',
                backgroundColor: 'var(--color-bg-clean)',
                border: day.recommended_action === 'charge_for_trip'
                  ? '1px solid rgba(245, 158, 11, 0.5)'
                  : '1px solid var(--color-border)',
                display: 'flex', flexDirection: 'column', gap: '10px'
              }}
            >
              {/* Päivän otsikko */}
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px' }}>
                <div>
                  <strong style={{ fontSize: '0.92rem' }}>
                    {day.weekday} {day.date_short}
                  </strong>
                  {day.is_today && (
                    <span style={{ marginLeft: '6px', fontSize: '0.68rem', padding: '1px 6px', borderRadius: '999px', backgroundColor: 'rgba(59, 130, 246, 0.14)', color: '#3b82f6', fontWeight: 600 }}>
                      Tänään
                    </span>
                  )}
                </div>
                <span style={{ fontSize: '0.74rem', color: 'var(--color-text-muted)' }}>
                  SoC {day.start_soc}% &rarr; <strong>{day.end_soc}%</strong>
                </span>
              </div>

              {/* Suositeltu toimenpide */}
              <div>
                <span style={{ display: 'inline-block', fontSize: '0.74rem', fontWeight: 600, padding: '2px 8px', borderRadius: '999px', color: badge.color, backgroundColor: badge.bg }}>
                  {badge.label}
                </span>
                {day.recommended_window && (
                  <div style={{ fontSize: '0.75rem', color: 'var(--color-text-main)', marginTop: '5px', display: 'flex', alignItems: 'center', gap: '4px' }}>
                    <Zap size={12} style={{ color: '#eab308', flexShrink: 0 }} />
                    <span>{day.recommended_window}</span>
                  </div>
                )}
                <div style={{ fontSize: '0.74rem', color: 'var(--color-text-muted)', marginTop: '3px', lineHeight: 1.35 }}>
                  {day.action_reason}
                </div>
              </div>

              {/* Päivän kalenterimatkat */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', borderTop: '1px dashed var(--color-border)', paddingTop: '8px', flex: 1 }}>
                {day.trips.length === 0 ? (
                  <span style={{ fontSize: '0.74rem', color: 'var(--color-text-muted)', fontStyle: 'italic' }}>
                    Ei merkittyjä kalenterimatkoja
                  </span>
                ) : (
                  day.trips.map(tr => (
                    <div
                      key={tr.id}
                      style={{ padding: '7px 8px', borderRadius: '6px', border: '1px solid var(--color-border)', fontSize: '0.75rem', display: 'flex', flexDirection: 'column', gap: '3px' }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '4px' }}>
                        <span style={{ fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                          <MapPin size={12} style={{ color: tr.starts_from_home ? '#10b981' : '#3b82f6' }} />
                          {tr.origin} &rarr; {tr.destination}
                        </span>
                        <span style={{ color: 'var(--color-text-muted)', fontSize: '0.7rem' }}>
                          {tr.departure_time_local}
                        </span>
                      </div>
                      {tr.status === 'unknown_route' ? (
                        <span style={{ color: '#d97706', fontSize: '0.72rem' }}>Etäisyys puuttuu — hae tai syötä ylhäältä</span>
                      ) : (
                        <div style={{ color: 'var(--color-text-muted)', fontSize: '0.72rem', display: 'flex', justifyContent: 'space-between', gap: '6px' }}>
                          <span>
                            {tr.effective_km} km ({tr.trip_mode === 'round_trip' ? 'edestak.' : '1 suunta'})
                          </span>
                          <strong>~{tr.estimated_kwh} kWh ({tr.estimated_soc_pct}%)</strong>
                        </div>
                      )}
                      {tr.suggest_climate && (
                        <span style={{ fontSize: '0.7rem', color: '#38bdf8', display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
                          <Thermometer size={11} /> Esilämmitys suositeltava lähtöön
                        </span>
                      )}
                    </div>
                  ))
                )}
              </div>

              {/* Siirrä suositus 24h-ohjaukseen (tänään / huomenna) */}
              {canApplyToToday && onApplyRecommendation && (
                <button
                  onClick={() => onApplyRecommendation({
                    profile: day.recommended_profile,
                    targetSoc: day.recommended_target_soc,
                    suggestClimate: day.suggest_climate
                  })}
                  style={{
                    display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '6px',
                    padding: '6px 10px', borderRadius: '6px', border: '1px solid #10b981',
                    backgroundColor: 'rgba(16, 185, 129, 0.08)', color: '#10b981',
                    fontSize: '0.76rem', fontWeight: 600, cursor: 'pointer'
                  }}
                >
                  Käytä 24h-ohjauksessa <ArrowRight size={13} />
                </button>
              )}
            </div>
          );
        })}
      </div>

      {/* TULEVAT KALENTERIMATKAT (6–14 pv) kun ollaan 5 pv korttinäkymässä */}
      {viewDays < 14 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', borderTop: '1px solid var(--color-border)', paddingTop: '12px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '6px' }}>
            <h5 style={{ margin: 0, fontSize: '0.86rem', color: 'var(--color-text-muted)' }}>
              Tulevat kalenterimatkat (6–14 pv)
            </h5>
            {plan?.upcoming_trips?.length > 0 && (
              <span style={{ fontSize: '0.74rem', color: 'var(--color-text-muted)' }}>
                {plan.upcoming_trips.length} kpl
              </span>
            )}
          </div>

          {!plan?.upcoming_trips?.length ? (
            <div style={{ fontSize: '0.76rem', color: 'var(--color-text-muted)', fontStyle: 'italic' }}>
              Ei merkittyjä kalenterimatkoja 6–14 päivän sisällä.
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
              {plan.upcoming_trips.map(tr => (
                <div
                  key={tr.id}
                  style={{
                    display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px',
                    padding: '9px 12px', borderRadius: '7px',
                    backgroundColor: 'var(--color-bg-clean)',
                    border: tr.status === 'unknown_route'
                      ? '1px solid rgba(245, 158, 11, 0.45)'
                      : '1px solid var(--color-border)',
                    fontSize: '0.8rem'
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                    <strong style={{ minWidth: '108px' }}>
                      {tr.weekday} {tr.departure_date_short} {tr.departure_time_local}
                    </strong>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontWeight: 600 }}>
                      <MapPin size={13} style={{ color: tr.starts_from_home ? '#10b981' : '#3b82f6' }} />
                      {tr.origin} &rarr; {tr.destination}
                    </span>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap', fontSize: '0.76rem' }}>
                    {tr.status === 'unknown_route' ? (
                      <span style={{ fontWeight: 600, color: '#d97706' }}>Etäisyys puuttuu</span>
                    ) : (
                      <>
                        <span style={{ color: 'var(--color-text-muted)' }}>
                          {tr.effective_km} km ({tr.trip_mode === 'round_trip' ? 'edestak.' : '1 suunta'}) ·{' '}
                          <strong>~{tr.estimated_kwh} kWh ({tr.estimated_soc_pct}%)</strong>
                        </span>
                        {tr.required_departure_soc && (
                          <span style={{
                            fontWeight: 600, padding: '2px 8px', borderRadius: '999px',
                            color: tr.required_departure_soc >= 90 ? '#f59e0b' : '#10b981',
                            backgroundColor: tr.required_departure_soc >= 90 ? 'rgba(245, 158, 11, 0.14)' : 'rgba(16, 185, 129, 0.14)'
                          }}>
                            Lähtötarve {tr.required_departure_soc} %
                          </span>
                        )}
                      </>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      <div style={{ fontSize: '0.72rem', color: 'var(--color-text-muted)' }}>
        Merkintä Apple Kalenterissa: <code>[koti-mäntyharju]</code> (alle 90 km = edestakaisin), <code>[koti-klaukkala]</code> (90+ km = 1 suunta) tai poikkeus <code>[koti-mäntyharju, 1x]</code> / <code>[, mp]</code>.
      </div>
    </div>
  );
}