/**
 * 数据标注质检看板 - 主应用
 * 功能：数据导入、一致性分析(Kappa)、错误分布、时长异常检测、标注员统计、报告导出
 * 参考：Label Studio 质检模块 + rlhf-annotator 统计页面
 */

// ===== 状态 =====
const state = {
  data: [],           // [{ sample_id, annotator, label, time_seconds, ground_truth }]
  annotators: [],     // 去重的标注员列表
  labels: [],         // 去重的标签列表
  samples: [],        // 去重的样本列表
  hasTime: false,
  hasGroundTruth: false,
};

const $ = id => document.getElementById(id);

function showToast(msg) {
  const t = $('toast');
  t.textContent = msg;
  t.style.display = 'block';
  clearTimeout(t._timer);
  t._timer = setTimeout(() => { t.style.display = 'none'; }, 2500);
}

// ===== 初始化 =====
document.addEventListener('DOMContentLoaded', () => {
  loadTheme();
  bindEvents();
});

function loadTheme() {
  const theme = localStorage.getItem('qc_theme') || 'light';
  document.documentElement.setAttribute('data-theme', theme);
  $('theme-toggle').textContent = theme === 'dark' ? '☀️' : '🌙';
}

function toggleTheme() {
  const current = document.documentElement.getAttribute('data-theme') || 'light';
  const next = current === 'light' ? 'dark' : 'light';
  document.documentElement.setAttribute('data-theme', next);
  localStorage.setItem('qc_theme', next);
  $('theme-toggle').textContent = next === 'dark' ? '☀️' : '🌙';
}

function bindEvents() {
  $('parse-btn').addEventListener('click', parseData);
  $('clear-input').addEventListener('click', () => {
    $('data-input').value = '';
    $('parse-status').textContent = '';
  });
  $('load-sample').addEventListener('click', loadSampleData);
  $('upload-btn').addEventListener('click', () => $('file-input').click());
  $('file-input').addEventListener('change', handleFileUpload);
  $('export-csv').addEventListener('click', () => exportReport('csv'));
  $('export-md').addEventListener('click', () => exportReport('md'));
  $('export-json').addEventListener('click', () => exportReport('json'));
  $('theme-toggle').addEventListener('click', toggleTheme);
}

// ===== 数据解析 =====
function parseData() {
  const raw = $('data-input').value.trim();
  if (!raw) {
    $('parse-status').className = 'parse-status error';
    $('parse-status').textContent = '请输入数据';
    return;
  }

  let records = [];
  try {
    if (raw.startsWith('[') || raw.startsWith('{')) {
      records = JSON.parse(raw);
      if (!Array.isArray(records)) records = [records];
    } else {
      records = parseCSV(raw);
    }
  } catch (e) {
    $('parse-status').className = 'parse-status error';
    $('parse-status').textContent = `解析失败: ${e.message}`;
    return;
  }

  // 标准化字段
  records = records.map(r => {
    if (Array.isArray(r)) {
      return {
        sample_id: String(r[0] || ''),
        annotator: String(r[1] || ''),
        label: String(r[2] || ''),
        time_seconds: r[3] ? Number(r[3]) : null,
        ground_truth: r[4] != null ? String(r[4]) : null,
      };
    }
    return {
      sample_id: String(r.sample_id ?? r.id ?? r.sample ?? ''),
      annotator: String(r.annotator ?? r.annotator_id ?? r.user ?? r.name ?? ''),
      label: String(r.label ?? r.annotation ?? r.tag ?? r.result ?? ''),
      time_seconds: r.time_seconds != null ? Number(r.time_seconds) : (r.time != null ? Number(r.time) : null),
      ground_truth: r.ground_truth != null ? String(r.ground_truth) : (r.gold ?? r.correct ?? null),
    };
  }).filter(r => r.sample_id && r.annotator && r.label);

  if (records.length === 0) {
    $('parse-status').className = 'parse-status error';
    $('parse-status').textContent = '未解析到有效数据（需要 sample_id, annotator, label）';
    return;
  }

  state.data = records;
  state.annotators = [...new Set(records.map(r => r.annotator))];
  state.labels = [...new Set(records.map(r => r.label))];
  state.samples = [...new Set(records.map(r => r.sample_id))];
  state.hasTime = records.some(r => r.time_seconds != null && !isNaN(r.time_seconds));
  state.hasGroundTruth = records.some(r => r.ground_truth != null);

  $('parse-status').className = 'parse-status success';
  $('parse-status').textContent = `✓ 解析成功：${state.samples.length} 个样本，${state.annotators.length} 名标注员，${records.length} 条标注`;

  renderAll();
  showToast(`数据加载成功：${records.length} 条标注`);
}

