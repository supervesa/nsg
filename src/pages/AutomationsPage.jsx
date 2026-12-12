import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { Play, RefreshCw, Plus, Edit2, AlertTriangle, CheckCircle, X, Trash2 } from 'lucide-react';
import { macbase } from '../config/supabaseClient';
import Accordion from '../components/common/Accordion';
import Badge from '../components/common/Badge';
import Button from '../components/common/Button';
import Input from '../components/common/Input';
import MetricBlock from '../components/common/MetricBlock';
import Paragraph from '../components/common/Paragraph';
import Select from '../components/common/Select';
import Toggle from '../components/common/Toggle';

const SKEEMA_CONFIG = {
  corbe: { label: 'Corbé', icon: 'Cpu' },
  espan: { label: 'Espan', icon: 'Database' },
  koti: { label: 'Koti & Järjestelmä', icon: 'Home' }
};

const SKEEMA_OPTIONS = [
  { value: 'corbe', label: 'Corbé' },
  { value: 'espan', label: 'Espan' },
  { value: 'koti', label: 'Koti & Järjestelmä' }
];

const STATUS_FILTER_OPTIONS = [
  { value: 'kaikki', label: 'Kaikki tilat' },
  { value: 'virhe', label: 'Vain virheet' },
  { value: 'odottaa', label: 'Odottaa' },
  { value: 'käynnissä', label: 'Käynnissä' },
  { value: 'pysäytetty', label: 'Pysäytetty' },
  { value: 'onnistui', label: 'Onnistui (kertaluonteinen)' }
];

const CRON_PRESETS = [
  { value: '', label: 'Valitse pikavalinta...' },
  { value: '0 1 * * *', label: 'Päivittäin klo 01:00 UTC' },
  { value: '0 0 * * *', label: 'Päivittäin klo 00:00 UTC' },
  { value: '0 */6 * * *', label: '6 tunnin välein' },
  { value: '0 5,17 * * *', label: 'Kaksi kertaa päivässä (05:00 & 17:00 UTC)' },
  { value: '0 12 * * 0', label: 'Sunnuntaisin klo 12:00 UTC' },
  { value: '0 2 * * 1,3,5', label: 'Ma, Ke, Pe klo 02:00 UTC' },
  { value: 'NONE', label: 'Kertaluonteinen (ei cronia)' }
];

const getVal = (e) => (e && e.target !== undefined ? e.target.value : e);

const formatDateTime = (isoString) => {
  if (!isoString) return '—';
  const date = new Date(isoString);
  return date.toLocaleString('fi-FI', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });
};

const formatTimeOnly = (isoString) => {
  if (!isoString) return '—';
  return new Date(isoString).toLocaleTimeString('fi-FI', {
    hour: '2-digit',
    minute: '2-digit'
  });
};

const formatShortDate = (isoString) => {
  if (!isoString) return '';
  return new Date(isoString).toLocaleDateString('fi-FI', {
    day: 'numeric',
    month: 'numeric'
  });
};

const EMPTY_FORM = {
  id: null,
  task_name: '',
  skeema: 'koti',
  cron_aikataulu: '',
  suoritus_jarjestys: 1,
  status: 'odottaa',
  parameters: {}
};

function StatusBadge({ status }) {
  if (status === 'virhe') {
    return (
      <span
        className="perm-badge"
        style={{
          backgroundColor: 'var(--color-rosso-alpha)',
          color: 'var(--color-rosso)',
          gap: '6px'
        }}
      >
        <span className="status-dot" style={{ backgroundColor: 'var(--color-rosso)' }} />
        virhe
      </span>
    );
  }

  if (status === 'käynnissä') {
    return (
      <span
        className="perm-badge"
        style={{
          backgroundColor: 'var(--color-electric-alpha)',
          color: 'var(--color-electric)',
          gap: '6px'
        }}
      >
        <span className="status-dot" style={{ backgroundColor: 'var(--color-electric)' }} />
        käynnissä
      </span>
    );
  }

  return (
    <Badge
      label={status}
      isActive={status === 'odottaa' || status === 'onnistui'}
    />
  );
}

