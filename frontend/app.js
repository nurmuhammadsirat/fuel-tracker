'use strict';

const byId = (id) => document.getElementById(id);
const carForm = byId('car-form');
const carPhotoInput = carForm.elements.photo;
const carPhotoPreview = byId('car-photo-preview');
const entryForm = byId('entry-form');
const importForm = byId('import-form');
const carDialog = byId('car-dialog');
const entryDialog = byId('entry-dialog');
const importDialog = byId('import-dialog');
const detailDialog = byId('detail-dialog');
const periodFilter = byId('period-filter');
const standardPeriods = [...periodFilter.options];
const currencyFilter = byId('currency-filter');
const vehicleSelect = byId('vehicle-select');
const defaultVehicleToggle = byId('default-vehicle');
const historySort = byId('history-sort');
const fillUpRows = byId('fill-up-rows');
const chartType = byId('chart-type');
const chart = byId('fuel-chart');
const svgNamespace = 'http://www.w3.org/2000/svg';
const defaultHistorySort = 'date:desc';
const legacyDefaultVehicleKey = 'fuel-tracker.defaultVehicle';
const fillUpFields = ['date', 'litres', 'paid', 'currency', 'distance', 'station', 'octane', 'gauge', 'discount', 'reason', 'notes'];
const currencyCodes = [
  ...new Set(['NZD', 'AUD', 'USD', 'GBP', 'EUR', 'CAD', 'JPY', 'SGD', 'ZAR',
    ...(Intl.supportedValuesOf?.('currency') ?? [])])
];
const numberFormats = new Map();
const moneyFormats = new Map();
const dateFormat = new Intl.DateTimeFormat('en-NZ', { day: 'numeric', month: 'short', year: 'numeric' });
const monthFormat = new Intl.DateTimeFormat('en-NZ', { month: 'short', year: 'numeric' });
const shortMonthFormat = new Intl.DateTimeFormat('en-NZ', { month: 'short' });

let state = { cars: [], entries: [] };
let selectedCarId;
let editingCarId;
let carDraftId;
let removeCarPhoto = false;
let formCarId;
let editingEntryId;
let entryDraftId;
let importCar;
let importDraft;
let viewedEntryId;
let saving = false;
let refreshing = false;
let saveSequence = 0;
let chartPoints = [];
let toastTimeout;

class FormError extends Error {}

function makeNode(tag, className, content) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (content !== undefined) node.textContent = content;
  return node;
}

function icon(name) {
  const svg = document.createElementNS(svgNamespace, 'svg');
  svg.classList.add('icon');
  svg.setAttribute('aria-hidden', 'true');
  const use = document.createElementNS(svgNamespace, 'use');
  use.setAttribute('href', '#i-' + name);
  svg.append(use);
  return svg;
}

function dateString(date = new Date()) {
  const pad = (value) => String(value).padStart(2, '0');
  return [date.getFullYear(), pad(date.getMonth() + 1), pad(date.getDate())].join('-');
}

function dateFromString(value) {
  return new Date(value + 'T12:00:00');
}

function formatDate(value) {
  return dateFormat.format(dateFromString(value));
}

function number(value, places = 0, trailingZeroes = false) {
  const key = places + ':' + trailingZeroes;
  if (!numberFormats.has(key)) {
    numberFormats.set(key, new Intl.NumberFormat('en-NZ', {
      maximumFractionDigits: places,
      minimumFractionDigits: trailingZeroes ? places : 0
    }));
  }
  return numberFormats.get(key).format(value);
}

function money(value, currency, price = false) {
  if (value === null) return '—';
  const key = currency + ':' + price;
  if (!moneyFormats.has(key)) {
    const format = new Intl.NumberFormat('en-NZ', { style: 'currency', currency, currencyDisplay: 'narrowSymbol' });
    const digits = format.resolvedOptions().minimumFractionDigits;
    moneyFormats.set(key, price ? new Intl.NumberFormat('en-NZ', {
      style: 'currency', currency, currencyDisplay: 'narrowSymbol',
      minimumFractionDigits: digits,
      maximumFractionDigits: Math.max(digits, 3)
    }) : format);
  }
  return moneyFormats.get(key).format(value);
}

function makeId() {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) =>
    byte.toString(16).padStart(2, '0')).join('');
}

async function prepareCarPhoto(file) {
  const image = new Image();
  const url = URL.createObjectURL(file);
  try {
    image.src = url;
    await image.decode();
    const scale = Math.min(1, 1600 / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const context = canvas.getContext('2d', { alpha: false });
    context.fillStyle = '#123427';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const photo = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.87));
    if (!photo) throw new Error('Photo encoding failed');
    return await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(photo);
    });
  } catch {
    throw new FormError('Could not use this photo. Try a JPEG, PNG, or WebP image.');
  } finally {
    URL.revokeObjectURL(url);
  }
}

function displayPhoto(image, photo) {
  const previousUrl = image.getAttribute('src');
  const url = photo instanceof Blob ? URL.createObjectURL(photo) : photo;
  if (url && url !== previousUrl) image.src = url;
  if (!url) image.removeAttribute('src');
  image.hidden = !url;
  if (previousUrl?.startsWith('blob:')) URL.revokeObjectURL(previousUrl);
}

function showCarPhotoPreview(photo) {
  byId('vehicle-photo-preview').hidden = !photo;
  displayPhoto(carPhotoPreview, photo);
}