function parseCSV(text) {
  const lines = text.trim().split(/\r?\n/).filter(l => l.trim());
  if (lines.length === 0) return [];

  // 检测分隔符
  const firstLine = lines[0];
  const sep = firstLine.includes('\t') ? '\t' : firstLine.includes(';') ? ';' : ',';

  // 检测是否有表头
  const firstCells = splitCSVLine(firstLine, sep);
  const hasHeader = firstCells.some(c =>
    /sample|annotator|label|time|ground|gold|correct|id|user|tag|result/i.test(c)
  );

  let headers, dataLines;
  if (hasHeader) {
    headers = firstCells.map(c => c.trim().toLowerCase());
    dataLines = lines.slice(1);
  } else {
    headers = ['sample_id', 'annotator', 'label', 'time_seconds', 'ground_truth'];
    dataLines = lines;
  }

  return dataLines.map(line => {
    const cells = splitCSVLine(line, sep);
    const obj = {};
    headers.forEach((h, i) => {
      obj[h] = cells[i] ? cells[i].trim() : '';
    });
    return obj;
  });
}

function splitCSVLine(line, sep) {
  const result = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === sep && !inQuotes) {
      result.push(current);
      current = '';
    } else {
      current += ch;
    }
  }
  result.push(current);
  return result;
}

// ===== 文件上传 =====
function handleFileUpload(e) {
  const file = e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = (ev) => {
    $('data-input').value = ev.target.result;
    parseData();
  };
  reader.readAsText(file);
}

// ===== 渲染所有 =====
function renderAll() {
  renderOverview();
  renderConsistency();
  renderErrors();
  renderTimeAnalysis();
  renderAnnotatorStats();
  renderDataPreview();
  $('export-section').style.display = 'block';
}

// ===== 概览统计 =====
function renderOverview() {
  $('overview-section').style.display = 'flex';
  $('stat-samples').textContent = state.samples.length;
  $('stat-annotators').textContent = state.annotators.length;
  $('stat-labels').textContent = state.labels.length;
  $('stat-annotations').textContent = state.data.length;

  if (state.hasTime) {
    $('stat-time-box').style.display = 'block';
    const times = state.data.filter(r => r.time_seconds != null).map(r => r.time_seconds);
    const avg = times.reduce((a, b) => a + b, 0) / times.length;
    $('stat-avg-time').textContent = avg < 60 ? `${avg.toFixed(1)}s` : `${(avg / 60).toFixed(1)}min`;
  }
}

// ===== 一致性分析 =====
function renderConsistency() {
  $('consistency-section').style.display = 'block';
  const container = $('kappa-results');
  container.innerHTML = '';

  // 按样本分组：每个样本的标注列表
  const bySample = {};
  state.data.forEach(r => {
    if (!bySample[r.sample_id]) bySample[r.sample_id] = [];
    bySample[r.sample_id].push({ annotator: r.annotator, label: r.label });
  });

  // 只保留有多个标注员标注的样本
  const multiAnnotated = Object.entries(bySample).filter(([_, anns]) => anns.length >= 2);

  if (multiAnnotated.length === 0) {
    container.innerHTML = '<p class="empty-state">暂无多标注员样本，无法计算一致性。需要至少 2 名标注员标注同一样本。</p>';
    return;
  }

  // 整体一致率
  let agreeCount = 0;
  multiAnnotated.forEach(([_, anns]) => {
    const labels = anns.map(a => a.label);
    if (labels.every(l => l === labels[0])) agreeCount++;
  });
  const agreementRate = (agreeCount / multiAnnotated.length * 100).toFixed(1);

  // 计算 Fleiss' Kappa（多标注员）
  const fleissK = calculateFleissKappa(multiAnnotated.map(([_, anns]) => anns));

  // 计算 Cohen's Kappa（每对标注员）
  const pairwiseKappas = [];
  for (let i = 0; i < state.annotators.length; i++) {
    for (let j = i + 1; j < state.annotators.length; j++) {
      const a1 = state.annotators[i];
      const a2 = state.annotators[j];
      const pairs = [];
      multiAnnotated.forEach(([_, anns]) => {
        const l1 = anns.find(a => a.annotator === a1)?.label;
        const l2 = anns.find(a => a.annotator === a2)?.label;
        if (l1 != null && l2 != null) pairs.push([l1, l2]);
      });
      if (pairs.length > 0) {
        const k = calculateCohenKappa(pairs);
        pairwiseKappas.push({ a1, a2, kappa: k.value, agreement: k.agreement, count: pairs.length });
      }
    }
  }

  // 渲染概览卡片
  let html = `
    <div class="kappa-card fleiss">
      <div class="kappa-title">Fleiss' Kappa（整体一致性）</div>
      <div class="kappa-value" style="color:${kappaColor(fleissK)}">${fleissK.toFixed(3)}</div>
      <div class="kappa-interpretation" style="color:${kappaColor(fleissK)}">${kappaInterpret(fleissK)}</div>
    </div>
    <div class="kappa-card">
      <div class="kappa-title">整体一致率</div>
      <div class="kappa-value" style="color:${agreementRate >= 80 ? 'var(--success)' : agreementRate >= 60 ? 'var(--warning)' : 'var(--danger)'}">${agreementRate}%</div>
      <div class="kappa-interpretation" style="color:var(--text-secondary)">${agreeCount}/${multiAnnotated.length} 个样本完全一致</div>
    </div>
  `;

  // 渲染成对 Kappa
  if (pairwiseKappas.length > 0) {
    html += '<div style="width:100%;margin-top:8px;"><div style="font-size:13px;font-weight:600;margin-bottom:8px;">成对 Cohen\'s Kappa</div><div class="kappa-pair-grid">';
    pairwiseKappas.forEach(p => {
      html += `
        <div class="kappa-pair-item">
          <div class="pair-names">${p.a1} vs ${p.a2}</div>
          <div class="pair-value" style="color:${kappaColor(p.kappa)}">${p.kappa.toFixed(3)}</div>
          <div class="pair-label" style="color:${kappaColor(p.kappa)}">${kappaInterpret(p.kappa)} · ${p.count}样本</div>
        </div>
      `;
    });
    html += '</div></div>';
  }

  container.innerHTML = html;
}

