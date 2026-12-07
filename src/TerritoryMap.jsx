import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import L from 'leaflet'
import { MapContainer, TileLayer, GeoJSON, Marker, Popup, Pane, useMap, useMapEvents } from 'react-leaflet'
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

function getZoomBlend(zoom) {
  if (zoom <= 11.5) return { satOpacity: 0, polyFillOpacity: 0.62 }
  if (zoom === 12) return { satOpacity: 0.35, polyFillOpacity: 0.3 }
  if (zoom < 12.5) {
    const t = (zoom - 11.5) / 1.0
    return {
      satOpacity: Number((t * 0.7).toFixed(2)),
      polyFillOpacity: Number((0.62 - t * 0.42).toFixed(2)),
    }
  }
  if (zoom < 13) {
    const t = (zoom - 12.5) / 0.5
    return {
      satOpacity: Number((0.7 + t * 0.3).toFixed(2)),
      polyFillOpacity: Number((0.2 * (1 - t)).toFixed(2)),
    }
  }
  return { satOpacity: 1.0, polyFillOpacity: 0 }
}

function createArrowIcon(urgency, status) {
  const isResolved = status === 'resolved'
  const fill = isResolved ? URGENCY_COLORS.resolved : URGENCY_COLORS[urgency] || URGENCY_COLORS.medium
  const stroke = '#ffffff'
  const svg = `
    <svg xmlns="http://www.w3.org/2000/svg" width="34" height="38" viewBox="0 0 34 38" class="tmap-arrow-svg">
      <defs>
        <filter id="ashadow" x="-35%" y="-25%" width="170%" height="170%">
          <feDropShadow dx="0" dy="2" stdDeviation="2.4" flood-color="#000000" flood-opacity="0.72"/>
        </filter>
      </defs>
      <path d="M17 36 L4.5 17.5 L12 17.5 L12 3 L22 3 L22 17.5 L29.5 17.5 Z"
            fill="${fill}" stroke="${stroke}" stroke-width="2.2" stroke-linejoin="round" filter="url(#ashadow)"/>
      <circle cx="17" cy="11.5" r="2.6" fill="#ffffff" opacity="0.95"/>
    </svg>
  `
  return L.divIcon({
    html: svg,
    className: 'tmap-arrow-icon',
    iconSize: [34, 38],
    iconAnchor: [17, 36],
    popupAnchor: [0, -34],
  })
}

function createProvinceLabelIcon(name) {
  return L.divIcon({
    html: `<span class="tmap-prov-label">${escapeHtml(name)}</span>`,
    className: 'tmap-prov-label-wrap',
    iconSize: [0, 0],
    iconAnchor: [0, 0],
  })
}

function createCommuneLabelIcon(name) {
  return L.divIcon({
    html: `<span class="tmap-commune-label">${escapeHtml(name)}</span>`,
    className: 'tmap-commune-label-wrap',
    iconSize: [0, 0],
    iconAnchor: [0, 0],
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

  useEffect(() => {
    map.invalidateSize()
    const timer = setTimeout(() => map.invalidateSize(), 350)
    const el = map.getContainer()
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => map.invalidateSize()) : null
    if (ro && el) ro.observe(el)
    return () => {
      clearTimeout(timer)
      ro?.disconnect()
    }
  }, [map])

  useMapEvents({
    zoom: e => {
      onZoomChange(e.target.getZoom())
    },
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
      const fitZoom = map.getBoundsZoom(flyCommand.bounds, false, L.point(60, 60))
      if (fitZoom >= 10) {
        map.fitBounds(flyCommand.bounds, { padding: [30, 30], animate: true, duration: 0.6 })
      } else {
        map.flyTo(flyCommand.bounds.getCenter(), 10.2, { animate: true, duration: 0.6 })
      }
    } else if (flyCommand.type === 'point' && flyCommand.center) {
      map.flyTo(flyCommand.center, flyCommand.zoom || 14, { duration: 0.7 })
    }
  }, [flyCommand, map])

  return null
}