function fillUpValues(get, defaultCurrency) {
  const text = (name) => get(name)?.trim() ?? '';
  return {
    date: text('date'), litres: Number(get('litres')), paid: Number(get('paid')),
    currency: text('currency').toUpperCase() || defaultCurrency,
    distance: text('distance') === '' ? null : Number(get('distance')),
    station: text('station'), octane: text('octane'), gauge: text('gauge'),
    discount: Number(text('discount')), reason: text('reason'), notes: text('notes')
  };
}

function* csvRows(contents) {
  const text = contents.replace(/\r\n?/g, '\n');
  // The sticky match starts at the next field and allows line breaks inside quotes.
  const field = /(?:"((?:[^"]|"")*)"|([^",\n]*))([,\n]|$)/y;
  let values = [];
  let line = 1;
  let rowLine = 1;
  let separator;
  do {
    const match = field.exec(text);
    if (!match) throw new FormError('Line ' + line + ' has an invalid quoted field.');
    const [raw, quoted, unquoted, nextSeparator] = match;
    separator = nextSeparator;
    values.push((quoted === undefined ? unquoted : quoted.replace(/""/g, '"')).trim());
    line += (raw.match(/\n/g) ?? []).length;
    if (separator !== ',') {
      if (values.length > 1 || values[0]) yield { line: rowLine, values };
      values = [];
      rowLine = line;
    }
  } while (separator === ',' || (separator === '\n' && field.lastIndex < text.length));
}

function csvEntries(contents, car) {
  const rows = csvRows(contents);
  const header = rows.next().value;
  if (!header) throw new FormError('The CSV is empty. Add a header row and at least one fill-up.');
  const columns = header.values.map((value) => value.toLowerCase());
  const unknown = columns.find((name) => !fillUpFields.includes(name));
  if (unknown !== undefined) throw new FormError('Use the column names from the CSV template. The header has an unrecognized column.');
  if (new Set(columns).size !== columns.length) throw new FormError('Use each column name only once.');
  const fields = entryForm.elements;
  const required = fillUpFields.filter((name) => fields[name].required);
  const missing = required.filter((name) => !columns.includes(name));
  if (missing.length) throw new FormError('Missing required columns for ' + missing.join(', ') + '.');

  const entries = [];
  const today = dateString();
  for (const { line, values } of rows) {
    const invalid = (message) => { throw new FormError('Line ' + line + ' ' + message); };
    if (values.length !== columns.length) invalid('must have ' + columns.length + ' columns.');
    const row = Object.fromEntries(columns.map((name, index) => [name, values[index]]));
    for (const name of required) {
      if (!row[name]) invalid('needs a value for ' + name + '.');
    }

    const date = new Date(row.date + 'T00:00:00Z');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(row.date) || row.date < '0001-01-01' || row.date > today ||
        Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== row.date) {
      invalid('needs a valid date in YYYY-MM-DD format that is today or earlier.');
    }

    for (const name of ['litres', 'paid', 'distance', 'discount']) {
      const value = row[name];
      if (!value) continue;
      const { min, max } = fields[name];
      if (!/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(value) || Number(value) < Number(min) || Number(value) > Number(max)) {
        invalid('needs a number from ' + min + ' to ' + max + ' for ' + name + '.');
      }
    }
    if ((row.litres.split('.')[1]?.length ?? 0) > 3) invalid('needs at most three decimal places for litres.');

    const entry = fillUpValues((name) => row[name], car.currency);
    if (!currencyCodes.includes(entry.currency)) invalid('needs a supported currency code such as NZD or AUD.');
    if (![...fields.gauge.options].some((option) => option.value === entry.gauge)) {
      invalid('needs a gauge value listed under CSV format.');
    }
    for (const name of ['station', 'octane', 'reason', 'notes']) {
      const limit = fields[name].maxLength;
      if (entry[name].length > limit) invalid('needs ' + name + ' to be ' + limit + ' characters or fewer.');
    }
    entries.push({ id: makeId(), ...entry });
  }
  if (!entries.length) throw new FormError('The CSV needs at least one fill-up below the header.');
  return entries;
}

async function readCsvFile(file) {
  const buffer = await file.arrayBuffer().catch(() => {
    throw new FormError('Could not read the CSV file. Choose the file again and retry.');
  });
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buffer);
  } catch {
    throw new FormError('Save the CSV in UTF-8 encoding and try again.');
  }
}

async function requestGarage(path, method = 'GET', data) {
  const headers = {};
  if (data !== undefined) headers['Content-Type'] = 'application/json';
  if (method === 'GET' && state.version) headers['If-None-Match'] = '"' + state.version + '"';
  const response = await fetch(path, {
    method, headers, body: JSON.stringify(data), cache: 'no-store',
    signal: AbortSignal.timeout(30000)
  });
  if (response.status === 304) return null;
  if (!response.ok) {
    const problem = await response.json().catch(() => null);
    if (problem?.error) throw new FormError(problem.error);
    throw new Error('Server request failed with status ' + response.status);
  }
  return response.json();
}

async function migrateDefaultVehicle(garage) {
  let id;
  try {
    id = localStorage.getItem(legacyDefaultVehicleKey);
  } catch {
    return garage;
  }
  if (!id) return garage;

  if (!garage.defaultVehicleId && garage.cars.some((car) => car.id === id)) {
    garage = await requestGarage('/api/garage/default-vehicle/' + id, 'POST');
  }
  try {
    localStorage.removeItem(legacyDefaultVehicleKey);
  } catch {
    // The server already has the garage preference.
  }
  return garage;
}