// ===== Kappa 计算 =====

/**
 * Cohen's Kappa for two annotators
 * @param {Array} pairs - [[label1, label2], ...]
 */
function calculateCohenKappa(pairs) {
  const n = pairs.length;
  if (n === 0) return { value: 0, agreement: 0 };

  const labels = [...new Set(pairs.flatMap(p => p))];

  // 混淆矩阵
  const matrix = {};
  labels.forEach(l1 => {
    matrix[l1] = {};
    labels.forEach(l2 => { matrix[l1][l2] = 0; });
  });

  pairs.forEach(([l1, l2]) => { matrix[l1][l2]++; });

  // 观察一致率
  let po = 0;
  labels.forEach(l => { po += matrix[l][l]; });
  po /= n;

  // 期望一致率
  let pe = 0;
  labels.forEach(l => {
    const rowSum = labels.reduce((s, l2) => s + matrix[l][l2], 0);
    const colSum = labels.reduce((s, l2) => s + matrix[l2][l], 0);
    pe += (rowSum / n) * (colSum / n);
  });

  const kappa = pe === 1 ? 1 : (po - pe) / (1 - pe);
  return { value: kappa, agreement: po };
}

/**
 * Fleiss' Kappa for multiple annotators
 * @param {Array} sampleAnnotations - [[{annotator, label}, ...], ...]
 */
function calculateFleissKappa(sampleAnnotations) {
  const N = sampleAnnotations.length;
  if (N === 0) return 0;

  const allLabels = [...new Set(sampleAnnotations.flatMap(anns => anns.map(a => a.label)))];
  const k = allLabels.length;
  if (k <= 1) return 1; // 只有一个标签，完全一致

  // 每个样本的标签分布
  let P_bar = 0;
  const p_j = {};

  allLabels.forEach(l => { p_j[l] = 0; });

  sampleAnnotations.forEach(anns => {
    const n = anns.length;
    const counts = {};
    allLabels.forEach(l => { counts[l] = 0; });
    anns.forEach(a => { counts[a.label]++; });

    // P_i = (sum(n_ij^2) - n) / (n * (n-1))
    let sumSq = 0;
    allLabels.forEach(l => {
      sumSq += counts[l] * counts[l];
      p_j[l] += counts[l];
    });
    const Pi = n > 1 ? (sumSq - n) / (n * (n - 1)) : 1;
    P_bar += Pi;
  });

  P_bar /= N;

  // P_e = sum(p_j^2)
  const totalAnnotations = sampleAnnotations.reduce((s, anns) => s + anns.length, 0);
  let P_e = 0;
  allLabels.forEach(l => {
    const pj = p_j[l] / totalAnnotations;
    P_e += pj * pj;
  });

  if (P_e === 1) return 1;
  return (P_bar - P_e) / (1 - P_e);
}

function kappaColor(k) {
  if (k < 0.20) return '#e74c3c';
  if (k < 0.40) return '#e67e22';
  if (k < 0.60) return '#f1c40f';
  if (k < 0.80) return '#2ecc71';
  return '#27ae60';
}