/**
 * Multi-scale interactive territorial map for Tanger-Tétouan-Al Hoceïma:
 * - zoom < 10: Provincial aggregation with crisp outer provincial borders
 * - 10 <= zoom < 13: 149 communes choropleth (Density or IVT score)
 * - zoom 11.5 -> 13+: Smooth opacity cross-fade from OSM basemap to Esri World Imagery + GPS arrow markers
 * Includes an animated bottom temporal cursor.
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
  const [selectedProvince, setSelectedProvince] = useState(null)
  const [selectedCommune, setSelectedCommune] = useState(null)
  const [flyCommand, setFlyCommand] = useState(null)

  const satTileRef = useRef(null)
  const communeGeoRef = useRef(null)
  const provGeoRef = useRef(null)

  const zoomTier = zoom < 10 ? 'province' : zoom < 13 ? 'commune' : 'satellite'
  const { satOpacity, polyFillOpacity } = useMemo(() => getZoomBlend(zoom), [zoom])
  const activeWindow = TIME_WINDOWS[timeIndex] || TIME_WINDOWS[3]

  // Load 149 communes GeoJSON + IVT official table + computed provincial outlines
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

  // Fetch GET /reports with clean local fallback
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

  const zoomToProvince = useCallback(
    codeProvince => {
      if (!territory) return
      const provFeatures = territory.features.filter(
        f => (f.properties.code_province || f.properties.province) === codeProvince
      )
      if (!provFeatures.length) return
      let bounds = getBoundsFromBBox(provFeatures[0]._bbox)
      for (let i = 1; i < provFeatures.length; i++) {
        bounds = bounds.extend(getBoundsFromBBox(provFeatures[i]._bbox))
      }
      setFlyCommand({ type: 'bounds', bounds, ts: Date.now() })
    },
    [territory]
  )

  // Ref for dynamic click handlers inside stable GeoJSON
  const liveRef = useRef({})
  liveRef.current = {
    zoomTier,
    metricMode,
    spatialStats,
    lang,
    t,
    territory,
    zoomToProvince,
  }

  const geoJsonCollection = useMemo(() => {
    if (!territory) return null
    return { type: 'FeatureCollection', features: territory.features }
  }, [territory])

  const provinceLabels = useMemo(() => {
    if (!territory?.provinceOutlines) return []
    return territory.provinceOutlines.features.map(f => {
      const label =
        lang === 'ar' && f.properties.province_ar ? f.properties.province_ar : f.properties.province
      return {
        code: f.properties.code_province,
        name: label,
        center: f.properties.center,
        icon: createProvinceLabelIcon(label),
      }
    })
  }, [territory, lang])

  const communeLabels = useMemo(() => {
    if (!territory?.features) return []
    return territory.features.map(f => {
      const p = f.properties
      const label = lang === 'ar' && p.name_ar ? p.name_ar : p.name_fr
      return {
        code: p.normCode,
        center: f._center,
        icon: createCommuneLabelIcon(label),
      }
    })
  }, [territory, lang])

  const polygonStyle = useCallback(
    feature => {
      const { properties: p } = feature
      if (!spatialStats) {
        return { fillColor: '#095BAF', fillOpacity: 0.4, color: '#d6dbe8', weight: 0.8 }
      }

      if (zoomTier === 'satellite') {
        return {
          fillColor: 'transparent',
          fillOpacity: 0,
          color: '#EEDD55',
          weight: 0.7,
          opacity: 0.35,
          dashArray: '4 6',
        }
      }

      if (zoomTier === 'province') {
        const cp = p.code_province || p.province
        const pStat = spatialStats.provinceStats.get(cp)
        const val = pStat ? (metricMode === 'ivt' ? pStat.avgIvt : pStat.density) : 0
        const fillColor = getScaleColor(val, metricMode === 'ivt' ? IVT_SCALE : DENSITY_SCALE)
        const isHovered = hoveredProvince === cp
        return {
          fillColor,
          fillOpacity: isHovered ? Math.min(0.85, polyFillOpacity + 0.18) : polyFillOpacity,
          color: '#1e3a8a',
          weight: 0.4,
          opacity: 0.25,
          dashArray: null,
        }
      }

      // zoomTier === 'commune' (10 <= zoom < 13, including zoom 12 cross-fade)
      const cStat = spatialStats.communeStats.get(p.normCode)
      const val = cStat ? (metricMode === 'ivt' ? cStat.ivt : cStat.density) : 0
      const fillColor = getScaleColor(val, metricMode === 'ivt' ? IVT_SCALE : DENSITY_SCALE)
      const isSelected = selectedCommune?.code === p.normCode
      const isHovered = hoveredCommune === p.normCode
      const boostOpacity = isSelected ? Math.min(0.9, polyFillOpacity + 0.22) : isHovered ? Math.min(0.85, polyFillOpacity + 0.16) : polyFillOpacity
      return {
        fillColor,
        fillOpacity: boostOpacity,
        color: isSelected ? '#E9AD17' : isHovered ? '#EEDD55' : theme === 'dark' ? '#60a5fa' : '#334155',
        weight: isSelected ? 2.4 : isHovered ? 2.0 : 1.1,
        opacity: isSelected || isHovered ? 0.95 : 0.65,
        dashArray: null,
      }
    },
    [spatialStats, zoomTier, metricMode, hoveredProvince, hoveredCommune, selectedCommune, polyFillOpacity, theme]
  )

  const provinceOutlineStyle = useCallback(
    feature => {
      const cp = feature.properties.code_province
      const isHovered = hoveredProvince === cp
      const isSelected = selectedProvince === cp
      if (zoomTier === 'satellite') {
        return {
          color: '#fbbf24',
          weight: 2,
          opacity: 0.65,
          fill: false,
        }
      }
      if (zoomTier === 'province') {
        return {
          color: isSelected ? '#f59e0b' : isHovered ? '#EEDD55' : theme === 'dark' ? '#fbbf24' : '#1e3a8a',
          weight: isSelected || isHovered ? 3.2 : 2.5,
          opacity: 0.95,
          fill: false,
        }
      }
      // Communal view (10 <= zoom < 13): bold outer provincial boundaries above thin commune lines
      return {
        color: isSelected ? '#f59e0b' : theme === 'dark' ? '#fbbf24' : '#0f172a',
        weight: isSelected ? 3.8 : 3.2,
        opacity: 0.95,
        fill: false,
      }
    },
    [hoveredProvince, selectedProvince, zoomTier, theme]
  )

  // Apply smooth style & satellite opacity updates without remounting GeoJSON or TileLayer
  useEffect(() => {
    satTileRef.current?.setOpacity(satOpacity)
  }, [satOpacity])

  useEffect(() => {
    communeGeoRef.current?.setStyle(polygonStyle)
  }, [polygonStyle])

  useEffect(() => {
    provGeoRef.current?.setStyle(provinceOutlineStyle)
  }, [provinceOutlineStyle])

  const onEachFeature = (feature, layer) => {
    layer.on({
      mouseover: () => {
        const { zoomTier: tier } = liveRef.current
        if (tier === 'satellite') return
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
        const { zoomTier: tier, spatialStats: stats, zoomToProvince: zoomProv } = liveRef.current
        if (tier === 'satellite') return
        const p = feature.properties
        if (tier === 'province') {
          const cp = p.code_province || p.province
          setSelectedProvince(cp)
          setSelectedCommune(null)
          zoomProv(cp)
        } else if (stats) {
          const cs = stats.communeStats.get(p.normCode)
          if (cs) {
            setSelectedCommune({ ...cs, bbox: feature._bbox })
            setSelectedProvince(null)
          }
        }
      },
    })
  }

  // Keep selected province/commune synced when temporal slider changes
  const activeProvinceDetail = useMemo(() => {
    if (!selectedProvince || !spatialStats) return null
    return spatialStats.provinceStats.get(selectedProvince) || null
  }, [selectedProvince, spatialStats])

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
    setSelectedProvince(null)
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

      <div className={'tmap-viewport' + (zoomTier === 'satellite' ? ' is-satellite' : '')} style={{ height: h }}>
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

          {/* Standard OpenStreetMap basemap (no API key, no watermark) */}
          <TileLayer
            attribution="© OpenStreetMap contributors"
            url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
            className="tmap-osm-tiles"
            zIndex={1}
          />

          {/* Permanently mounted Esri World Imagery layer with smooth CSS opacity cross-fade */}
          <TileLayer
            ref={satTileRef}
            attribution="Tiles © Esri — Esri, Maxar, Earthstar Geographics"
            url="https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"
            opacity={satOpacity}
            keepBuffer={4}
            maxZoom={19}
            className="tmap-sat-tiles"
            zIndex={2}
          />

          {/* Stable GeoJSON layer for 149 communes (smooth CSS color transitions via setStyle) */}
          {geoJsonCollection && spatialStats && (
            <GeoJSON
              ref={communeGeoRef}
              key="tta-communes-stable"
              data={geoJsonCollection}
              style={polygonStyle}
              onEachFeature={onEachFeature}
            />
          )}

          {/* Distinct outer administrative boundaries permanently layered above communes (non-interactive) */}
          {territory?.provinceOutlines && (
            <Pane name="province-borders-pane" style={{ zIndex: 450, pointerEvents: 'none' }}>
              <GeoJSON
                ref={provGeoRef}
                key="tta-province-outlines-stable"
                data={territory.provinceOutlines}
                style={provinceOutlineStyle}
                interactive={false}
              />
            </Pane>
          )}

          {/* Non-interactive province name labels in macro provincial view */}
          {zoomTier === 'province' &&
            provinceLabels.map(pl => (
              <Marker key={pl.code} position={pl.center} icon={pl.icon} interactive={false} />
            ))}

          {/* Non-interactive commune name labels in communal view (10 <= zoom < 13) */}
          {zoomTier === 'commune' &&
            communeLabels.map(cl => (
              <Marker key={cl.code} position={cl.center} icon={cl.icon} interactive={false} />
            ))}

          {/* Directional GPS arrow markers in satellite street view (zoom >= 13) */}
          {zoomTier === 'satellite' &&
            arrowMarkers.map(r => (
              <Marker key={r.id} position={[r.lat, r.lon]} icon={createArrowIcon(r.urgency, r.status)}>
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
            <span className="tmap-zoom-tag">z{Math.round(zoom * 10) / 10}</span>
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

        {/* Selected Province Detail Card (persists after auto-zoom into commune view until closed or commune clicked) */}
        {zoomTier !== 'satellite' && activeProvinceDetail && !activeCommuneDetail && (
          <div className="tmap-detail-card card">
            <div className="tmap-detail-head">
              <div>
                <h3>
                  {lang === 'ar' && activeProvinceDetail.province_ar
                    ? activeProvinceDetail.province_ar
                    : activeProvinceDetail.province}
                </h3>
                <small>
                  {activeProvinceDetail.code_province} · {activeProvinceDetail.communeCount} {t('communesLbl')}
                </small>
              </div>
              <button
                type="button"
                className="icon-btn tmap-close-btn"
                aria-label="Close"
                onClick={() => setSelectedProvince(null)}
              >
                <X size={15} />
              </button>
            </div>
            <div className="tmap-detail-grid">
              <div>
                <span>{t('totalReceivedLbl')}</span>
                <b>{activeProvinceDetail.totalReceived.toLocaleString()}</b>
              </div>
              <div>
                <span>{t('expectedLbl')}</span>
                <b>{Math.round(activeProvinceDetail.totalExpected).toLocaleString()}</b>
              </div>
              <div>
                <span>{t('avgIvtLbl')}</span>
                <b>{activeProvinceDetail.avgIvt.toFixed(3)}</b>
              </div>
              <div>
                <span>{t('metricDensity')}</span>
                <b>{activeProvinceDetail.density.toFixed(2)} /km²</b>
              </div>
            </div>
            <button
              type="button"
              className="btn sm y wide"
              onClick={() => zoomToProvince(activeProvinceDetail.code_province)}
            >
              <ZoomIn size={14} /> {t('zoomProvince')}
            </button>
          </div>
        )}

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
                <small>
                  {lang === 'ar' && activeCommuneDetail.province_ar
                    ? activeCommuneDetail.province_ar
                    : activeCommuneDetail.province}{' '}
                  · {activeCommuneDetail.code}
                </small>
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

      {/* Ultra-smooth Animated Bottom Temporal Timeline */}
      <div className="tmap-timebar">
        <div className="tmap-time-label">
          <Clock size={16} />
          <span>{t(activeWindow.labelKey)}</span>
        </div>
        <div className="tmap-seg-track" role="tablist" aria-label={t(activeWindow.labelKey)}>
          <span
            className="tmap-seg-thumb"
            style={{ transform: `translateX(${(lang === 'ar' ? -timeIndex : timeIndex) * 100}%)` }}
            aria-hidden="true"
          />
          {TIME_WINDOWS.map((w, idx) => (
            <button
              key={w.key}
              type="button"
              role="tab"
              aria-selected={idx === timeIndex}
              className={idx === timeIndex ? 'on' : ''}
              onClick={() => setTimeIndex(idx)}
            >
              {t(w.labelKey)}
            </button>
          ))}
        </div>
      </div>
    </section>
  )
}