async function refreshGarage() {
  if (saving || refreshing) return;
  refreshing = true;
  const sequence = saveSequence;
  try {
    let garage = await requestGarage('/api/garage');
    if (garage && !state.version) garage = await migrateDefaultVehicle(garage);
    // An earlier read must not replace the snapshot returned by a save.
    if (sequence !== saveSequence) return;
    showError(byId('storage-error'));
    if (garage) {
      if (!state.version && garage.defaultVehicleId) {
        selectedCarId = garage.defaultVehicleId;
      }
      state = garage;
      render();
    }
  } catch {
    if (sequence === saveSequence) {
      showError(byId('storage-error'), 'Could not reach the Fuel Tracker server. Retrying automatically.');
    }
  } finally {
    refreshing = false;
  }
}

function activeCar() {
  return state.cars.find((car) => car.id === selectedCarId) ?? state.cars[0];
}

function carEntries(car) {
  return state.entries.filter((entry) => entry.carId === car.id)
    .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt);
}

function sum(entries, field) {
  return entries.reduce((total, entry) => total + entry[field], 0);
}

function distanceMetrics(litres, distance, paid) {
  return {
    consumption: distance > 0 ? litres / distance * 100 : null,
    economy: distance > 0 ? distance / litres : null,
    tripCost: distance > 0 ? paid / distance * 100 : null
  };
}

function summarize(entries) {
  const withDistance = entries.filter((entry) => entry.distance !== null);
  const distance = sum(withDistance, 'distance');
  const litres = sum(entries, 'litres');
  const litresWithDistance = sum(withDistance, 'litres');
  const paid = sum(entries, 'paid');
  const discount = sum(entries, 'discount');
  return {
    distance, litres, paid, discount, gross: paid + discount, distanceCount: withDistance.length,
    price: litres ? paid / litres : null,
    grossPrice: litres ? (paid + discount) / litres : null,
    ...distanceMetrics(litresWithDistance, distance, sum(withDistance, 'paid'))
  };
}

function setMetric(id, value, unit) {
  const field = byId(id);
  field.textContent = value;
  if (unit) field.append(' ', makeNode('span', 'metric-unit', unit));
}

function renderGarage(car) {
  byId('garage-default').hidden = !car;
  defaultVehicleToggle.checked = Boolean(car && car.id === state.defaultVehicleId);
  vehicleSelect.disabled = !car;
  if (!car) {
    vehicleSelect.replaceChildren(new Option('No vehicles yet', ''));
    return;
  }
  vehicleSelect.replaceChildren(...state.cars.map((vehicle) => {
    const label = [vehicle.name, vehicle.year, vehicle.trim].filter(Boolean).join(' · ');
    return new Option(vehicle.id === state.defaultVehicleId ? label + ' (default)' : label, vehicle.id);
  }));
  vehicleSelect.value = car.id;
}

function renderVehicle(car, entries) {
  byId('hero').classList.toggle('has-photo', Boolean(car.photo));
  displayPhoto(byId('hero-photo'), car.photo);
  byId('vehicle-name').textContent = car.name;
  const meta = byId('vehicle-meta');
  meta.textContent = [car.year, car.trim].filter(Boolean).join(' · ');
  meta.hidden = !meta.textContent;
  byId('last-fill').textContent = entries.length ? 'Last fill-up ' + formatDate(entries[0].date) : 'No fill-ups yet';
}

function updatePeriodOptions(entries) {
  const selectedPeriod = periodFilter.value;
  const years = [...new Set(entries.map((entry) => entry.date.slice(0, 4)))].sort().reverse();
  periodFilter.replaceChildren(...standardPeriods, ...years.map((year) => new Option(year, year)));
  periodFilter.value = selectedPeriod;
  if (periodFilter.selectedIndex === -1) periodFilter.value = '30';
}

function renderAnalytics(car, entries) {
  const currencies = [...new Set(entries.map((entry) => entry.currency))].sort();
  const previous = currencyFilter.value;
  currencyFilter.replaceChildren(...currencies.map((code) => new Option(code, code)));
  const currency = [previous, car.currency, currencies[0]].find((code) => currencies.includes(code)) ?? car.currency;
  currencyFilter.value = currency;
  currencyFilter.hidden = currencies.length < 2;

  const period = periodFilter.value;
  let start = '';
  let end = '';
  if (period === '30' || period === '90') {
    const date = new Date();
    end = dateString(date);
    date.setDate(date.getDate() - Number(period) + 1);
    start = dateString(date);
  } else if (period !== 'all') {
    start = period + '-01-01';
    end = period + '-12-31';
  }
  const filtered = entries.filter((entry) =>
    entry.currency === currency && (period === 'all' || (entry.date >= start && entry.date <= end))
  );
  const totals = summarize(filtered);
  setMetric('total-paid', money(totals.paid, currency));
  setMetric('total-fuel', number(totals.litres, 3), 'L');
  setMetric('total-distance', totals.distanceCount ? number(totals.distance, 1) : '—', totals.distanceCount ? 'km' : '');
  setMetric('consumption', totals.consumption === null ? '—' : number(totals.consumption, 2, true),
    totals.consumption === null ? '' : 'L/100 km');
  byId('paid-note').textContent = 'After discounts · ' + currency;
  byId('fuel-note').textContent = number(filtered.length) + (filtered.length === 1 ? ' fill-up' : ' fill-ups');
  byId('distance-note').textContent = totals.distanceCount === filtered.length && filtered.length
    ? 'Distance between fill-ups' : totals.distanceCount + ' of ' + filtered.length + ' with distance';
  byId('economy').textContent = totals.economy === null ? 'Needs distance logged' : number(totals.economy, 2) + ' km/L';
  byId('cost-caption').textContent = 'Petrol only · ' + currency;
  byId('gross-paid').textContent = money(totals.gross, currency);
  byId('discount-saved').textContent = money(totals.discount, currency);
  byId('gross-price').textContent = money(totals.grossPrice, currency, true);
  byId('avg-price').textContent = money(totals.price, currency, true);
  byId('trip-cost').textContent = money(totals.tripCost, currency);
  renderTrend(filtered, currency);
}