function kappaInterpret(k) {
  if (k < 0.20) return '极差 (Poor)';
  if (k < 0.40) return '一般 (Fair)';
  if (k < 0.60) return '中等 (Moderate)';
  if (k < 0.80) return '良好 (Substantial)';
  return '优秀 (Almost Perfect)';
}

// ===== 错误分布 =====
function renderErrors() {
  $('error-section').style.display = 'block';

  const bySample = {};
  state.data.forEach(r => {
    if (!bySample[r.sample_id]) bySample[r.sample_id] = [];
    bySample[r.sample_id].push(r);
  });

  const conflicts = [];
  const groundTruthErrors = [];

  Object.entries(bySample).forEach(([sid, anns]) => {
    if (anns.length >= 2) {
      const labels = anns.map(a => a.label);
      if (!labels.every(l => l === labels[0])) {
        conflicts.push({
          sample_id: sid,
          annotations: anns,
          labels: [...new Set(labels)],
        });
      }
    }
    if (state.hasGroundTruth) {
      anns.forEach(a => {
        if (a.ground_truth != null && a.label !== a.ground_truth) {
          groundTruthErrors.push({
            sample_id: sid,
            annotator: a.annotator,
            label: a.label,
            ground_truth: a.ground_truth,
          });
        }
      });
    }
  });

  const totalErrors = conflicts.length + groundTruthErrors.length;
  $('error-count').textContent = `${totalErrors} 处问题`;

  // 混淆矩阵（取标注最多的两人或前两人）
  let matrixHtml = '';
  if (state.annotators.length >= 2) {
    const a1 = state.annotators[0];
    const a2 = state.annotators[1];
    const pairs = [];
    Object.entries(bySample).forEach(([_, anns]) => {
      const l1 = anns.find(a => a.annotator === a1)?.label;
      const l2 = anns.find(a => a.annotator === a2)?.label;
      if (l1 != null && l2 != null) pairs.push([l1, l2]);
    });

    if (pairs.length > 0) {
      const labels = state.labels;
      const matrix = {};
      labels.forEach(l1 => {
        matrix[l1] = {};
        labels.forEach(l2 => { matrix[l1][l2] = 0; });
      });
      pairs.forEach(([l1, l2]) => { matrix[l1][l2]++; });

      matrixHtml = `<div style="font-size:13px;font-weight:600;margin-bottom:8px;">混淆矩阵：${a1}（行） vs ${a2}（列）</div>`;
      matrixHtml += '<table class="confusion-matrix"><thead><tr><th></th>';
      labels.forEach(l => { matrixHtml += `<th>${escapeHtml(l)}</th>`; });
      matrixHtml += '</tr></thead><tbody>';
      labels.forEach(l1 => {
        matrixHtml += `<tr><th>${escapeHtml(l1)}</th>`;
        labels.forEach(l2 => {
          const v = matrix[l1][l2];
          const cls = l1 === l2 ? 'diag' : (v > 0 ? 'off-diag' : 'count-0');
          matrixHtml += `<td class="${cls}">${v}</td>`;
        });
        matrixHtml += '</tr>';
      });
      matrixHtml += '</tbody></table>';
    }
  }

  if (!matrixHtml) matrixHtml = '<p class="empty-state">需要至少 2 名标注员才能生成混淆矩阵</p>';

  $('confusion-matrix-container').innerHTML = matrixHtml;

  // 错误列表
  let errorListHtml = '';
  if (conflicts.length > 0) {
    errorListHtml += '<div style="font-size:13px;font-weight:600;margin-bottom:8px;">标注冲突</div>';
    conflicts.slice(0, 20).forEach(c => {
      const annStr = c.annotations.map(a =>
        `<span class="error-tag">${escapeHtml(a.annotator)}: ${escapeHtml(a.label)}</span>`
      ).join('');
      errorListHtml += `
        <div class="error-item">
          <div class="error-sample">样本 ${escapeHtml(c.sample_id)}</div>
          <div class="error-detail">${annStr}</div>
        </div>
      `;
    });
    if (conflicts.length > 20) {
      errorListHtml += `<p class="empty-state">还有 ${conflicts.length - 20} 处冲突未显示...</p>`;
    }
  }

  if (groundTruthErrors.length > 0) {
    errorListHtml += '<div style="font-size:13px;font-weight:600;margin:12px 0 8px;">标注 vs 标准答案不一致</div>';
    groundTruthErrors.slice(0, 10).forEach(e => {
      errorListHtml += `
        <div class="error-item" style="background:#fff8e1;border-color:#ffe082;">
          <div class="error-sample" style="color:#f57f17;">样本 ${escapeHtml(e.sample_id)} - ${escapeHtml(e.annotator)}</div>
          <div class="error-detail">
            <span class="error-tag">标注: ${escapeHtml(e.label)}</span>
            <span class="error-tag">标准: ${escapeHtml(e.ground_truth)}</span>
          </div>
        </div>
      `;
    });
  }

  if (conflicts.length === 0 && groundTruthErrors.length === 0) {
    errorListHtml = '<p class="empty-state">🎉 未发现错误！所有标注完全一致。</p>';
  }

  $('error-list-container').innerHTML = errorListHtml;
}

