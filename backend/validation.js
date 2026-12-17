'use strict';

const currencyCodes = new Set([
  'NZD', 'AUD', 'USD', 'GBP', 'EUR', 'CAD', 'JPY', 'SGD', 'ZAR',
  ...Intl.supportedValuesOf('currency')
]);
const gauges = new Set(['', 'Empty', '1/8', '1/4', '3/8', '1/2', '5/8', '3/4', '7/8', 'Full']);

class RequestError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

function object(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new RequestError('Expected a JSON object.');
  }
  return value;
}

function recordId(value) {
  if (typeof value !== 'string' || !/^[a-f0-9]{32}$/.test(value)) {
    throw new RequestError('Invalid record ID.');
  }
  return value;
}

function text(value, label, max, required = false) {
  if (typeof value !== 'string') throw new RequestError('Enter text for ' + label + '.');
  const trimmed = value.trim();
  if (required && !trimmed) throw new RequestError('Enter ' + label + '.');
  if (trimmed.length > max) throw new RequestError(label + ' must be ' + max + ' characters or fewer.');
  return trimmed;
}

function currency(value) {
  if (!currencyCodes.has(value)) throw new RequestError('Choose a supported currency.');
  return value;
}

function amount(value, label, min = 0, max = 10000000) {
  if (!Number.isFinite(value) || value < min || value > max) {
    throw new RequestError(label + ' must be a number from ' + min + ' to ' + max + '.');
  }
  return value;
}

function jpeg(value) {
  if (value === null) return null;
  const prefix = 'data:image/jpeg;base64,';
  if (typeof value !== 'string' || !value.startsWith(prefix)) {
    throw new RequestError('The vehicle photo needs to be a JPEG.');
  }
  const encoded = value.slice(prefix.length);
  const bytes = Buffer.from(encoded, 'base64');
  if (bytes.length > 4 * 1024 * 1024) throw new RequestError('The vehicle photo is too large.');
  if (bytes.length < 4 || bytes.readUInt16BE(0) !== 0xffd8 || bytes.readUInt16BE(bytes.length - 2) !== 0xffd9 ||
      bytes.toString('base64') !== encoded) {
    throw new RequestError('The vehicle photo is not a valid JPEG.');
  }
  return bytes;
}

function vehicle(body) {
  const data = object(body);
  const name = text(data.name, 'a vehicle name', 80, true);
  const year = text(data.year ?? '', 'year', 4);
  if (year && !/^\d{4}$/.test(year)) throw new RequestError('Enter a four-digit year.');
  return {
    name, year, trim: text(data.trim ?? '', 'engine or trim', 50), currency: currency(data.currency),
    ...(Object.hasOwn(data, 'photo') ? { photo: jpeg(data.photo) } : {})
  };
}

function fillDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new RequestError('Enter a valid date in YYYY-MM-DD format.');
  }
  const date = new Date(value + 'T00:00:00Z');
  // The browser enforces its local date. Allow dates that are already today in UTC+14.
  const latestLocalDate = new Date(Date.now() + 14 * 60 * 60 * 1000).toISOString().slice(0, 10);
  if (value < '0001-01-01' || value > latestLocalDate || Number.isNaN(date.getTime()) ||
      date.toISOString().slice(0, 10) !== value) {
    throw new RequestError('Enter a valid date that is today or earlier.');
  }
  return value;
}

function fillUp(body) {
  const data = object(body);
  const date = fillDate(data.date);
  const litres = amount(data.litres, 'Litres', 0.001, 100000);
  if (Math.round(litres * 1000) / 1000 !== litres) {
    throw new RequestError('Use at most three decimal places for litres.');
  }
  const gauge = data.gauge ?? '';
  if (!gauges.has(gauge)) throw new RequestError('Choose a supported gauge level.');
  return {
    date, litres, paid: amount(data.paid, 'Amount paid'), currency: currency(data.currency),
    distance: data.distance == null ? null : amount(data.distance, 'Distance'),
    station: text(data.station ?? '', 'station', 80), octane: text(data.octane ?? '', 'octane', 16),
    gauge, discount: amount(data.discount ?? 0, 'Discount'),
    reason: text(data.reason ?? '', 'discount reason', 100), notes: text(data.notes ?? '', 'notes', 500)
  };
}

function fillUps(body) {
  const { entries } = object(body);
  if (!Array.isArray(entries) || !entries.length) throw new RequestError('Enter at least one fill-up.');
  const validated = entries.map((entry, index) => {
    try {
      return { ...fillUp(entry), id: recordId(entry.id) };
    } catch (error) {
      if (error instanceof RequestError && entries.length > 1) {
        throw new RequestError('Fill-up ' + (index + 1) + '. ' + error.message);
      }
      throw error;
    }
  });
  if (new Set(validated.map(entry => entry.id)).size !== validated.length) {
    throw new RequestError('Each fill-up needs a unique ID.');
  }
  return validated;
}

module.exports = { RequestError, recordId, vehicle, fillUp, fillUps };
