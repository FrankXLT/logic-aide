// SPDX-License-Identifier: Apache-2.0
(function (root) {
  'use strict';

  var KPA_PER_PSI = 6.89475729;
  var DEFAULT_LIMITS = {
    compiled: false,
    rpmWarn: 6800,
    rpmCrit: 7800,
    mapWarn: 210,
    mapCrit: 260,
    boostWarn: 16,
    boostCrit: 22,
    sourceLabel: 'default stock envelope'
  };
  var FRAME_CHANNELS = [
    ['RPM', 'rpm', 0],
    ['MAP / kPa', 'map_kpa', 1],
    ['Boost / psi', 'boost_psi', 2],
    ['TPS / %', 'tps_pct', 1],
    ['AFR / :1', 'afr', 2],
    ['Spark / deg', 'spark_deg_btdc', 1],
    ['PW / ms', 'pw_ms', 2],
    ['ACT / °C', 'act_c', 1],
    ['CTS / °C', 'cts_c', 1],
    ['Batt / V', 'batt_v', 2],
    ['Knock / cnt', 'knock_counts', 0]
  ];

  function _isNil(v) { return v == null || v === '' || typeof v === 'boolean' || (typeof v === 'number' && !Number.isFinite(v)); }
  function _escHtml(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function _fmtVal(v, dec) {
    if (_isNil(v)) return 'Not in Watchlist (null)';
    var n = Number(v);
    if (!Number.isFinite(n)) return String(v);
    return Math.abs(n) < 1e-12 ? (dec > 0 ? (0).toFixed(dec) : '0') : (dec != null ? n.toFixed(dec) : String(Math.round(n)));
  }
  function _exState(v, warn, crit, low) {
    return _isNil(v) ? '' : (low ? (v < crit ? 'crit' : (v < warn ? 'warn' : '')) : (v >= crit ? 'crit' : (v >= warn ? 'warn' : '')));
  }
  function _numCell(txt, isNull, escHtml) {
    var esc = escHtml || _escHtml;
    return '<td class="num' + (isNull ? ' la-cell-null' : '') + '">' + esc(txt) + '</td>';
  }
  function _tableWrap(aria, head, body, escHtml) {
    var esc = escHtml || _escHtml;
    return '<div class="va-table-wrap" role="region" aria-label="' + esc(aria) + '" tabindex="0">' +
      '<table class="booktabs"><thead><tr>' + head + '</tr></thead><tbody>' + body + '</tbody></table></div>';
  }
  function posNum(v) {
    if (v == null || typeof v === 'boolean' || v === '') return NaN;
    var n = Number(v);
    return Number.isFinite(n) && n > 0 ? n : NaN;
  }

  /**
   * Resolve compiled safety excursion thresholds for a vehicle, falling back
   * to the default stock envelope only when no compiled limits exist.
   */
  function resolveVehicleLimits(vehicles, carId, baroKpa) {
    var list = Array.isArray(vehicles) ? vehicles : [];
    var match = carId ? list.find(function (v) { return v && v.car_id === carId; }) : null;
    var lim = match && match.compiled_limits;
    var rev = posNum(lim && lim.rev_limit_rpm);
    var cut = posNum(lim && lim.overboost_fuel_cut_kpa);
    var ceil = posNum(lim && lim.max_boost_ceiling_kpa);
    if (!lim || !lim.compiled || (!Number.isFinite(rev) && !Number.isFinite(cut) && !Number.isFinite(ceil))) {
      return Object.assign({}, DEFAULT_LIMITS);
    }
    var rpmCrit = Number.isFinite(rev) ? rev : 7800;
    var rawWarn = Math.max(2000, Math.round(rpmCrit * 0.94));
    var rpmWarn = rawWarn < rpmCrit ? rawWarn : rpmCrit - 300;
    var mapCrit = Number.isFinite(cut) ? cut : (Number.isFinite(ceil) ? ceil : 260);
    var mapWarn = (Number.isFinite(ceil) && ceil < mapCrit) ? ceil : Math.round(mapCrit * 0.94 * 10) / 10;
    var baroNum = (baroKpa == null || baroKpa === '' || typeof baroKpa === 'boolean') ? NaN : Number(baroKpa);
    var baseBaro = Number.isFinite(baroNum) && baroNum > 40 ? baroNum : 101.325;
    var boostWarn = Math.round(((mapWarn - baseBaro) / KPA_PER_PSI) * 100) / 100;
    var boostCrit = Math.round(((mapCrit - baseBaro) / KPA_PER_PSI) * 100) / 100;
    return {
      compiled: true,
      rpmWarn: rpmWarn,
      rpmCrit: rpmCrit,
      mapWarn: mapWarn,
      mapCrit: mapCrit,
      boostWarn: boostWarn,
      boostCrit: boostCrit,
      sourceLabel: carId + ' compiled profile'
    };
  }

  /**
   * Build the 6-card KPI strip HTML using compiled or fallback limits.
   */
  function buildDrivesKpiHtml(st, cs, limits, helpers) {
    var h = helpers || {}, fmtVal = h.fmtVal || _fmtVal, exState = h.exState || _exState;
    var escHtml = h.escHtml || _escHtml, isNil = h.isNil || _isNil;
    var lim = limits || DEFAULT_LIMITS, s = st || {}, c = cs || null;
    var q = Number(s.quarantined_rows || 0), tot = Number(s.total_matching_rows || 0);
    var qState = q > 0 && tot > 0 && q >= Math.max(5, tot * 0.25) ? 'crit' : (q > 0 ? 'warn' : '');
    var tiles = [
      ['Peak RPM', s.peak_rpm, 0, 'rpm', c && c.peak_rpm, exState(s.peak_rpm, lim.rpmWarn, lim.rpmCrit)],
      ['Peak MAP', s.peak_map_kpa, 1, 'kPa', c && c.peak_map_kpa, exState(s.peak_map_kpa, lim.mapWarn, lim.mapCrit)],
      ['Peak Boost', s.peak_boost_psi, 2, 'psi', c && c.peak_boost_psi, exState(s.peak_boost_psi, lim.boostWarn, lim.boostCrit)],
      ['Max Knock', s.max_knock_counts, 0, isNil(s.max_knock_counts) ? '' : 'counts', c && c.max_knock_counts, exState(s.max_knock_counts, 1, 4)],
      ['Filtered Rows', q, 0, 'of ' + tot, c && c.quarantined_rows, qState],
      ['Min Batt V', s.min_batt_v, 2, isNil(s.min_batt_v) ? '' : 'V', c && c.min_batt_v, exState(s.min_batt_v, 12.2, 11.4, true)]
    ];
    return '<div class="va-kpi-strip la-sci-tiles">' + tiles.map(function (t) {
      var sub = t[4] != null && !isNil(t[4]) ? (t[3] ? t[3] + ' · ' : '') + 'Cmp ' + fmtVal(t[4], t[2]) : t[3];
      return '<div class="va-kpi-card"' + (t[5] ? ' data-state="' + t[5] + '"' : '') + '>' +
        '<div class="va-kpi-label">' + escHtml(t[0]) + '</div>' +
        '<div class="va-kpi-val">' + escHtml(fmtVal(t[1], t[2])) + '</div>' +
        '<div class="va-kpi-sub">' + escHtml(sub) + '</div></div>';
    }).join('') + '</div>';
  }

  function channelValue(row, key) {
    if (!row) return null;
    if (key === 'spark_deg_btdc') return row.spark_deg_btdc != null ? row.spark_deg_btdc : row.spark_deg;
    return row[key];
  }

  /**
   * Build Active Frame Telemetry HTML table with optional side-by-side compare column.
   */
  function buildActiveFrameTableHtml(activeIdx, row, cmpSeries, helpers) {
    var h = helpers || {}, escHtml = h.escHtml || _escHtml, isNil = h.isNil || _isNil, fmtVal = h.fmtVal || _fmtVal;
    var numCell = h.numCell || function (txt, n) { return _numCell(txt, n, escHtml); };
    var tableWrap = h.tableWrap || function (a, hd, bd) { return _tableWrap(a, hd, bd, escHtml); };
    var idx = Number.isFinite(Number(activeIdx)) ? Math.max(0, Math.round(Number(activeIdx))) : 0;
    var hasCmp = Array.isArray(cmpSeries) && cmpSeries.length > 0;
    var cmpIdx = hasCmp ? Math.min(idx, cmpSeries.length - 1) : -1;
    var cmpRow = hasCmp ? (cmpSeries[cmpIdx] || null) : null;
    var head = '<th>Channel</th><th class="num">Frame #' + idx + '</th>' + (hasCmp ? '<th class="num">Cmp #' + cmpIdx + '</th>' : '');
    var body = FRAME_CHANNELS.map(function (ch) {
      var v = channelValue(row, ch[1]);
      var cmpTd = '';
      if (hasCmp) {
        var cv = channelValue(cmpRow, ch[1]);
        cmpTd = numCell(fmtVal(cv, ch[2]), isNil(cv));
      }
      return '<tr><td><code>' + escHtml(ch[0]) + '</code></td>' + numCell(fmtVal(v, ch[2]), isNil(v)) + cmpTd + '</tr>';
    }).join('');
    return tableWrap('Active Frame Telemetry', head, body);
  }

  /**
   * Filter session lists consistently for baseline and compare dropdown controls.
   */
  function filterSessionsForControls(sessions, carId, baselineKind, compareKind) {
    var list = Array.isArray(sessions) ? sessions.filter(Boolean) : [];
    var car = carId || '', bKind = baselineKind || '', cKind = compareKind || '';
    var baseList = list.filter(function (s) {
      return (!car || s.car_id === car) && (!bKind || s.run_kind === bKind);
    });
    var cmpList = list.filter(function (s) {
      return !cKind || s.run_kind === cKind;
    });
    return { baseList: baseList, cmpList: cmpList };
  }

  /**
   * Format a positive sample rate in Hz with up to 2 decimals, trimming trailing zeros.
   */
  function formatSampleRateHz(hz) {
    var n = posNum(hz);
    if (!Number.isFinite(n)) return '';
    var rounded = Number(n.toFixed(2));
    return (rounded > 0 ? String(rounded) : String(Number(n.toPrecision(2)))) + ' Hz';
  }

  root.LogicTelemetryHelpers = {
    resolveVehicleLimits: resolveVehicleLimits,
    buildDrivesKpiHtml: buildDrivesKpiHtml,
    buildActiveFrameTableHtml: buildActiveFrameTableHtml,
    filterSessionsForControls: filterSessionsForControls,
    formatSampleRateHz: formatSampleRateHz
  };
  root.LogicAIDETelemetryHelpers = Object.assign({}, root.LogicAIDETelemetryHelpers, root.LogicTelemetryHelpers);
  if (typeof module === 'object' && module.exports) module.exports = root.LogicTelemetryHelpers;
}(typeof window !== 'undefined' ? window : globalThis));