// ===== 标注时长异常检测 =====
function renderTimeAnalysis() {
  if (!state.hasTime) {
    $('time-section').style.display = 'none';
    return;
  }

  $('time-section').style.display = 'block';

  const times = state.data
    .filter(r => r.time_seconds != null && !isNaN(r.time_seconds))
    .map(r => ({ time: r.time_seconds, sample_id: r.sample_id, annotator: r.annotator, label: r.label }))
    .sort((a, b) => a.time - b.time);

  if (times.length === 0) {
    $('time-histogram').innerHTML = '<p class="empty-state">无时长数据</p>';
    $('time-outliers').innerHTML = '';
    return;
  }

  // IQR 计算
  const values = times.map(t => t.time);
  const q1 = percentile(values, 25);
  const q3 = percentile(values, 75);
  const iqr = q3 - q1;
  const lowerBound = q1 - 1.5 * iqr;
  const upperBound = q3 + 1.5 * iqr;

  // 直方图
  const min = values[0];
  const max = values[values.length - 1];
  const range = max - min;
  const numBins = Math.min(20, Math.max(5, Math.ceil(Math.sqrt(values.length))));
  const binWidth = range / numBins;

  const bins = Array(numBins).fill(0);
  const binLabels = [];
  for (let i = 0; i < numBins; i++) {
    const lo = min + i * binWidth;
    const hi = lo + binWidth;
    binLabels.push(`${formatTime(lo)}-${formatTime(hi)}`);
  }

  values.forEach(v => {
    let binIdx = Math.floor((v - min) / binWidth);
    if (binIdx >= numBins) binIdx = numBins - 1;
    bins[binIdx]++;
  });

  const maxBinCount = Math.max(...bins);

  let histHtml = '';
  bins.forEach((count, i) => {
    const height = maxBinCount > 0 ? (count / maxBinCount * 100) : 0;
    const binLo = min + i * binWidth;
    const binHi = binLo + binWidth;
    const isLowOutlier = binHi < lowerBound;
    const isHighOutlier = binLo > upperBound;
    const cls = isLowOutlier ? 'outlier-low' : isHighOutlier ? 'outlier-high' : '';
    histHtml += `
      <div class="histogram-bar ${cls}" style="height:${Math.max(height, 2)}%;">
        <span class="bar-tooltip">${binLabels[i]} | ${count}条</span>
      </div>
    `;
  });

  $('time-histogram').innerHTML = histHtml + `
    <div class="histogram-labels">
      <span>${formatTime(min)}</span>
      <span>Q1: ${formatTime(q1)} | 中位数: ${formatTime(percentile(values, 50))} | Q3: ${formatTime(q3)}</span>
      <span>${formatTime(max)}</span>
    </div>
  `;

  // 异常值列表
  const tooFast = times.filter(t => t.time < lowerBound);
  const tooSlow = times.filter(t => t.time > upperBound);

  let outlierHtml = '';
  if (tooFast.length > 0) {
    outlierHtml += `<div style="font-size:13px;font-weight:600;color:var(--danger);margin-bottom:8px;">⚠️ 标注过快（< ${formatTime(lowerBound)}）— 可能草率标注</div>`;
    tooFast.slice(0, 10).forEach(t => {
      outlierHtml += `
        <div class="outlier-item too-fast">
          <span class="outlier-icon">⚡</span>
          <div class="outlier-info">
            样本 ${escapeHtml(t.sample_id)} · ${escapeHtml(t.annotator)} · 标签: ${escapeHtml(t.label)}
          </div>
          <span class="outlier-time">${formatTime(t.time)}</span>
        </div>
      `;
    });
    if (tooFast.length > 10) outlierHtml += `<p class="empty-state">还有 ${tooFast.length - 10} 条过快记录...</p>`;
  }

  if (tooSlow.length > 0) {
    outlierHtml += `<div style="font-size:13px;font-weight:600;color:var(--warning);margin:12px 0 8px;">🐌 标注过慢（> ${formatTime(upperBound)}）— 可能存在疑虑</div>`;
    tooSlow.slice(0, 10).forEach(t => {
      outlierHtml += `
        <div class="outlier-item too-slow">
          <span class="outlier-icon">🐌</span>
          <div class="outlier-info">
            样本 ${escapeHtml(t.sample_id)} · ${escapeHtml(t.annotator)} · 标签: ${escapeHtml(t.label)}
          </div>
          <span class="outlier-time">${formatTime(t.time)}</span>
        </div>
      `;
    });
    if (tooSlow.length > 10) outlierHtml += `<p class="empty-state">还有 ${tooSlow.length - 10} 条过慢记录...</p>`;
  }

  if (tooFast.length === 0 && tooSlow.length === 0) {
    outlierHtml = '<p class="empty-state">✅ 未检测到时长异常</p>';
  }

  $('time-outliers').innerHTML = outlierHtml;
}

