import { useEffect, useMemo, useRef, useState } from 'react'
import L from 'leaflet'
import { MapContainer, TileLayer, GeoJSON, Marker, Popup, useMap, useMapEvents } from 'react-leaflet'
import {
  RotateCcw,
  Layers,
  Satellite,
  Clock,
  Download,
  X,
  ZoomIn,
  Activity,
  MapPin,
  Plus,
  Minus,
} from 'lucide-react'
import { useApp } from './store'
import {
  TTA_CENTER,
  TTA_INITIAL_ZOOM,
  TIME_WINDOWS,
  IVT_SCALE,
  DENSITY_SCALE,
  URGENCY_COLORS,
  loadTerritoryData,
  fetchReportsWithFallback,
  filterReportsByWindow,
  computeSpatialStats,
  getScaleColor,
} from './territoryData'

const escapeHtml = s =>
  String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')

function createArrowIcon(urgency, status) {
  const isResolved = status === 'resolved'
  const fill = isResolved ? URGENCY_COLORS.resolved : URGENCY_COLORS[urgency] || URGENCY_COLORS.medium
  const stroke = urgency === 'high' || urgency === 'critical' ? '#000741' : '#ffffff'
  const svg = `
    <svg xmlns="http://www.w3.org/2000/svg" width="32" height="36" viewBox="0 0 32 36" class="tmap-arrow-svg">
      <defs>
        <filter id="ashadow" x="-30%" y="-20%" width="160%" height="160%">
          <feDropShadow dx="0" dy="2" stdDeviation="2" flood-color="#000741" flood-opacity="0.55"/>
        </filter>
      </defs>
      <path d="M16 34.5 L4.5 16.5 L11.5 16.5 L11.5 3 L20.5 3 L20.5 16.5 L27.5 16.5 Z"
            fill="${fill}" stroke="${stroke}" stroke-width="2" stroke-linejoin="round" filter="url(#ashadow)"/>
      <circle cx="16" cy="11" r="2.6" fill="${stroke}" opacity="0.9"/>
    </svg>
  `
  return L.divIcon({
    html: svg,
    className: 'tmap-arrow-icon',
    iconSize: [32, 36],
    iconAnchor: [16, 35],
    popupAnchor: [0, -32],
  })
}

function getBoundsFromBBox(bbox) {
  const [minLon, minLat, maxLon, maxLat] = bbox
  return L.latLngBounds([minLat, minLon], [maxLat, maxLon])
}

