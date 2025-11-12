let dropZone;
let fileInput;
let errorBanner;
let statsSection;
let detailsSection;
let sessionTableContainer;

function initialiseUI() {
  dropZone = document.getElementById('drop-zone');
  fileInput = document.getElementById('file-input');
  errorBanner = document.getElementById('error');
  statsSection = document.getElementById('stats');
  detailsSection = document.getElementById('details');
  sessionTableContainer = document.getElementById('session-table-container');

  if (!dropZone || !fileInput || !errorBanner || !statsSection || !detailsSection || !sessionTableContainer) {
    console.error('Cubing Stats Explorer: required elements are missing from the page.');
    return;
  }

  dropZone.addEventListener('click', () => fileInput.click());
  dropZone.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      fileInput.click();
    }
  });

  ['dragenter', 'dragover'].forEach((eventName) => {
    dropZone.addEventListener(eventName, (event) => {
      event.preventDefault();
      if (event.dataTransfer) {
        event.dataTransfer.dropEffect = 'copy';
      }
      dropZone.classList.add('dragover');
    });
  });

  dropZone.addEventListener('dragleave', () => {
    dropZone.classList.remove('dragover');
  });

  dropZone.addEventListener('drop', (event) => {
    event.preventDefault();
    dropZone.classList.remove('dragover');
    const files = Array.from(event.dataTransfer?.files ?? []);
    if (files.length) {
      handleFile(files[0]);
    }
  });

  fileInput.addEventListener('change', (event) => {
    const files = Array.from(event.target?.files ?? []);
    if (files.length) {
      handleFile(files[0]);
    }
  });
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initialiseUI);
} else {
  initialiseUI();
}

function handleFile(file) {
  clearError();
  if (!file) {
    return;
  }

  if (!file.name.toLowerCase().endsWith('.json')) {
    showError('Please select a JSON file.');
    return;
  }

  const reader = new FileReader();
  reader.onload = () => {
    try {
      const text = reader.result;
      const rawData = JSON.parse(text);
      const parsed = parseDataset(rawData);
      renderResults(parsed, file.name);
    } catch (error) {
      console.error(error);
      showError('We could not read that file. Please make sure it is a valid JSON export.');
    }
  };
  reader.onerror = () => {
    showError('An error occurred while reading the file. Please try again.');
  };
  reader.readAsText(file);
}

function parseDataset(raw) {
  const sessionNameMap = parseMaybeJson(raw?.properties?.sessionName);
  const sessionDataMap = parseMaybeJson(raw?.properties?.sessionData);

  const sessionEntries = Object.entries(raw)
    .filter(([key, value]) => key.startsWith('session') && Array.isArray(value));

  const sessions = [];
  let totalSolves = 0;
  let validSolves = 0;
  let dnfCount = 0;
  let sumOfTimes = 0;
  let fastestSolve = null;
  let longestSession = null;
  let bestAo5 = null;

  for (const [sessionKey, solves] of sessionEntries) {
    const sessionId = sessionKey.replace('session', '');
    const sessionName = sessionDataMap?.[sessionId]?.name ?? sessionNameMap?.[sessionId] ?? `Session ${sessionId}`;

    const parsedSolves = solves.map((solve, index) => {
      const parsed = parseSolveEntry(solve);
      parsed.sessionName = sessionName;
      parsed.sessionKey = sessionKey;
      parsed.index = index;
      return parsed;
    });

    const validTimes = parsedSolves.filter((solve) => !solve.isDNF);
    const sessionValidCount = validTimes.length;
    const sessionTotal = parsedSolves.length;
    totalSolves += sessionTotal;
    validSolves += sessionValidCount;
    dnfCount += sessionTotal - sessionValidCount;

    for (const solve of validTimes) {
      sumOfTimes += solve.timeSeconds;
      if (!fastestSolve || solve.timeSeconds < fastestSolve.timeSeconds) {
        fastestSolve = solve;
      }
    }

    const sessionAverage = sessionValidCount > 0 ? sum(validTimes.map((solve) => solve.timeSeconds)) / sessionValidCount : null;
    const sessionBest = validTimes.length ? Math.min(...validTimes.map((solve) => solve.timeSeconds)) : null;
    const lastTimestamp = parsedSolves.reduce((acc, solve) => {
      if (!solve.timestamp) return acc;
      return acc ? Math.max(acc, solve.timestamp) : solve.timestamp;
    }, null);

    const sessionSummary = {
      id: sessionId,
      key: sessionKey,
      name: sessionName,
      totalSolves: sessionTotal,
      validSolves: sessionValidCount,
      average: sessionAverage,
      bestSingle: sessionBest,
      lastTimestamp,
    };

    sessions.push(sessionSummary);

    if (!longestSession || sessionTotal > longestSession.totalSolves) {
      longestSession = { ...sessionSummary };
    }

    const sessionAo5 = findBestAo5(parsedSolves);
    if (sessionAo5 && (!bestAo5 || sessionAo5.value < bestAo5.value)) {
      bestAo5 = { ...sessionAo5, sessionName };
    }
  }

  const overallAverage = validSolves > 0 ? sumOfTimes / validSolves : null;

  return {
    sessions,
    totals: {
      totalSolves,
      validSolves,
      dnfCount,
      overallAverage,
      fastestSolve,
      longestSession,
      bestAo5,
    },
  };
}