function percentile(sortedArr, p) {
  const idx = (p / 100) * (sortedArr.length - 1);
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  if (lo === hi) return sortedArr[lo];
  return sortedArr[lo] + (sortedArr[hi] - sortedArr[lo]) * (idx - lo);
}

function formatTime(seconds) {
  if (seconds < 60) return `${seconds.toFixed(0)}s`;
  return `${(seconds / 60).toFixed(1)}min`;
}

// ===== 标注员统计 =====
function renderAnnotatorStats() {
  $('annotator-section').style.display = 'block';

  const colors = ['#4f6df5', '#00b4a6', '#ff6b6b', '#f59e0b', '#8b5cf6', '#ec4899', '#10b981', '#6366f1'];

  const stats = state.annotators.map((ann, i) => {
    const records = state.data.filter(r => r.annotator === ann);
    const count = records.length;

    // 一致率
    const bySample = {};
    state.data.forEach(r => {
      if (!bySample[r.sample_id]) bySample[r.sample_id] = [];
      bySample[r.sample_id].push(r);
    });
    let agreeCount = 0, totalCompared = 0;
    records.forEach(r => {
      const others = bySample[r.sample_id].filter(o => o.annotator !== ann);
      if (others.length > 0) {
        totalCompared++;
        if (others.some(o => o.label === r.label)) agreeCount++;
      }
    });
    const agreementRate = totalCompared > 0 ? (agreeCount / totalCompared * 100) : null;

    // 准确率（vs ground truth）
    let accuracy = null;
    if (state.hasGroundTruth) {
      const withGT = records.filter(r => r.ground_truth != null);
      if (withGT.length > 0) {
        const correct = withGT.filter(r => r.label === r.ground_truth).length;
        accuracy = (correct / withGT.length * 100);
      }
    }

    // 平均时长
    let avgTime = null;
    if (state.hasTime) {
      const times = records.filter(r => r.time_seconds != null).map(r => r.time_seconds);
      if (times.length > 0) avgTime = times.reduce((a, b) => a + b, 0) / times.length;
    }

    return { annotator: ann, color: colors[i % colors.length], count, agreementRate, accuracy, avgTime };
  });

  let html = '<table class="qc-table"><thead><tr>';
  html += '<th>标注员</th><th>标注数</th>';
  if (state.hasTime) html += '<th>平均时长</th>';
  html += '<th>一致率</th>';
  if (state.hasGroundTruth) html += '<th>准确率</th>';
  html += '<th>评级</th>';
  html += '</tr></thead><tbody>';

  stats.forEach(s => {
    const rating = s.accuracy != null
      ? s.accuracy
      : s.agreementRate != null ? s.agreementRate : 0;
    const ratingLabel = rating >= 90 ? '优秀' : rating >= 75 ? '良好' : rating >= 60 ? '及格' : '需改进';
    const ratingClass = rating >= 90 ? 'good' : rating >= 75 ? 'good' : rating >= 60 ? 'mid' : 'bad';

    html += `<tr>
      <td><span class="annotator-dot" style="background:${s.color}"></span>${escapeHtml(s.annotator)}</td>
      <td>${s.count}</td>`;
    if (state.hasTime) html += `<td>${s.avgTime != null ? formatTime(s.avgTime) : '-'}</td>`;
    html += `<td>${s.agreementRate != null ? `<span class="score-tag ${s.agreementRate >= 80 ? 'good' : s.agreementRate >= 60 ? 'mid' : 'bad'}">${s.agreementRate.toFixed(1)}%</span>` : '-'}</td>`;
    if (state.hasGroundTruth) html += `<td>${s.accuracy != null ? `<span class="score-tag ${s.accuracy >= 80 ? 'good' : s.accuracy >= 60 ? 'mid' : 'bad'}">${s.accuracy.toFixed(1)}%</span>` : '-'}</td>`;
    html += `<td><span class="score-tag ${ratingClass}">${ratingLabel}</span></td>`;
    html += '</tr>';
  });

  html += '</tbody></table>';
  $('annotator-table-container').innerHTML = html;
}