function renderTrend(entries, currency) {
  const type = chartType.value;
  byId('chart-caption').textContent = type === 'price'
    ? 'Monthly price after discounts · ' + currency + '/L'
    : 'Monthly consumption · L/100 km';
  const months = new Map();
  for (const entry of entries) {
    const month = entry.date.slice(0, 7);
    if (!months.has(month)) months.set(month, []);
    months.get(month).push(entry);
  }
  chartPoints = [...months].sort(([a], [b]) => a.localeCompare(b)).map(([month, values]) => {
    const date = dateFromString(month + '-01');
    return {
      date, position: date.getFullYear() * 12 + date.getMonth(), value: summarize(values)[type]
    };
  }).filter((point) => point.value !== null);

  byId('chart-wrap').hidden = !chartPoints.length;
  byId('chart-data').hidden = !chartPoints.length;
  byId('chart-empty').hidden = Boolean(chartPoints.length);
  byId('chart-empty').textContent = entries.length ? 'Add distance to see your consumption trend.' : 'No fill-ups in this period.';
  byId('monthly-values').replaceChildren(...chartPoints.map((point) => {
    const row = makeNode('div');
    const value = type === 'price' ? money(point.value, currency, true) + '/L' : number(point.value, 2) + ' L/100 km';
    row.append(makeNode('dt', '', monthFormat.format(point.date)), makeNode('dd', '', value));
    return row;
  }));
  chart.setAttribute('aria-label', byId('chart-caption').textContent + '. See Monthly values for the data.');
  drawChart();
}

function drawChart() {
  if (!chartPoints.length) return;
  const area = chart.getBoundingClientRect();
  if (!area.width || !area.height) return;
  const ratio = window.devicePixelRatio || 1;
  const width = area.width;
  const height = area.height;
  chart.width = Math.round(width * ratio);
  chart.height = Math.round(height * ratio);
  const ctx = chart.getContext('2d');
  ctx.scale(ratio, ratio);
  ctx.font = '11px system-ui, sans-serif';
  const values = chartPoints.map((point) => point.value);
  const low = Math.min(...values);
  const high = Math.max(...values);
  const rawStep = Math.max((high - low) / 3, high * .04, .05);
  const power = 10 ** Math.floor(Math.log10(rawStep));
  const step = [1, 2, 2.5, 5, 10].find((candidate) => candidate * power >= rawStep) * power;
  const min = Math.max(0, (Math.floor(low / step) - 1) * step);
  const max = (Math.ceil(high / step) + 1) * step;
  const left = Math.max(35, ctx.measureText(number(max, 2)).width + 12);
  const right = width - 20;
  const top = 11;
  const bottom = height - 27;
  const first = chartPoints[0].position;
  const last = chartPoints.at(-1).position;
  const x = (month) => last === first ? (left + right) / 2 : left + (month - first) / (last - first) * (right - left);
  const y = (value) => bottom - (value - min) / (max - min) * (bottom - top);

  ctx.textBaseline = 'middle';
  ctx.textAlign = 'right';
  ctx.fillStyle = '#52645a';
  ctx.strokeStyle = '#e6ece6';
  for (let tick = min; tick <= max + step / 2; tick += step) {
    ctx.fillText(number(tick, 2), left - 8, y(tick));
    ctx.beginPath();
    ctx.moveTo(left, y(tick));
    ctx.lineTo(right, y(tick));
    ctx.stroke();
  }

  const maxLabels = Math.max(2, Math.floor((right - left) / 61));
  const labelCount = Math.min(last - first + 1, maxLabels);
  ctx.textAlign = 'center';
  for (let index = 0; index < labelCount; index += 1) {
    const position = labelCount === 1 ? first : first + Math.round(index * (last - first) / (labelCount - 1));
    const date = new Date(Math.floor(position / 12), position % 12, 1);
    const label = last - first >= 12 ? monthFormat.format(date) : shortMonthFormat.format(date);
    const halfLabel = ctx.measureText(label).width / 2;
    const labelX = Math.max(halfLabel, Math.min(width - halfLabel, x(position)));
    ctx.fillText(label, labelX, bottom + 15);
  }

  const gradient = ctx.createLinearGradient(0, top, 0, bottom);
  gradient.addColorStop(0, '#82b99a60');
  gradient.addColorStop(1, '#eaf5e92e');
  const groups = [[]];
  for (const point of chartPoints) {
    const previous = groups.at(-1).at(-1);
    if (previous && point.position - previous.position > 1) groups.push([]);
    groups.at(-1).push(point);
  }
  for (const group of groups) {
    if (group.length < 2) continue;
    ctx.beginPath();
    ctx.moveTo(x(group[0].position), y(group[0].value));
    for (const point of group.slice(1)) ctx.lineTo(x(point.position), y(point.value));
    ctx.strokeStyle = '#367859';
    ctx.lineWidth = 2.5;
    ctx.lineJoin = 'round';
    ctx.stroke();
    ctx.lineTo(x(group.at(-1).position), bottom);
    ctx.lineTo(x(group[0].position), bottom);
    ctx.closePath();
    ctx.fillStyle = gradient;
    ctx.fill();
  }
  for (const point of chartPoints) {
    ctx.beginPath();
    ctx.arc(x(point.position), y(point.value), 3.1, 0, Math.PI * 2);
    ctx.fillStyle = '#fff';
    ctx.fill();
    ctx.lineWidth = 1.6;
    ctx.strokeStyle = '#367859';
    ctx.stroke();
  }
}