function formatDateTime(ts, lang) {
  try {
    const locale = lang === 'ar' ? 'ar-MA' : lang === 'en' ? 'en-GB' : 'fr-FR'
    return new Intl.DateTimeFormat(locale, {
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(new Date(ts))
  } catch {
    return new Date(ts).toLocaleString()
  }
}

function MapEventsAndControl({ onZoomChange, flyCommand }) {
  const map = useMap()

  useMapEvents({
    zoomend: e => {
      onZoomChange(e.target.getZoom())
    },
  })

  useEffect(() => {
    if (!flyCommand) return
    if (flyCommand.type === 'reset') {
      map.flyTo(TTA_CENTER, TTA_INITIAL_ZOOM, { duration: 0.65 })
    } else if (flyCommand.type === 'zoomIn') {
      map.zoomIn()
    } else if (flyCommand.type === 'zoomOut') {
      map.zoomOut()
    } else if (flyCommand.type === 'bounds' && flyCommand.bounds) {
      map.flyToBounds(flyCommand.bounds, { padding: [24, 24], maxZoom: flyCommand.maxZoom || 11, duration: 0.65 })
    } else if (flyCommand.type === 'point' && flyCommand.center) {
      map.flyTo(flyCommand.center, flyCommand.zoom || 14, { duration: 0.7 })
    }
  }, [flyCommand, map])

  return null
}

/**
 * Multi-scale interactive territorial map for Tanger-Tétouan-Al Hoceïma:
 * - zoom < 10: Provincial aggregation
 * - 10 <= zoom < 13: 149 communes choropleth (Density or IVT score)
 * - zoom >= 13: Pure Esri World Imagery satellite + directional GPS arrow markers
 * Includes integrated bottom temporal slider (Aujourd'hui / Cette semaine / Ce mois-ci / Tout l'historique).
 */
export default function TerritoryMap({ h = 560, customReports = null, showHeader = true }) {
  const { theme, lang, alerts, t } = useApp()

  const [territory, setTerritory] = useState(null)
  const [loadError, setLoadError] = useState(null)
  const [apiReports, setApiReports] = useState(null)
  const [apiOnline, setApiOnline] = useState(false)

  const [zoom, setZoom] = useState(TTA_INITIAL_ZOOM)
  const [metricMode, setMetricMode] = useState('ivt') // 'ivt' | 'density'
  const [timeIndex, setTimeIndex] = useState(3) // 0: today, 1: week, 2: month, 3: all
  const [hoveredProvince, setHoveredProvince] = useState(null)
  const [hoveredCommune, setHoveredCommune] = useState(null)
  const [selectedCommune, setSelectedCommune] = useState(null)
  const [flyCommand, setFlyCommand] = useState(null)

  const zoomTier = zoom < 10 ? 'province' : zoom < 13 ? 'commune' : 'satellite'
  const activeWindow = TIME_WINDOWS[timeIndex] || TIME_WINDOWS[3]

  // Load 149 communes GeoJSON + IVT official table
  useEffect(() => {
    let alive = true
    loadTerritoryData()
      .then(data => {
        if (alive) setTerritory(data)
      })
      .catch(err => {
        if (alive) setLoadError(err.message || 'Erreur de chargement')
      })
    return () => {
      alive = false
    }
  }, [])

  // Fetch GET /reports with clean local fallback (also reacts to store alerts updates)
  useEffect(() => {
    if (customReports) return
    let alive = true
    fetchReportsWithFallback(alerts).then(({ reports, apiOnline: online }) => {
      if (!alive) return
      setApiReports(reports)
      setApiOnline(online)
    })
    return () => {
      alive = false
    }
  }, [alerts, customReports])

  const allReports = customReports || apiReports || alerts
  const filteredReports = useMemo(
    () => filterReportsByWindow(allReports, activeWindow.key),
    [allReports, activeWindow.key]
  )

  const spatialStats = useMemo(() => {
    if (!territory) return null
    return computeSpatialStats(
      territory.features,
      filteredReports,
      activeWindow.key,
      apiOnline,
      allReports.length
    )
  }, [territory, filteredReports, activeWindow.key, apiOnline, allReports.length])

  // Ref for dynamic tooltips & click handlers inside Leaflet GeoJSON without remounting 149 layers
  const liveRef = useRef({})
  liveRef.current = {
    zoomTier,
    metricMode,
    spatialStats,
    lang,
    t,
    territory,
  }

  const geoJsonCollection = useMemo(() => {
    if (!territory) return null
    return { type: 'FeatureCollection', features: territory.features }
  }, [territory])

  const polygonStyle = feature => {
    const { properties: p } = feature
    if (!spatialStats) {
      return { fillColor: '#095BAF', fillOpacity: 0.4, color: '#d6dbe8', weight: 1 }
    }

    if (zoomTier === 'province') {
      const cp = p.code_province || p.province
      const pStat = spatialStats.provinceStats.get(cp)
      const val = pStat ? (metricMode === 'ivt' ? pStat.avgIvt : pStat.density) : 0
      const fillColor = getScaleColor(val, metricMode === 'ivt' ? IVT_SCALE : DENSITY_SCALE)
      const isHovered = hoveredProvince === cp
      return {
        fillColor,
        fillOpacity: isHovered ? 0.92 : 0.76,
        color: isHovered ? '#EEDD55' : fillColor,
        weight: isHovered ? 2 : 0.8,
        opacity: isHovered ? 1 : 0.85,
      }
    }

    // zoomTier === 'commune'
    const cStat = spatialStats.communeStats.get(p.normCode)
    const val = cStat ? (metricMode === 'ivt' ? cStat.ivt : cStat.density) : 0
    const fillColor = getScaleColor(val, metricMode === 'ivt' ? IVT_SCALE : DENSITY_SCALE)
    const isSelected = selectedCommune?.code === p.normCode
    const isHovered = hoveredCommune === p.normCode
    return {
      fillColor,
      fillOpacity: isSelected ? 0.94 : isHovered ? 0.88 : 0.76,
      color: isSelected ? '#E9AD17' : isHovered ? '#EEDD55' : theme === 'dark' ? '#1b2a70' : '#ffffff',
      weight: isSelected ? 2.6 : isHovered ? 2 : 0.9,
      opacity: 1,
    }
  }

  const buildTooltipHtml = feature => {
    const { zoomTier: tier, spatialStats: stats, lang: l, t: tr } = liveRef.current
    if (!stats) return ''
    const p = feature.properties

    if (tier === 'province') {
      const cp = p.code_province || p.province
      const ps = stats.provinceStats.get(cp)
      if (!ps) return escapeHtml(p.province)
      return `
        <div class="tmap-tip">
          <div class="tmap-tip-title">${escapeHtml(ps.province)}</div>
          <div class="tmap-tip-row"><span>${escapeHtml(tr('totalReceivedLbl'))}</span><b>${ps.totalReceived.toLocaleString()}</b></div>
          <div class="tmap-tip-row"><span>${escapeHtml(tr('avgIvtLbl'))}</span><b>${ps.avgIvt.toFixed(3)}</b></div>
          <div class="tmap-tip-sub">${ps.communeCount} ${escapeHtml(tr('communesLbl'))}</div>
        </div>
      `
    }

    const cs = stats.communeStats.get(p.normCode)
    if (!cs) return escapeHtml(p.name_fr)
    const title = l === 'ar' && cs.name_ar ? `${cs.name_ar} · ${cs.name_fr}` : cs.name_fr
    return `
      <div class="tmap-tip">
        <div class="tmap-tip-title">${escapeHtml(title)}</div>
        <div class="tmap-tip-sub">${escapeHtml(cs.province)}</div>
        <div class="tmap-tip-row"><span>${escapeHtml(tr('receivedLbl'))}</span><b>${cs.received}</b></div>
        <div class="tmap-tip-row"><span>${escapeHtml(tr('expectedLbl'))}</span><b>${cs.expected}</b></div>
        <div class="tmap-tip-row"><span>${escapeHtml(tr('ivtLbl'))}</span><b>${cs.ivt.toFixed(3)}</b></div>
        <div class="tmap-tip-row"><span>${escapeHtml(tr('internetLbl'))}</span><b>${cs.internet_access}%</b></div>
        <div class="tmap-tip-row"><span>${escapeHtml(tr('precarityLbl'))}</span><b>${cs.precarity}%</b></div>
      </div>
    `
  }

  const onEachFeature = (feature, layer) => {
    layer.bindTooltip(() => buildTooltipHtml(feature), {
      sticky: true,
      direction: 'top',
      opacity: 0.98,
      className: 'tmap-leaflet-tooltip',
    })

    layer.on({
      mouseover: () => {
        const { zoomTier: tier } = liveRef.current
        const p = feature.properties
        if (tier === 'province') {
          setHoveredProvince(p.code_province || p.province)
        } else {
          setHoveredCommune(p.normCode)
        }
      },
      mouseout: () => {
        setHoveredProvince(null)
        setHoveredCommune(null)
      },
      click: () => {
        const { zoomTier: tier, spatialStats: stats, territory: terr } = liveRef.current
        const p = feature.properties
        if (tier === 'province' && terr) {
          const cp = p.code_province || p.province
          const provFeatures = terr.features.filter(f => (f.properties.code_province || f.properties.province) === cp)
          if (provFeatures.length) {
            let bounds = getBoundsFromBBox(provFeatures[0]._bbox)
            for (let i = 1; i < provFeatures.length; i++) {
              bounds = bounds.extend(getBoundsFromBBox(provFeatures[i]._bbox))
            }
            setFlyCommand({ type: 'bounds', bounds, maxZoom: 11, ts: Date.now() })
          }
        } else if (stats) {
          const cs = stats.communeStats.get(p.normCode)
          if (cs) setSelectedCommune({ ...cs, bbox: feature._bbox })
        }
      },
    })
  }

  // Keep selectedCommune synced when temporal slider changes
  const activeCommuneDetail = useMemo(() => {
    if (!selectedCommune || !spatialStats) return null
    const fresh = spatialStats.communeStats.get(selectedCommune.code)
    return fresh ? { ...fresh, bbox: selectedCommune.bbox } : null
  }, [selectedCommune, spatialStats])

  const activeScale = metricMode === 'ivt' ? IVT_SCALE : DENSITY_SCALE
  const tierLabel =
    zoomTier === 'province' ? t('tierProvince') : zoomTier === 'commune' ? t('tierCommune') : t('tierSatellite')

  const arrowMarkers = useMemo(() => {
    if (zoomTier !== 'satellite') return []
    return filteredReports.filter(r => r.lat !== null && r.lon !== null)
  }, [zoomTier, filteredReports])

  const resetView = () => {
    setSelectedCommune(null)
    setFlyCommand({ type: 'reset', ts: Date.now() })
  }

  const zoomToCommuneSatellite = commune => {
    if (!commune?.bbox) return
    const [minLon, minLat, maxLon, maxLat] = commune.bbox
    const center = [(minLat + maxLat) / 2, (minLon + maxLon) / 2]
    setSelectedCommune(null)
    setFlyCommand({ type: 'point', center, zoom: 14, ts: Date.now() })
  }

  return (
    <section className="tmap-shell card">
      {showHeader && (
        <div className="tmap-head">
          <div>
            <h2>{t('mapTitle')}</h2>
            <p className="tmap-sub">{t('mapSub')}</p>
          </div>
          <div className="tmap-head-actions">
            <span className={'tmap-api-pill ' + (apiOnline ? 'online' : 'local')}>
              <i />
              {apiOnline ? t('apiLive') : t('apiLocal')}
            </span>
            <a className="btn g sm" href="/data/ivt_table_officielle.csv" download="ivt_table_officielle.csv">
              <Download size={14} /> {t('exportCsv')}
            </a>
          </div>
        </div>
      )}

      <div className="tmap-viewport" style={{ height: h }}>
        {loadError && <div className="tmap-status err">{loadError}</div>}

        <MapContainer
          center={TTA_CENTER}
          zoom={TTA_INITIAL_ZOOM}
          minZoom={7}
          maxZoom={18}
          zoomControl={false}
          className="tmap-leaflet"
          scrollWheelZoom
        >
          <MapEventsAndControl onZoomChange={setZoom} flyCommand={flyCommand} />

          {zoomTier === 'satellite' ? (
            <TileLayer
              key="esri-satellite"
              attribution="Tiles © Esri — Esri, Maxar, Earthstar Geographics"
              url="https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"
              maxZoom={19}
            />
          ) : (
            <TileLayer
              key={`carto-${theme}`}
              attribution="© OpenStreetMap © CARTO"
              url={`https://{s}.basemaps.cartocdn.com/${theme === 'dark' ? 'dark_all' : 'light_all'}/{z}/{x}/{y}{r}.png`}
            />
          )}

          {/* Choropleth polygons only in macro views (zoom < 13); zero colored fill in satellite view */}
          {zoomTier !== 'satellite' && geoJsonCollection && spatialStats && (
            <GeoJSON
              key="tta-communes-macro"
              data={geoJsonCollection}
              style={polygonStyle}
              onEachFeature={onEachFeature}
            />
          )}

          {/* Directional GPS arrow markers in satellite street view (zoom >= 13) */}
          {zoomTier === 'satellite' &&
            arrowMarkers.map(r => (
              <Marker
                key={r.id}
                position={[r.lat, r.lon]}
                icon={createArrowIcon(r.urgency, r.status)}
              >
                <Popup className="tmap-popup">
                  <div className="tmap-pop-body">
                    <div className="tmap-pop-head">
                      <b>{r.id}</b>
                      <span className={'bd ' + r.urgency}>{t(r.urgency)}</span>
                    </div>
                    <div className="tmap-pop-cat">
                      <MapPin size={13} /> {t(r.type)} · {r.commune || 'TTA'}
                    </div>
                    <p className="tmap-pop-desc">{r.desc || '—'}</p>
                    <div className="tmap-pop-meta">
                      <span>{formatDateTime(r.created, lang)}</span>
                      <span className="tmap-pop-status">{t(r.status)}</span>
                    </div>
                  </div>
                </Popup>
              </Marker>
            ))}
        </MapContainer>

        {/* Top-left floating toolbar: active tier + metric toggle */}
        <div className="tmap-overlay-tl">
          <div className="tmap-tier-pill">
            {zoomTier === 'satellite' ? <Satellite size={15} /> : <Layers size={15} />}
            <b>{tierLabel}</b>
            <span className="tmap-zoom-tag">z{Math.round(zoom)}</span>
            <span className="tmap-count-tag">
              {filteredReports.length} {t('reportsVisible')}
            </span>
          </div>

          {zoomTier !== 'satellite' && (
            <div className="seg tmap-metric-seg" role="group" aria-label="Metric">
              <button
                type="button"
                className={metricMode === 'density' ? 'on' : ''}
                onClick={() => setMetricMode('density')}
              >
                {t('metricDensity')}
              </button>
              <button
                type="button"
                className={metricMode === 'ivt' ? 'on' : ''}
                onClick={() => setMetricMode('ivt')}
              >
                {t('metricIvt')}
              </button>
            </div>
          )}
        </div>

        {/* Top-right floating zoom & reset controls */}
        <div className="tmap-overlay-tr">
          <div className="tmap-zoom-btns">
            <button
              type="button"
              className="tmap-ctrl-btn"
              onClick={() => setFlyCommand({ type: 'zoomIn', ts: Date.now() })}
              aria-label="Zoom in"
            >
              <Plus size={15} />
            </button>
            <button
              type="button"
              className="tmap-ctrl-btn"
              onClick={() => setFlyCommand({ type: 'zoomOut', ts: Date.now() })}
              aria-label="Zoom out"
            >
              <Minus size={15} />
            </button>
          </div>
          <button type="button" className="btn sm tmap-reset-btn" onClick={resetView} title={t('resetView')}>
            <RotateCcw size={14} /> <span>{t('resetView')}</span>
          </button>
        </div>

        {/* Selected Commune Detail Card (Palier 2 click) */}
        {zoomTier === 'commune' && activeCommuneDetail && (
          <div className="tmap-detail-card card">
            <div className="tmap-detail-head">
              <div>
                <h3>
                  {lang === 'ar' && activeCommuneDetail.name_ar
                    ? activeCommuneDetail.name_ar
                    : activeCommuneDetail.name_fr}
                </h3>
                <small>{activeCommuneDetail.province} · {activeCommuneDetail.code}</small>
              </div>
              <button
                type="button"
                className="icon-btn tmap-close-btn"
                aria-label="Close"
                onClick={() => setSelectedCommune(null)}
              >
                <X size={15} />
              </button>
            </div>
            <div className="tmap-detail-grid">
              <div>
                <span>{t('receivedLbl')}</span>
                <b>{activeCommuneDetail.received}</b>
              </div>
              <div>
                <span>{t('expectedLbl')}</span>
                <b>{activeCommuneDetail.expected}</b>
              </div>
              <div>
                <span>{t('ivtLbl')}</span>
                <b>{activeCommuneDetail.ivt.toFixed(3)}</b>
              </div>
              <div>
                <span>{t('internetLbl')}</span>
                <b>{activeCommuneDetail.internet_access}%</b>
              </div>
              <div>
                <span>{t('precarityLbl')}</span>
                <b>{activeCommuneDetail.precarity}%</b>
              </div>
            </div>
            <button
              type="button"
              className="btn sm y wide"
              onClick={() => zoomToCommuneSatellite(activeCommuneDetail)}
            >
              <ZoomIn size={14} /> {t('zoomSatellite')}
            </button>
          </div>
        )}

        {/* Compact Legend */}
        <div className="tmap-legend card">
          <div className="tmap-legend-title">
            <Activity size={13} />
            <span>
              {t('legendTitle')} ·{' '}
              {zoomTier === 'satellite'
                ? t('legendArrows')
                : metricMode === 'ivt'
                  ? t('metricIvt')
                  : t('metricDensity')}
            </span>
          </div>

          {zoomTier === 'satellite' ? (
            <div className="tmap-legend-list">
              {[
                ['critical', t('critical')],
                ['high', t('high')],
                ['medium', t('medium')],
                ['low', t('low')],
                ['resolved', t('resolved')],
              ].map(([k, lbl]) => (
                <div key={k} className="tmap-legend-item">
                  <span className="tmap-arrow-swatch" style={{ borderTopColor: URGENCY_COLORS[k] }} />
                  <span>{lbl}</span>
                </div>
              ))}
            </div>
          ) : (
            <>
              <div className="tmap-legend-list">
                {activeScale.map(s => (
                  <div key={s.labelKey} className="tmap-legend-item">
                    <i style={{ background: s.color }} />
                    <span>{t(s.labelKey)}</span>
                    <small>{s.range}</small>
                  </div>
                ))}
              </div>
              <small className="tmap-zoom-hint">{t('zoomHintMacro')}</small>
            </>
          )}
        </div>
      </div>

      {/* Integrated Bottom Temporal Cursor */}
      <div className="tmap-timebar">
        <div className="tmap-time-label">
          <Clock size={16} />
          <span>{t(activeWindow.labelKey)}</span>
        </div>
        <div className="tmap-slider-wrap">
          <input
            type="range"
            min={0}
            max={TIME_WINDOWS.length - 1}
            step={1}
            value={timeIndex}
            onChange={e => setTimeIndex(Number(e.target.value))}
            className="tmap-slider"
            aria-label={t(activeWindow.labelKey)}
          />
          <div className="tmap-time-steps">
            {TIME_WINDOWS.map((w, idx) => (
              <button
                key={w.key}
                type="button"
                className={idx === timeIndex ? 'on' : ''}
                onClick={() => setTimeIndex(idx)}
              >
                {t(w.labelKey)}
              </button>
            ))}
          </div>
        </div>
      </div>
    </section>
  )
}