// ===== 数据预览 =====
function renderDataPreview() {
  $('data-count').textContent = `${state.data.length} 条`;

  const bySample = {};
  state.data.forEach(r => {
    if (!bySample[r.sample_id]) bySample[r.sample_id] = [];
    bySample[r.sample_id].push(r);
  });

  const preview = state.data.slice(-20).reverse();
  let html = '<table class="data-preview-table"><thead><tr>';
  html += '<th>sample_id</th><th>annotator</th><th>label</th>';
  if (state.hasTime) html += '<th>time</th>';
  if (state.hasGroundTruth) html += '<th>ground_truth</th>';
  html += '<th>状态</th>';
  html += '</tr></thead><tbody>';

  preview.forEach(r => {
    const anns = bySample[r.sample_id] || [];
    const labels = anns.map(a => a.label);
    const isConflict = labels.length >= 2 && !labels.every(l => l === labels[0]);
    const isMatch = !isConflict && (state.hasGroundTruth ? r.label === r.ground_truth : true);
    const rowClass = isConflict ? 'conflict' : isMatch ? 'match' : '';

    html += `<tr class="${rowClass}">`;
    html += `<td>${escapeHtml(r.sample_id)}</td>`;
    html += `<td>${escapeHtml(r.annotator)}</td>`;
    html += `<td>${escapeHtml(r.label)}</td>`;
    if (state.hasTime) html += `<td>${r.time_seconds != null ? formatTime(r.time_seconds) : '-'}</td>`;
    if (state.hasGroundTruth) html += `<td>${escapeHtml(r.ground_truth || '-')}</td>`;
    html += `<td>${isConflict ? '❌ 冲突' : isMatch ? '✓ 一致' : '⚠ 错标'}</td>`;
    html += '</tr>';
  });

  html += '</tbody></table>';
  $('data-preview').innerHTML = html;
}