function historyTotalsByDate(entries) {
  const totalsByDate = new Map();
  const paidByCurrency = new Map();
  let totalLitres = 0;
  let totalDistance = null;

  // History supplies entries newest first. Include the whole date before saving its totals.
  for (let index = entries.length - 1; index >= 0; index -= 1) {
    const entry = entries[index];
    paidByCurrency.set(entry.currency, (paidByCurrency.get(entry.currency) ?? 0) + entry.paid);
    totalLitres += entry.litres;
    if (entry.distance !== null) totalDistance = (totalDistance ?? 0) + entry.distance;
    if (entries[index - 1]?.date === entry.date) continue;

    const { consumption, economy } = distanceMetrics(totalLitres, totalDistance, 0);
    totalsByDate.set(entry.date, {
      totalPaidByCurrency: [...paidByCurrency].sort(([a], [b]) => a.localeCompare(b)),
      totalLitres, totalDistance, totalConsumption: consumption, totalEconomy: economy
    });
  }

  return totalsByDate;
}

function sortHistory(entries, column, direction) {
  // Each currency's running payment total is nondecreasing in date order.
  const sortColumn = column === 'totalPaid' ? 'date' : column;
  if (sortColumn === 'date' && direction === 'desc') return entries;
  const order = direction === 'asc' ? 1 : -1;
  return entries.slice().sort((a, b) => {
    const left = a[sortColumn] ?? '';
    const right = b[sortColumn] ?? '';
    if (left === '') return right === '' ? 0 : 1;
    if (right === '') return -1;
    return order * (typeof left === 'string' ? left.localeCompare(right, 'en-NZ') : left - right);
  });
}

function renderHistory(car, entries, fullHistory) {
  byId('history-title').textContent = fullHistory ? car.name : 'Recent fill-ups';
  byId('history-note').textContent = number(entries.length) + (entries.length === 1 ? ' fill-up' : ' fill-ups');
  byId('history-link').hidden = fullHistory || !entries.length;
  historySort.hidden = !fullHistory;
  historySort.disabled = !entries.length;
  const [column, direction] = (fullHistory ? historySort.value : defaultHistorySort).split(':');
  const table = byId('history-table');
  byId('history-scroll').hidden = !entries.length;
  table.querySelector('[aria-sort]')?.removeAttribute('aria-sort');
  table.querySelector('[data-sort-column="' + column + '"]').setAttribute('aria-sort',
    direction === 'asc' ? 'ascending' : 'descending');
  byId('history-empty').hidden = Boolean(entries.length);
  const visibleEntries = fullHistory ? entries : entries.slice(0, 5);
  const totalsByDate = fullHistory ? historyTotalsByDate(entries) : null;
  const multipleCurrencies = fullHistory && new Set(entries.map((entry) => entry.currency)).size > 1;
  const entriesWithMetrics = visibleEntries.map((entry) => ({
    ...entry,
    ...distanceMetrics(entry.litres, entry.distance, entry.paid),
    ...totalsByDate?.get(entry.date)
  }));
  const rows = document.createDocumentFragment();
  for (const entry of sortHistory(entriesWithMetrics, column, direction)) {
    const row = makeNode('tr');
    const date = makeNode('td');
    const dateText = formatDate(entry.date);
    const currencySuffix = entry.currency !== car.currency ? ' ' + entry.currency : '';
    const paid = money(entry.paid, entry.currency) + currencySuffix;
    const button = makeNode('button', fullHistory ? 'history-date-button' : 'icon-button');
    button.type = 'button';
    button.setAttribute('aria-label', 'View fill-up on ' + dateText + ', ' + paid);
    row.append(date);
    if (!fullHistory) row.append(makeNode('td', 'station-column', entry.station || '—'));
    row.append(
      makeNode('td', '', number(entry.litres, 3) + ' L'),
      makeNode('td', 'paid-cell', paid),
      makeNode('td', 'optional-column', entry.distance === null ? '—' : number(entry.distance, 1) + ' km'),
      makeNode('td', 'optional-column calculated-cell', entry.consumption === null ? '—' : number(entry.consumption, 2))
    );
    if (fullHistory) {
      const totalPaid = makeNode('td', 'calculated-cell totals-start');
      for (const [currency, amount] of entry.totalPaidByCurrency) {
        const suffix = multipleCurrencies || currency !== car.currency ? ' ' + currency : '';
        totalPaid.append(makeNode('div', '', money(amount, currency) + suffix));
      }
      row.append(
        makeNode('td', 'calculated-cell', entry.economy === null ? '—' : number(entry.economy, 2)),
        makeNode('td', 'calculated-cell', entry.tripCost === null ? '—' : money(entry.tripCost, entry.currency) + currencySuffix),
        totalPaid,
        makeNode('td', 'calculated-cell', number(entry.totalLitres, 3) + ' L'),
        makeNode('td', 'calculated-cell', entry.totalDistance === null ? '—' : number(entry.totalDistance, 1) + ' km'),
        makeNode('td', 'calculated-cell', entry.totalConsumption === null ? '—' : number(entry.totalConsumption, 2)),
        makeNode('td', 'calculated-cell', entry.totalEconomy === null ? '—' : number(entry.totalEconomy, 2))
      );
      row.dataset.entryId = entry.id;
      button.textContent = dateText;
      date.append(button);
    } else {
      date.textContent = dateText;
      if (entry.station) date.append(makeNode('span', 'mobile-station', entry.station));
      button.dataset.entryId = entry.id;
      button.append(icon('chevron'));
      const detail = makeNode('td', 'history-detail-column');
      detail.append(button);
      row.append(detail);
    }
    rows.append(row);
  }
  fillUpRows.replaceChildren(rows);
}