function parseMaybeJson(value) {
  if (!value) return null;
  if (typeof value === 'object') return value;
  if (typeof value === 'string') {
    try {
      return JSON.parse(value);
    } catch (error) {
      console.warn('Unable to parse embedded JSON:', error);
    }
  }
  return null;
}

function parseSolveEntry(solve) {
  const fallback = {
    timeSeconds: null,
    isDNF: true,
    penalty: null,
    scramble: '',
    comment: '',
    timestamp: null,
  };

  if (!Array.isArray(solve) || solve.length === 0) {
    return fallback;
  }

  const [timeInfo, scramble = '', comment = '', timestamp = null] = solve;
  let penalty = 0;
  let rawTime = null;

  if (Array.isArray(timeInfo)) {
    penalty = Number(timeInfo[0]) || 0;
    rawTime = typeof timeInfo[1] === 'string' ? parseFloat(timeInfo[1]) : timeInfo[1];
  } else if (typeof timeInfo === 'number' || typeof timeInfo === 'string') {
    rawTime = typeof timeInfo === 'string' ? parseFloat(timeInfo) : timeInfo;
  }

  if (!Number.isFinite(rawTime) || rawTime < 0) {
    return {
      ...fallback,
      penalty,
      scramble,
      comment,
      timestamp: normaliseTimestamp(timestamp),
    };
  }

  let timeSeconds = rawTime / 1000;

  if (penalty === 2) {
    return {
      ...fallback,
      penalty,
      scramble,
      comment,
      timestamp: normaliseTimestamp(timestamp),
    };
  }

  if (penalty === 1) {
    timeSeconds += 2;
  }

  return {
    timeSeconds,
    isDNF: false,
    penalty,
    scramble,
    comment,
    timestamp: normaliseTimestamp(timestamp),
  };
}

function normaliseTimestamp(value) {
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
    return value > 10_000_000_000 ? value : value * 1000;
  }
  return null;
}

function findBestAo5(solves) {
  if (!Array.isArray(solves) || solves.length < 5) {
    return null;
  }

  let best = null;

  for (let start = 0; start <= solves.length - 5; start += 1) {
    const window = solves.slice(start, start + 5);
    if (window.some((solve) => solve.isDNF)) {
      continue;
    }

    const times = window.map((solve) => solve.timeSeconds);
    const ao5 = computeAverageOfFive(times);
    if (ao5 === null) {
      continue;
    }

    if (!best || ao5 < best.value) {
      best = {
        value: ao5,
        startIndex: start + 1,
        endIndex: start + 5,
        solves: window,
      };
    }
  }

  return best;
}

function computeAverageOfFive(times) {
  if (times.length !== 5) return null;
  const sorted = [...times].sort((a, b) => a - b);
  const trimmed = sorted.slice(1, 4);
  if (trimmed.length !== 3) return null;
  const total = sum(trimmed);
  return total / trimmed.length;
}

function sum(values) {
  return values.reduce((acc, value) => acc + value, 0);
}

function renderResults(parsed, fileName) {
  if (!parsed) {
    showError('No data found in that file.');
    return;
  }

  statsSection.innerHTML = '';

  const { totals, sessions } = parsed;
  const statItems = buildStatItems(totals, fileName);
  const grid = document.createElement('div');
  grid.className = 'stat-grid';

  statItems.forEach((item) => {
    const card = document.createElement('article');
    card.className = 'stat-card';

    const title = document.createElement('h3');
    title.textContent = item.title;

    const value = document.createElement('div');
    value.className = 'value';
    value.textContent = item.value;

    card.append(title, value);

    if (item.meta) {
      const meta = document.createElement('p');
      meta.className = 'meta';
      meta.textContent = item.meta;
      card.append(meta);
    }

    grid.append(card);
  });

  statsSection.append(grid);
  statsSection.removeAttribute('aria-busy');

  renderSessionTable(sessions);
}