export default function AutomationsPage() {
  const [jobs, setJobs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState('kaikki');
  const [lastFetched, setLastFetched] = useState(null);

  // Modaali & lomaketila
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [formData, setFormData] = useState(EMPTY_FORM);
  const [originalCron, setOriginalCron] = useState('');

  // Uuden parametrin lisäys lomakkeessa
  const [newParamKey, setNewParamKey] = useState('');
  const [newParamType, setNewParamType] = useState('string');
  const [tagInputs, setTagInputs] = useState({});

  const fetchJobs = useCallback(async () => {
    setLoading(true);
    const { data, error } = await macbase
      .schema('nsg-central')
      .from('ajo_ohjaus')
      .select('*')
      .order('suoritus_jarjestys', { ascending: true })
      .order('task_name', { ascending: true });

    if (!error && data) {
      setJobs(data);
      setLastFetched(new Date());
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    fetchJobs();
    const interval = setInterval(fetchJobs, 30000);
    return () => clearInterval(interval);
  }, [fetchJobs]);

  // --- Pikatoiminnot ---

  const handleRunNow = async (job) => {
    await macbase
      .schema('nsg-central')
      .from('ajo_ohjaus')
      .update({
        status: 'odottaa',
        seuraava_ajo: new Date().toISOString(),
        virhe_viesti: null,
        paivitetty_aika: new Date().toISOString()
      })
      .eq('id', job.id);

    fetchJobs();
  };

  const handleAcknowledgeError = async (job) => {
    await macbase
      .schema('nsg-central')
      .from('ajo_ohjaus')
      .update({
        status: 'odottaa',
        virhe_viesti: null,
        seuraava_ajo: job.cron_aikataulu ? null : job.seuraava_ajo,
        paivitetty_aika: new Date().toISOString()
      })
      .eq('id', job.id);

    fetchJobs();
  };

  // --- Modaalin avaus & tallennus ---

  const openCreateModal = () => {
    setFormData(EMPTY_FORM);
    setOriginalCron('');
    setNewParamKey('');
    setTagInputs({});
    setIsModalOpen(true);
  };

  const openEditModal = (job) => {
    setFormData({
      id: job.id,
      task_name: job.task_name || '',
      skeema: job.skeema || 'koti',
      cron_aikataulu: job.cron_aikataulu || '',
      suoritus_jarjestys: job.suoritus_jarjestys ?? 1,
      status: job.status || 'odottaa',
      parameters: job.parameters ? JSON.parse(JSON.stringify(job.parameters)) : {}
    });
    setOriginalCron(job.cron_aikataulu || '');
    setNewParamKey('');
    setTagInputs({});
    setIsModalOpen(true);
  };

  const handleSave = async (e) => {
    e.preventDefault();
    if (!formData.task_name.trim()) return;
    setSaving(true);

    const trimmedCron = formData.cron_aikataulu.trim() || null;
    const payload = {
      task_name: formData.task_name.trim(),
      skeema: formData.skeema,
      cron_aikataulu: trimmedCron,
      suoritus_jarjestys: Number(formData.suoritus_jarjestys) || 1,
      status: formData.status,
      parameters: formData.parameters,
      paivitetty_aika: new Date().toISOString()
    };

    if (!formData.id || trimmedCron !== (originalCron || null)) {
      payload.seuraava_ajo = null;
    }

    if (formData.id) {
      await macbase
        .schema('nsg-central')
        .from('ajo_ohjaus')
        .update(payload)
        .eq('id', formData.id);
    } else {
      await macbase
        .schema('nsg-central')
        .from('ajo_ohjaus')
        .insert([payload]);
    }

    setSaving(false);
    setIsModalOpen(false);
    fetchJobs();
  };

  // --- Parametrieditorin apufunktiot ---

  const handleAddParam = () => {
    const key = newParamKey.trim();
    if (!key || key in formData.parameters) return;

    let initialVal = '';
    if (newParamType === 'number') initialVal = 0;
    if (newParamType === 'array') initialVal = [];

    setFormData((prev) => ({
      ...prev,
      parameters: { ...prev.parameters, [key]: initialVal }
    }));
    setNewParamKey('');
  };

  const handleRemoveParam = (key) => {
    setFormData((prev) => {
      const next = { ...prev.parameters };
      delete next[key];
      return { ...prev, parameters: next };
    });
  };

  const handleParamChange = (key, value) => {
    setFormData((prev) => ({
      ...prev,
      parameters: { ...prev.parameters, [key]: value }
    }));
  };

  const handleAddTag = (key) => {
    const val = (tagInputs[key] || '').trim();
    if (!val) return;
    const currentList = Array.isArray(formData.parameters[key]) ? formData.parameters[key] : [];
    if (!currentList.includes(val)) {
      handleParamChange(key, [...currentList, val]);
    }
    setTagInputs((prev) => ({ ...prev, [key]: '' }));
  };

  const handleRemoveTag = (key, tagToRemove) => {
    const currentList = formData.parameters[key] || [];
    handleParamChange(key, currentList.filter((t) => t !== tagToRemove));
  };

  // --- Laskennat & ryhmittely ---

  const errorJobs = useMemo(() => jobs.filter((j) => j.status === 'virhe'), [jobs]);
  const runningCount = useMemo(() => jobs.filter((j) => j.status === 'käynnissä').length, [jobs]);

  const nextJob = useMemo(() => {
    const upcoming = jobs
      .filter((j) => j.status === 'odottaa' && j.seuraava_ajo)
      .sort((a, b) => new Date(a.seuraava_ajo) - new Date(b.seuraava_ajo));
    return upcoming[0] || null;
  }, [jobs]);

  const filteredJobs = useMemo(() => {
    return jobs.filter((job) => {
      const matchesSearch = job.task_name.toLowerCase().includes(searchTerm.toLowerCase());
      const matchesStatus = statusFilter === 'kaikki' || job.status === statusFilter;
      return matchesSearch && matchesStatus;
    });
  }, [jobs, searchTerm, statusFilter]);

  const groupedJobs = useMemo(() => {
    const groups = {};
    filteredJobs.forEach((job) => {
      const key = job.skeema || 'koti';
      if (!groups[key]) groups[key] = [];
      groups[key].push(job);
    });
    return groups;
  }, [filteredJobs]);

  const groupKeys = Object.keys(groupedJobs).sort((a, b) => {
    const order = ['corbe', 'espan', 'koti'];
    const idxA = order.indexOf(a);
    const idxB = order.indexOf(b);
    return (idxA === -1 ? 99 : idxA) - (idxB === -1 ? 99 : idxB);
  });

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--spacing-grid, 24px)' }}>
      {/* Yläotsikko ja toiminnot */}
      <div className="flex-between" style={{ flexWrap: 'wrap', gap: '12px' }}>
        <div>
          <h1 className="text-title" style={{ fontSize: '1.4rem', marginBottom: '4px' }}>
            Automaattiset suoritukset
          </h1>
          <div className="text-muted">
            {lastFetched
              ? `Päivitetty klo ${lastFetched.toLocaleTimeString('fi-FI')} · automaattinen päivitys 30 s välein`
              : 'Ladataan suorituksia...'}
          </div>
        </div>

        <div className="flex-row-gap">
          <Button
            variant="secondary"
            size="sm"
            icon={RefreshCw}
            isLoading={loading}
            onClick={fetchJobs}
            style={{ whiteSpace: 'nowrap' }}
          >
            Päivitä
          </Button>
          <Button
            variant="primary"
            size="sm"
            icon={Plus}
            onClick={openCreateModal}
            style={{ width: 'auto', whiteSpace: 'nowrap' }}
          >
            Lisää uusi ajo
          </Button>
        </div>
      </div>

      {/* Virhehälytykset aina ylimpänä */}
      {errorJobs.length > 0 && (
        <div
          className="ui-panel"
          style={{
            borderColor: 'var(--color-rosso)',
            backgroundColor: 'var(--color-rosso-alpha)',
            padding: 'var(--padding-panel, 20px)',
            display: 'flex',
            flexDirection: 'column',
            gap: '12px'
          }}
        >
          <div
            className="flex-row-gap"
            style={{ color: 'var(--color-rosso)', fontWeight: 600, fontSize: '0.95rem' }}
          >
            <AlertTriangle size={18} />
            <span>{errorJobs.length} suorite(tta) virhetilassa</span>
          </div>

          {errorJobs.map((job) => (
            <div
              key={job.id}
              className="ui-panel"
              style={{
                padding: '14px 16px',
                borderColor: 'rgba(195, 0, 47, 0.25)',
                display: 'flex',
                flexDirection: 'column',
                gap: '10px'
              }}
            >
              <div className="flex-between" style={{ flexWrap: 'wrap', gap: '8px' }}>
                <strong style={{ color: 'var(--color-text-main)' }}>{job.task_name}</strong>
                <span className="text-technical" style={{ fontSize: '0.8rem' }}>
                  Virhe havaittu: {formatDateTime(job.paivitetty_aika)}
                </span>
              </div>

              <pre
                className="font-mono"
                style={{
                  margin: 0,
                  padding: '10px 12px',
                  borderRadius: '6px',
                  backgroundColor: 'var(--color-bg-clean)',
                  border: '1px solid var(--color-border-subtle)',
                  color: 'var(--color-rosso)',
                  fontSize: '0.8rem',
                  whiteSpace: 'pre-wrap',
                  wordBreak: 'break-word'
                }}
              >
                {job.virhe_viesti || 'Tuntematon virhe'}
              </pre>

              <div className="flex-row-gap" style={{ flexWrap: 'wrap' }}>
                <Button
                  variant="danger"
                  size="sm"
                  icon={Play}
                  onClick={() => handleRunNow(job)}
                  style={{ whiteSpace: 'nowrap' }}
                >
                  Yritä uudelleen nyt
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  icon={CheckCircle}
                  onClick={() => handleAcknowledgeError(job)}
                  style={{ whiteSpace: 'nowrap' }}
                >
                  Kuittaa ja odota seuraavaa
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Yhteenvetomittarit */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '16px' }}>
        <MetricBlock
          title="Virhetilassa"
          mainValue={errorJobs.length}
          subValue={errorJobs.length === 0 ? 'Kaikki kunnossa' : 'Vaatii toimenpiteitä'}
          iconName="AlertTriangle"
          valueColor={errorJobs.length > 0 ? 'var(--color-rosso)' : 'var(--color-saab)'}
        />
        <MetricBlock
          title="Käynnissä nyt"
          mainValue={runningCount}
          subValue="Orkestraattorin lukitsemia"
          iconName="Activity"
          valueColor={runningCount > 0 ? 'var(--color-electric)' : 'var(--color-text-main)'}
        />
        <MetricBlock
          title="Ajoja yhteensä"
          mainValue={jobs.length}
          subValue={`${jobs.filter((j) => j.status === 'odottaa').length} odottaa vuoroaan`}
          iconName="Layers"
        />
        <MetricBlock
          title="Seuraava ajo"
          mainValue={nextJob ? formatTimeOnly(nextJob.seuraava_ajo) : '—'}
          subValue={
            nextJob
              ? `${nextJob.task_name} (${formatShortDate(nextJob.seuraava_ajo)})`
              : 'Ei ajastettuja ajoja'
          }
          iconName="Clock"
        />
      </div>

      {/* Suodatus ja haku */}
      <div
        className="ui-panel"
        style={{
          padding: '12px 16px',
          display: 'grid',
          gridTemplateColumns: 'minmax(200px, 2fr) minmax(160px, 1fr)',
          gap: '12px',
          alignItems: 'center'
        }}
      >
        <Input
          type="text"
          placeholder="Hae tehtävän nimellä..."
          value={searchTerm}
          onChange={(e) => setSearchTerm(getVal(e))}
        />
        <Select
          value={statusFilter}
          options={STATUS_FILTER_OPTIONS}
          onChange={(e) => setStatusFilter(getVal(e))}
        />
      </div>

      {/* Ryhmitellyt suoritukset skeeman mukaan */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
        {groupKeys.map((skeemaKey) => {
          const groupList = groupedJobs[skeemaKey];
          const groupErrors = groupList.filter((j) => j.status === 'virhe').length;
          const config = SKEEMA_CONFIG[skeemaKey] || { label: skeemaKey, icon: 'Folder' };
          const title = `${config.label} (${groupList.length})${groupErrors > 0 ? ` · ${groupErrors} virhettä` : ''}`;

          return (
            <Accordion
              key={skeemaKey}
              title={title}
              iconName={config.icon}
              defaultOpen={true}
            >
              <div style={{ display: 'flex', flexDirection: 'column' }}>
                {groupList.map((job, idx) => {
                  const hasParams = job.parameters && Object.keys(job.parameters).length > 0;
                  const isError = job.status === 'virhe';
                  const isLast = idx === groupList.length - 1;

                  return (
                    <div
                      key={job.id}
                      className="smooth-transition"
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        flexWrap: 'wrap',
                        gap: '12px',
                        padding: '14px 12px',
                        borderBottom: isLast ? 'none' : '1px solid var(--color-border-subtle)',
                        backgroundColor: isError ? 'var(--color-rosso-alpha)' : 'transparent',
                        borderRadius: isError ? '6px' : 0
                      }}
                    >
                      {/* Vasen puoli: nimi, tila ja aikataulut */}
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', minWidth: '240px', flex: 1 }}>
                        <div className="flex-row-gap" style={{ flexWrap: 'wrap' }}>
                          <strong style={{ fontSize: '0.95rem', color: 'var(--color-text-main)' }}>
                            {job.task_name}
                          </strong>
                          <StatusBadge status={job.status} />
                          {hasParams && (
                            <span
                              className="text-technical"
                              style={{
                                fontSize: '0.75rem',
                                padding: '2px 6px',
                                borderRadius: '4px',
                                backgroundColor: 'var(--color-bg-clean)',
                                border: '1px solid var(--color-border-subtle)'
                              }}
                            >
                              {Object.keys(job.parameters).length} param
                            </span>
                          )}
                        </div>

                        <div
                          className="text-technical"
                          style={{
                            fontSize: '0.8rem',
                            display: 'flex',
                            alignItems: 'center',
                            gap: '14px',
                            flexWrap: 'wrap'
                          }}
                        >
                          <span>
                            Cron:{' '}
                            <code
                              className="font-mono"
                              style={{
                                backgroundColor: 'var(--color-bg-clean)',
                                border: '1px solid var(--color-border-subtle)',
                                color: 'var(--color-text-main)',
                                padding: '2px 6px',
                                borderRadius: '4px'
                              }}
                            >
                              {job.cron_aikataulu || 'Kertaluonteinen'}
                            </code>
                          </span>
                          <span>
                            Seuraava: <strong style={{ color: 'var(--color-text-muted)', fontWeight: 500 }}>{formatDateTime(job.seuraava_ajo)}</strong>
                          </span>
                          <span>Päivitetty: {formatDateTime(job.paivitetty_aika)}</span>
                          <span>Järjestys: {job.suoritus_jarjestys}</span>
                        </div>
                      </div>

                      {/* Oikea puoli: hillityt toimintopainikkeet */}
                      <div className="flex-row-gap" style={{ flexShrink: 0 }}>
                        <Button
                          variant="secondary"
                          size="sm"
                          icon={Play}
                          onClick={() => handleRunNow(job)}
                          disabled={job.status === 'käynnissä'}
                          style={{ whiteSpace: 'nowrap' }}
                        >
                          Aja nyt
                        </Button>
                        <Button
                          variant="secondary"
                          size="sm"
                          icon={Edit2}
                          onClick={() => openEditModal(job)}
                          style={{ whiteSpace: 'nowrap' }}
                        >
                          Muokkaa
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </Accordion>
          );
        })}

        {!loading && groupKeys.length === 0 && (
          <div className="ui-panel" style={{ padding: '24px', textAlign: 'center' }}>
            <Paragraph text="Ei hakuehtoja vastaavia suorituksia." />
          </div>
        )}
      </div>

      {/* Graafinen muokkaus- ja lisäysmodaali (NSG-teeman modal-luokilla) */}
      {isModalOpen && (
        <div className="modal-wrapper" onClick={() => setIsModalOpen(false)}>
          <form
            onSubmit={handleSave}
            onClick={(e) => e.stopPropagation()}
            className="modal-panel"
            style={{
              maxWidth: '580px',
              maxHeight: '90vh',
              display: 'flex',
              flexDirection: 'column'
            }}
          >
            {/* Modaalin yläpalkki */}
            <div className="modal-header flex-between">
              <h2 className="text-title">
                {formData.id ? 'Muokkaa suoritusta' : 'Lisää uusi suoritus'}
              </h2>
              <button
                type="button"
                className="btn-icon"
                onClick={() => setIsModalOpen(false)}
                aria-label="Sulje"
              >
                <X size={20} />
              </button>
            </div>

            {/* Modaalin sisältö */}
            <div
              className="modal-content"
              style={{
                overflowY: 'auto',
                display: 'flex',
                flexDirection: 'column',
                gap: '16px'
              }}
            >
              <div>
                <label className="text-label mb-2">
                  Tehtävän nimi (polku jobs/-kansiossa ilman .py)
                </label>
                <Input
                  value={formData.task_name}
                  onChange={(e) => setFormData({ ...formData, task_name: getVal(e) })}
                  placeholder="esim. corbe/daily_engine_bot"
                />
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                <div>
                  <label className="text-label mb-2">Skeema (ryhmä)</label>
                  <Select
                    value={formData.skeema}
                    options={SKEEMA_OPTIONS}
                    onChange={(e) => setFormData({ ...formData, skeema: getVal(e) })}
                  />
                </div>
                <div>
                  <label className="text-label mb-2">Suoritusjärjestys</label>
                  <Input
                    type="number"
                    value={formData.suoritus_jarjestys}
                    onChange={(e) => setFormData({ ...formData, suoritus_jarjestys: getVal(e) })}
                  />
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                <div>
                  <label className="text-label mb-2">Aikataulun pikavalinta</label>
                  <Select
                    value=""
                    options={CRON_PRESETS}
                    onChange={(e) => {
                      const val = getVal(e);
                      if (val === 'NONE') setFormData({ ...formData, cron_aikataulu: '' });
                      else if (val) setFormData({ ...formData, cron_aikataulu: val });
                    }}
                  />
                </div>
                <div>
                  <label className="text-label mb-2">Cron (UTC · tyhjä = kerran)</label>
                  <Input
                    value={formData.cron_aikataulu}
                    onChange={(e) => setFormData({ ...formData, cron_aikataulu: getVal(e) })}
                    placeholder="0 1 * * *"
                  />
                </div>
              </div>

              <Toggle
                label="Suoritus aktiivinen"
                description="Pois päältä = tila 'pysäytetty' (orkestraattori ohittaa ajon)"
                isActive={formData.status !== 'pysäytetty'}
                onToggle={() =>
                  setFormData((prev) => ({
                    ...prev,
                    status: prev.status === 'pysäytetty' ? 'odottaa' : 'pysäytetty'
                  }))
                }
              />

              {/* Parametrieditori */}
              <div
                style={{
                  borderTop: '1px solid var(--color-border-subtle)',
                  paddingTop: '16px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '12px'
                }}
              >
                <span className="text-label">Parametrit (JSON)</span>

                {Object.entries(formData.parameters).map(([key, value]) => (
                  <div
                    key={key}
                    style={{
                      padding: '12px',
                      borderRadius: '6px',
                      backgroundColor: 'var(--color-bg-clean)',
                      border: '1px solid var(--color-border-subtle)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '8px'
                    }}
                  >
                    <div className="flex-between">
                      <code className="font-mono" style={{ fontSize: '0.82rem', color: 'var(--color-text-main)', fontWeight: 600 }}>
                        {key}
                      </code>
                      <button
                        type="button"
                        className="btn-icon"
                        onClick={() => handleRemoveParam(key)}
                        style={{ color: 'var(--color-rosso)' }}
                        aria-label={`Poista ${key}`}
                      >
                        <Trash2 size={15} />
                      </button>
                    </div>

                    {Array.isArray(value) ? (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                          {value.map((tag) => (
                            <span
                              key={tag}
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '6px',
                                padding: '3px 9px',
                                borderRadius: '999px',
                                backgroundColor: 'var(--color-surface)',
                                border: '1px solid var(--color-lancia)',
                                color: 'var(--color-text-main)',
                                fontSize: '0.8rem'
                              }}
                            >
                              {tag}
                              <X
                                size={12}
                                style={{ cursor: 'pointer', color: 'var(--color-text-muted)' }}
                                onClick={() => handleRemoveTag(key, tag)}
                              />
                            </span>
                          ))}
                        </div>
                        <div className="flex-row-gap">
                          <Input
                            placeholder="Lisää uusi arvo listaan..."
                            value={tagInputs[key] || ''}
                            onChange={(e) => setTagInputs({ ...tagInputs, [key]: getVal(e) })}
                          />
                          <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            onClick={() => handleAddTag(key)}
                            style={{ whiteSpace: 'nowrap' }}
                          >
                            Lisää
                          </Button>
                        </div>
                      </div>
                    ) : typeof value === 'number' ? (
                      <Input
                        type="number"
                        value={value}
                        onChange={(e) => handleParamChange(key, Number(getVal(e)))}
                      />
                    ) : (
                      <Input
                        type="text"
                        value={String(value)}
                        onChange={(e) => handleParamChange(key, getVal(e))}
                      />
                    )}
                  </div>
                ))}

                {/* Uuden parametrin lisäys */}
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 120px auto', gap: '8px', alignItems: 'center' }}>
                  <Input
                    placeholder="Uuden parametrin nimi..."
                    value={newParamKey}
                    onChange={(e) => setNewParamKey(getVal(e))}
                  />
                  <Select
                    value={newParamType}
                    options={[
                      { value: 'string', label: 'Teksti' },
                      { value: 'number', label: 'Numero' },
                      { value: 'array', label: 'Lista' }
                    ]}
                    onChange={(e) => setNewParamType(getVal(e))}
                  />
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    icon={Plus}
                    onClick={handleAddParam}
                    aria-label="Lisää parametri"
                  />
                </div>
              </div>
            </div>

            {/* Modaalin alapalkki */}
            <div className="modal-footer">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => setIsModalOpen(false)}
              >
                Peruuta
              </Button>
              <Button
                type="submit"
                variant="primary"
                size="sm"
                isLoading={saving}
                style={{ width: 'auto', whiteSpace: 'nowrap' }}
              >
                Tallenna
              </Button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}