function viewFromLocation() {
  return location.hash === '#history' ? 'history' : 'overview';
}

function render() {
  const car = activeCar();
  const view = viewFromLocation();
  const fullHistory = view === 'history';
  byId('main').dataset.page = view;
  document.querySelectorAll('[data-view]').forEach((link) => {
    if (link.dataset.view === view) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  });
  byId('page-title').textContent = fullHistory ? 'Fuel history' : 'Fuel dashboard';
  document.title = 'Fuel Tracker — ' + byId('page-title').textContent;
  byId('garage-empty').hidden = Boolean(car) || !state.version;
  document.querySelectorAll('[data-action="add-car"]').forEach((button) => {
    button.disabled = !state.version;
  });
  byId('fill-up-actions').hidden = !car;
  byId('dashboard').hidden = !car || fullHistory;
  byId('history').hidden = !car;
  renderGarage(car);
  if (!car) return;
  const entries = carEntries(car);
  renderVehicle(car, entries);
  if (!fullHistory) {
    updatePeriodOptions(entries);
    renderAnalytics(car, entries);
  }
  renderHistory(car, entries, fullHistory);
}

function resetHistoryView() {
  historySort.value = defaultHistorySort;
  render();
}

function selectVehicle(id) {
  if (selectedCarId !== id) currencyFilter.value = '';
  selectedCarId = id;
  try {
    localStorage.setItem('fuel-tracker.selectedVehicle', id);
  } catch {
    // The selected vehicle is a preference for this browser.
  }
  render();
}

function showError(target, message = '') {
  target.textContent = message;
  target.hidden = !message;
}

function announce(message) {
  const toast = byId('toast');
  clearTimeout(toastTimeout);
  toast.textContent = message;
  toastTimeout = setTimeout(() => { toast.textContent = ''; }, 3500);
}

function openCarForm(car) {
  if (!state.version) return;
  carForm.reset();
  editingCarId = car?.id;
  carDraftId = editingCarId ?? makeId();
  removeCarPhoto = false;
  showCarPhotoPreview(car?.photo);
  byId('car-dialog-title').textContent = car ? 'Edit vehicle' : 'Add vehicle';
  byId('car-submit').textContent = car ? 'Save vehicle' : 'Add vehicle';
  if (car) {
    for (const key of ['name', 'year', 'trim', 'currency']) carForm.elements[key].value = car[key];
  }
  showError(carForm.querySelector('.form-error'));
  carDialog.showModal();
}

function openEntryForm(entry) {
  const car = entry ? state.cars.find((vehicle) => vehicle.id === entry.carId) : activeCar();
  if (!state.version || !car) return;
  entryForm.reset();
  formCarId = car.id;
  editingEntryId = entry?.id;
  entryDraftId = editingEntryId ?? makeId();
  byId('entry-dialog-title').textContent = entry ? 'Edit fill-up' : 'Log fuel';
  byId('entry-vehicle').textContent = car.name;
  const fields = entryForm.elements;
  fields.date.value = dateString();
  fields.date.max = fields.date.value;
  fields.currency.value = car.currency;
  byId('entry-extras').open = Boolean(entry && (entry.octane || entry.gauge || entry.discount || entry.reason || entry.notes));
  if (entry) {
    for (const key of fillUpFields) {
      fields[key].value = entry[key] ?? '';
    }
  }
  const stations = [...new Set(carEntries(car).map((record) => record.station).filter(Boolean))].sort();
  byId('stations').replaceChildren(...stations.map((station) => new Option(station)));
  showError(entryForm.querySelector('.form-error'));
  entryDialog.showModal();
}

function openImportForm(car) {
  if (!state.version || !car) return;
  importForm.reset();
  importCar = car;
  importDraft = undefined;
  byId('import-vehicle').textContent = [car.name, car.year, car.trim].filter(Boolean).join(' · ');
  showError(importForm.querySelector('.form-error'));
  importDialog.showModal();
}