function buildStatItems(totals, fileName) {
  const items = [];
  const { totalSolves, validSolves, dnfCount, overallAverage, fastestSolve, longestSession, bestAo5 } = totals;

  items.push({
    title: 'Total solves',
    value: formatNumber(totalSolves),
    meta: `${formatNumber(validSolves)} valid · ${formatNumber(dnfCount)} DNF (${fileName ?? 'dataset'})`,
  });

  items.push({
    title: 'Overall average',
    value: formatTime(overallAverage),
    meta: validSolves ? `Based on ${formatNumber(validSolves)} valid solves` : 'Add valid solves to compute an average',
  });

  items.push({
    title: 'Fastest solve',
    value: formatTime(fastestSolve?.timeSeconds),
    meta: fastestSolve
      ? `${fastestSolve.sessionName} • ${formatTimestamp(fastestSolve.timestamp)}${fastestSolve.scramble ? ` • ${truncateScramble(fastestSolve.scramble)}` : ''}`
      : 'No valid solves to display',
  });

  items.push({
    title: 'Best average of 5',
    value: formatTime(bestAo5?.value),
    meta: bestAo5
      ? `${bestAo5.sessionName} • solves ${bestAo5.startIndex}–${bestAo5.endIndex}`
      : 'Need at least five consecutive valid solves',
  });

  items.push({
    title: 'Longest session',
    value: longestSession ? `${formatNumber(longestSession.totalSolves)} solves` : '–',
    meta: longestSession
      ? `${longestSession.name} • session average ${formatTime(longestSession.average)}`
      : 'Upload data to view session insights',
  });

  return items;
}

function renderSessionTable(sessions) {
  if (!sessions?.length) {
    detailsSection.hidden = true;
    sessionTableContainer.innerHTML = '';
    return;
  }

  const sorted = [...sessions].sort((a, b) => b.totalSolves - a.totalSolves);

  const table = document.createElement('table');
  const thead = document.createElement('thead');
  const headerRow = document.createElement('tr');
  ['Session', 'Solves (valid / total)', 'Average', 'Best single', 'Last activity'].forEach((label) => {
    const th = document.createElement('th');
    th.textContent = label;
    headerRow.append(th);
  });
  thead.append(headerRow);
  table.append(thead);

  const tbody = document.createElement('tbody');
  for (const session of sorted) {
    const row = document.createElement('tr');

    const nameCell = document.createElement('td');
    nameCell.textContent = session.name;
    row.append(nameCell);

    const solvesCell = document.createElement('td');
    solvesCell.textContent = `${formatNumber(session.validSolves)} / ${formatNumber(session.totalSolves)}`;
    row.append(solvesCell);

    const avgCell = document.createElement('td');
    avgCell.textContent = formatTime(session.average);
    row.append(avgCell);

    const bestCell = document.createElement('td');
    bestCell.textContent = formatTime(session.bestSingle);
    row.append(bestCell);

    const lastCell = document.createElement('td');
    lastCell.textContent = formatTimestamp(session.lastTimestamp);
    row.append(lastCell);

    tbody.append(row);
  }

  table.append(tbody);
  sessionTableContainer.innerHTML = '';
  sessionTableContainer.append(table);
  detailsSection.hidden = false;
}

function formatTime(seconds) {
  if (!Number.isFinite(seconds) || seconds <= 0) {
    return '–';
  }
  if (seconds >= 60) {
    const minutes = Math.floor(seconds / 60);
    const remainder = seconds - minutes * 60;
    return `${minutes}:${remainder.toFixed(2).padStart(5, '0')}`;
  }
  return seconds.toFixed(2);
}

function formatNumber(value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return '0';
  }
  return new Intl.NumberFormat().format(value);
}

function formatTimestamp(timestamp) {
  if (!timestamp) {
    return 'Unknown date';
  }
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) {
    return 'Unknown date';
  }
  return date.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

function truncateScramble(scramble, maxLength = 55) {
  if (typeof scramble !== 'string') {
    return '';
  }
  if (scramble.length <= maxLength) {
    return scramble;
  }
  return `${scramble.slice(0, maxLength - 1)}…`;
}

function showError(message) {
  errorBanner.textContent = message;
  errorBanner.hidden = false;
}

function clearError() {
  errorBanner.textContent = '';
  errorBanner.hidden = true;
}