// ===== 导出 =====
function exportReport(format) {
  if (state.data.length === 0) return;

  const timestamp = new Date().toLocaleString('zh-CN');
  const bySample = {};
  state.data.forEach(r => {
    if (!bySample[r.sample_id]) bySample[r.sample_id] = [];
    bySample[r.sample_id].push(r);
  });

  // 统计概要
  const multiAnnotated = Object.entries(bySample).filter(([_, anns]) => anns.length >= 2);
  let agreeCount = 0;
  multiAnnotated.forEach(([_, anns]) => {
    const labels = anns.map(a => a.label);
    if (labels.every(l => l === labels[0])) agreeCount++;
  });
  const fleissK = calculateFleissKappa(multiAnnotated.map(([_, anns]) => anns));

  if (format === 'csv') {
    const headers = ['sample_id', 'annotator', 'label', 'time_seconds', 'ground_truth', 'status'];
    const rows = state.data.map(r => {
      const anns = bySample[r.sample_id] || [];
      const labels = anns.map(a => a.label);
      const isConflict = labels.length >= 2 && !labels.every(l => l === labels[0]);
      const status = isConflict ? 'conflict' : (r.ground_truth && r.label !== r.ground_truth) ? 'mismatch' : 'ok';
      return [r.sample_id, r.annotator, r.label, r.time_seconds || '', r.ground_truth || '', status];
    });
    const csv = [headers.join(','), ...rows.map(r => r.map(c => `"${String(c).replace(/"/g, '""')}"`).join(','))].join('\n');
    downloadFile(new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' }), `qc-report-${formatDate()}.csv`);
    showToast(`已导出 ${state.data.length} 条记录为 CSV`);

  } else if (format === 'md') {
    let md = `# 数据标注质检报告\n\n`;
    md += `**生成时间**：${timestamp}\n\n`;
    md += `**工具**：数据标注质检看板\n\n---\n\n`;
    md += `## 概览\n\n`;
    md += `- 标注样本数：${state.samples.length}\n`;
    md += `- 标注员数：${state.annotators.length}\n`;
    md += `- 标签类别数：${state.labels.length}\n`;
    md += `- 标注总数：${state.data.length}\n`;
    md += `- Fleiss' Kappa：${fleissK.toFixed(3)}（${kappaInterpret(fleissK)}）\n`;
    md += `- 整体一致率：${multiAnnotated.length > 0 ? (agreeCount / multiAnnotated.length * 100).toFixed(1) : 0}%\n\n`;

    md += `## 标签分布\n\n`;
    const labelCounts = {};
    state.data.forEach(r => { labelCounts[r.label] = (labelCounts[r.label] || 0) + 1; });
    md += `| 标签 | 数量 | 占比 |\n|------|------|------|\n`;
    Object.entries(labelCounts).sort((a, b) => b[1] - a[1]).forEach(([label, count]) => {
      md += `| ${label} | ${count} | ${(count / state.data.length * 100).toFixed(1)}% |\n`;
    });

    md += `\n## 标注员统计\n\n`;
    md += `| 标注员 | 标注数 |`;
    if (state.hasTime) md += ` 平均时长 |`;
    md += ` 一致率 |`;
    if (state.hasGroundTruth) md += ` 准确率 |`;
    md += `\n|--------|--------|`;
    if (state.hasTime) md += `--------|`;
    md += `--------|`;
    if (state.hasGroundTruth) md += `--------|`;
    md += `\n`;

    state.annotators.forEach(ann => {
      const records = state.data.filter(r => r.annotator === ann);
      md += `| ${ann} | ${records.length} |`;
      if (state.hasTime) {
        const times = records.filter(r => r.time_seconds != null).map(r => r.time_seconds);
        md += ` ${times.length > 0 ? formatTime(times.reduce((a, b) => a + b, 0) / times.length) : '-'} |`;
      }
      // 简化一致率
      let agree = 0, total = 0;
      records.forEach(r => {
        const others = (bySample[r.sample_id] || []).filter(o => o.annotator !== ann);
        if (others.length > 0) { total++; if (others.some(o => o.label === r.label)) agree++; }
      });
      md += ` ${total > 0 ? (agree / total * 100).toFixed(1) + '%' : '-'} |`;
      if (state.hasGroundTruth) {
        const withGT = records.filter(r => r.ground_truth != null);
        const correct = withGT.filter(r => r.label === r.ground_truth).length;
        md += ` ${withGT.length > 0 ? (correct / withGT.length * 100).toFixed(1) + '%' : '-'} |`;
      }
      md += `\n`;
    });

    md += `\n---\n\n*由数据标注质检看板自动生成*\n`;
    downloadFile(new Blob([md], { type: 'text/markdown;charset=utf-8;' }), `qc-report-${formatDate()}.md`);
    showToast('已导出 Markdown 质检报告');

  } else if (format === 'json') {
    const report = {
      generated_at: timestamp,
      tool: '数据标注质检看板',
      summary: {
        samples: state.samples.length,
        annotators: state.annotators.length,
        labels: state.labels.length,
        total_annotations: state.data.length,
        fleiss_kappa: parseFloat(fleissK.toFixed(4)),
        interpretation: kappaInterpret(fleissK),
      },
      label_distribution: (() => {
        const d = {}; state.data.forEach(r => { d[r.label] = (d[r.label] || 0) + 1; }); return d;
      })(),
      data: state.data,
    };
    downloadFile(new Blob([JSON.stringify(report, null, 2)], { type: 'application/json;charset=utf-8;' }), `qc-report-${formatDate()}.json`);
    showToast('已导出 JSON 质检报告');
  }
}

function downloadFile(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function formatDate() {
  const d = new Date();
  const pad = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}`;
}

function escapeHtml(text) {
  const div = document.createElement('div');
  div.textContent = text || '';
  return div.innerHTML;
}

// ===== 示例数据 =====
function loadSampleData() {
  const sample = `sample_id,annotator,label,time_seconds,ground_truth
s001,张三,正面,12,正面
s001,李四,正面,8,正面
s001,王五,正面,15,正面
s002,张三,负面,45,负面
s002,李四,中性,120,负面
s002,王五,负面,38,负面
s003,张三,中性,22,中性
s003,李四,中性,18,中性
s003,王五,正面,25,中性
s004,张三,正面,10,正面
s004,李四,正面,14,正面
s004,王五,正面,11,正面
s005,张三,负面,180,负面
s005,李四,负面,35,负面
s005,王五,中性,28,负面
s006,张三,中性,30,中性
s006,李四,中性,42,中性
s006,王五,中性,25,中性
s007,张三,正面,8,正面
s007,李四,正面,220,正面
s007,王五,正面,12,正面
s008,张三,负面,55,负面
s008,李四,负面,48,负面
s008,王五,负面,60,负面
s009,张三,中性,20,中性
s009,李四,正面,16,中性
s009,王五,中性,22,中性
s010,张三,正面,14,正面
s010,李四,正面,10,正面
s010,王五,正面,13,正面
s011,张三,负面,3,负面
s011,李四,负面,290,负面
s011,王五,负面,40,负面
s012,张三,中性,35,中性
s012,李四,中性,28,中性
s012,王五,正面,32,中性
s013,张三,正面,11,正面
s013,李四,正面,9,正面
s013,王五,正面,14,正面
s014,张三,负面,50,负面
s014,李四,中性,45,负面
s014,王五,负面,52,负面
s015,张三,中性,25,中性
s015,李四,中性,30,中性
s015,王五,中性,20,中性`;

  $('data-input').value = sample;
  parseData();
}