function showEntry(entry) {
  if (!entry) return;
  viewedEntryId = entry.id;
  byId('detail-subtitle').textContent = formatDate(entry.date) + (entry.station ? ' · ' + entry.station : '');
  const summary = summarize([entry]);
  const values = [
    ['Fuel added', number(entry.litres, 3) + ' L'],
    ['Amount paid', money(entry.paid, entry.currency) + ' ' + entry.currency],
    ['Cost before discount', money(summary.gross, entry.currency)],
    ['Price before discount', money(summary.grossPrice, entry.currency, true) + '/L'],
    ['Effective price', money(summary.price, entry.currency, true) + '/L'],
    ['Discount saved', entry.discount ? money(entry.discount, entry.currency) : ''],
    ['Discount reason', entry.reason],
    ['Distance', entry.distance === null ? '—' : number(entry.distance, 1) + ' km'],
    ['Consumption', summary.consumption === null ? '—' : number(summary.consumption, 2) + ' L/100 km'],
    ['Fuel economy', summary.economy === null ? '—' : number(summary.economy, 2) + ' km/L'],
    ['Fuel cost per 100 km', money(summary.tripCost, entry.currency)],
    ['Octane', entry.octane],
    ['Gauge before fill-up', entry.gauge],
    ['Notes', entry.notes]
  ];
  byId('detail-list').replaceChildren(...values.filter(([, value]) => value).map(([key, value]) => {
    const row = makeNode('div');
    row.append(makeNode('dt', '', key), makeNode('dd', '', value));
    return row;
  }));
  showError(byId('detail-error'));
  detailDialog.showModal();
}

async function saveGarage(save) {
  saving = true;
  saveSequence += 1;
  try {
    state = await save();
    showError(byId('storage-error'));
  } finally {
    saving = false;
  }
}

async function saveChange(save, errorTarget, dialog, errorMessage, onSuccess) {
  if (saving) return;
  const controls = [...dialog.querySelectorAll('button, input[type="file"]:enabled')];
  controls.forEach((control) => { control.disabled = true; });
  showError(errorTarget);
  try {
    await saveGarage(save);
  } catch (error) {
    showError(errorTarget, error instanceof FormError ? error.message : errorMessage);
    return;
  } finally {
    controls.forEach((control) => { control.disabled = false; });
  }
  dialog.close();
  onSuccess();
}

carPhotoInput.addEventListener('change', () => {
  const file = carPhotoInput.files[0];
  if (file) removeCarPhoto = false;
  const savedCar = state.cars.find((car) => car.id === editingCarId);
  showCarPhotoPreview(file ?? (removeCarPhoto ? undefined : savedCar?.photo));
  showError(carForm.querySelector('.form-error'));
});

carPhotoPreview.addEventListener('error', () => { carPhotoPreview.hidden = true; });

byId('remove-car-photo').addEventListener('click', () => {
  removeCarPhoto = true;
  carPhotoInput.value = '';
  showCarPhotoPreview();
  showError(carForm.querySelector('.form-error'));
  carPhotoInput.focus();
});

carDialog.addEventListener('close', () => {
  if (!carDialog.open) {
    carPhotoInput.value = '';
    showCarPhotoPreview();
  }
});

carForm.addEventListener('submit', (event) => {
  event.preventDefault();
  const data = new FormData(carForm);
  const name = data.get('name').trim();
  if (!name) {
    showError(carForm.querySelector('.form-error'), 'Enter a vehicle name.');
    carForm.elements.name.focus();
    return;
  }
  const isEdit = Boolean(editingCarId);
  const photoFile = carPhotoInput.files[0];
  const removePhoto = removeCarPhoto;
  const car = { id: carDraftId, name, year: data.get('year'), trim: data.get('trim').trim(), currency: data.get('currency') };
  saveChange(async () => {
    if (photoFile) car.photo = await prepareCarPhoto(photoFile);
    else if (removePhoto) car.photo = null;
    return isEdit
      ? requestGarage('/api/vehicles/' + car.id, 'PATCH', car)
      : requestGarage('/api/vehicles', 'POST', car);
  }, carForm.querySelector('.form-error'), carDialog, 'Could not save the vehicle. Check the server connection and try again.', () => {
    selectVehicle(car.id);
    announce(isEdit ? 'Vehicle updated.' : 'Vehicle added.');
  });
});

entryForm.addEventListener('submit', (event) => {
  event.preventDefault();
  const data = new FormData(entryForm);
  const isEdit = Boolean(editingEntryId);
  const entry = { id: entryDraftId, ...fillUpValues((name) => data.get(name)) };
  saveChange(() => isEdit
    ? requestGarage('/api/fill-ups/' + entry.id, 'PUT', entry)
    : requestGarage('/api/vehicles/' + formCarId + '/fill-ups', 'POST', { entries: [entry] }),
  entryForm.querySelector('.form-error'), entryDialog, 'Could not save the fill-up. Check the server connection and try again.', () => {
    render();
    announce(isEdit ? 'Fill-up updated.' : 'Fill-up saved.');
  });
});

importForm.elements.file.addEventListener('change', () => { importDraft = undefined; });

importForm.addEventListener('submit', (event) => {
  event.preventDefault();
  const file = importForm.elements.file.files[0];
  const car = importCar;
  let count;
  saveChange(async () => {
    // Keep the entry IDs when retrying a request whose response was lost.
    importDraft ??= csvEntries(await readCsvFile(file), car);
    count = importDraft.length;
    return requestGarage('/api/vehicles/' + car.id + '/fill-ups', 'POST', { entries: importDraft });
  }, importForm.querySelector('.form-error'), importDialog, 'Could not save the CSV. Check the server connection and try again.', () => {
    render();
    announce('Imported ' + number(count) + (count === 1 ? ' fill-up.' : ' fill-ups.'));
  });
});

vehicleSelect.addEventListener('change', () => selectVehicle(vehicleSelect.value));
defaultVehicleToggle.addEventListener('change', async () => {
  const car = activeCar();
  if (!car || saving) {
    renderGarage(car);
    return;
  }
  const makeDefault = defaultVehicleToggle.checked;
  defaultVehicleToggle.disabled = true;
  try {
    await saveGarage(() => requestGarage('/api/garage/default-vehicle/' + car.id, makeDefault ? 'PUT' : 'DELETE'));
    render();
    announce(makeDefault ? 'Default vehicle set.' : 'Default vehicle cleared.');
  } catch (error) {
    renderGarage(activeCar());
    announce(error instanceof FormError ? error.message : 'Could not update the default vehicle. Try again.');
  } finally {
    defaultVehicleToggle.disabled = false;
  }
});
fillUpRows.addEventListener('click', (event) => {
  const target = event.target.closest('[data-entry-id]');
  if (target) showEntry(state.entries.find((entry) => entry.id === target.dataset.entryId));
});
historySort.addEventListener('change', () => {
  const car = activeCar();
  if (!car) return;
  renderHistory(car, carEntries(car), true);
});
for (const filter of [periodFilter, currencyFilter, chartType]) {
  filter.addEventListener('change', () => {
    const car = activeCar();
    if (car) renderAnalytics(car, carEntries(car));
  });
}
new ResizeObserver(drawChart).observe(byId('chart-wrap'));
function showLocationView() {
  if (byId('main').dataset.page === viewFromLocation()) return;
  resetHistoryView();
  window.scrollTo(0, 0);
}

window.addEventListener('popstate', showLocationView);
window.addEventListener('hashchange', showLocationView);
window.addEventListener('pageshow', (event) => {
  if (event.persisted) resetHistoryView();
});

for (const dialog of document.querySelectorAll('dialog')) {
  dialog.addEventListener('cancel', (event) => {
    if (saving) event.preventDefault();
  });

  if ('closedBy' in dialog || dialog.getAttribute('closedby') !== 'any') continue;

  const isBackdrop = (event) => {
    if (event.target !== dialog) return false;
    const { left, top, right, bottom } = dialog.getBoundingClientRect();
    return event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom;
  };

  let pressedBackdrop = false;
  dialog.addEventListener('pointerdown', (event) => {
    pressedBackdrop = isBackdrop(event);
  });
  dialog.addEventListener('click', (event) => {
    if (pressedBackdrop && isBackdrop(event) && !saving) dialog.close();
    pressedBackdrop = false;
  });
}

document.addEventListener('click', (event) => {
  const viewLink = event.target.closest('a[href="#overview"], a[href="#history"]');
  if (viewLink) {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    if (location.hash !== viewLink.hash) {
      window.history.pushState(null, '', viewLink.hash);
      showLocationView();
    }
    return;
  }

  const button = event.target.closest('button[data-action]');
  if (!button) return;
  const action = button.dataset.action;
  if (action === 'close') button.closest('dialog').close();
  if (action === 'add-car') openCarForm();
  if (action === 'edit-car') openCarForm(activeCar());
  if (action === 'log') openEntryForm();
  if (action === 'import') openImportForm(activeCar());
  if (action === 'edit-entry') {
    const entry = state.entries.find((item) => item.id === viewedEntryId);
    if (entry) {
      detailDialog.close();
      openEntryForm(entry);
    } else {
      showError(byId('detail-error'), 'This fill-up was already deleted.');
    }
  }
  if (action === 'delete-entry' && window.confirm('Delete this fill-up?')) {
    const id = viewedEntryId;
    saveChange(() => requestGarage('/api/fill-ups/' + id, 'DELETE'),
      byId('detail-error'), detailDialog, 'Could not delete the fill-up. Please try again.', () => {
      render();
      announce('Fill-up deleted.');
    });
  }
});

async function initialize() {
  for (const select of document.querySelectorAll('[data-currencies]')) {
    const names = new Intl.DisplayNames(['en-NZ'], { type: 'currency' });
    select.replaceChildren(...currencyCodes.map((code) => {
      const name = names.of(code);
      const option = new Option(select.form === entryForm ? code : code + ' — ' + name, code, code === 'NZD');
      option.title = name;
      return option;
    }));
  }
  try {
    selectedCarId = localStorage.getItem('fuel-tracker.selectedVehicle');
  } catch {
    // The garage can load even when local preferences are unavailable.
  }
  resetHistoryView();
  await refreshGarage();
  const refreshWhenVisible = () => { if (!document.hidden) refreshGarage(); };
  document.addEventListener('visibilitychange', refreshWhenVisible);
  window.addEventListener('online', refreshWhenVisible);
  setInterval(refreshWhenVisible, 5000);
}

if (window.isSecureContext && 'serviceWorker' in navigator) {
  navigator.serviceWorker.register('./service-worker.js').catch((error) => {
    console.warn('Could not enable the Fuel Tracker reconnect screen.', error);
  });
}

initialize();
