'use strict';

const { randomUUID } = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');
const { RequestError } = require('./validation');

function openStore(filename) {
  const db = new DatabaseSync(filename, { timeout: 5000 });
  db.exec(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS garage_revision (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      revision INTEGER NOT NULL
    ) STRICT;
    INSERT INTO garage_revision VALUES (1, 0) ON CONFLICT DO NOTHING;

    CREATE TABLE IF NOT EXISTS vehicles (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      year TEXT NOT NULL,
      trim TEXT NOT NULL,
      currency TEXT NOT NULL,
      photo BLOB,
      photo_version INTEGER NOT NULL DEFAULT 0
    ) STRICT;

    CREATE TABLE IF NOT EXISTS garage_settings (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      default_vehicle_id TEXT REFERENCES vehicles (id) ON DELETE SET NULL
    ) STRICT;

    CREATE TABLE IF NOT EXISTS fill_ups (
      id TEXT PRIMARY KEY,
      car_id TEXT NOT NULL REFERENCES vehicles (id),
      created_at INTEGER NOT NULL,
      date TEXT NOT NULL,
      litres REAL NOT NULL CHECK (litres > 0),
      paid REAL NOT NULL CHECK (paid >= 0),
      currency TEXT NOT NULL,
      distance REAL CHECK (distance >= 0),
      station TEXT NOT NULL,
      octane TEXT NOT NULL,
      gauge TEXT NOT NULL,
      discount REAL NOT NULL CHECK (discount >= 0),
      reason TEXT NOT NULL,
      notes TEXT NOT NULL
    ) STRICT;
    CREATE INDEX IF NOT EXISTS fill_ups_by_vehicle ON fill_ups (car_id);
  `);

  const getRevision = db.prepare('SELECT revision FROM garage_revision WHERE id = 1');
  const bumpRevision = db.prepare('UPDATE garage_revision SET revision = revision + 1 WHERE id = 1');
  const getDefaultVehicle = db.prepare('SELECT default_vehicle_id AS id FROM garage_settings WHERE id = 1');
  const saveDefaultVehicle = db.prepare(`
    INSERT INTO garage_settings (id, default_vehicle_id) VALUES (1, ?)
    ON CONFLICT (id) DO UPDATE SET default_vehicle_id = excluded.default_vehicle_id
    WHERE ? AND garage_settings.default_vehicle_id IS NOT excluded.default_vehicle_id
  `);
  const clearDefaultVehicle = db.prepare('UPDATE garage_settings SET default_vehicle_id = NULL WHERE id = 1 AND default_vehicle_id = ?');
  const listVehicles = db.prepare(`
    SELECT id, name, year, trim, currency, photo IS NOT NULL AS hasPhoto, photo_version AS photoVersion
    FROM vehicles ORDER BY rowid
  `);
  const listFillUps = db.prepare(`
    SELECT id, car_id AS carId, created_at AS createdAt, date, litres, paid, currency, distance,
      station, octane, gauge, discount, reason, notes
    FROM fill_ups ORDER BY rowid
  `);
  const getPhoto = db.prepare('SELECT photo FROM vehicles WHERE id = ?');
  const findVehicle = db.prepare('SELECT 1 FROM vehicles WHERE id = ?');
  const insertVehicle = db.prepare(`
    INSERT INTO vehicles (id, name, year, trim, currency, photo)
    VALUES ($id, $name, $year, $trim, $currency, $photo)
    ON CONFLICT (id) DO NOTHING
  `);
  const updateVehicle = db.prepare(`
    UPDATE vehicles
    SET name = $name, year = $year, trim = $trim, currency = $currency,
      photo = CASE WHEN $changePhoto THEN $photo ELSE photo END,
      photo_version = photo_version + $changePhoto
    WHERE id = $id
  `);
  const insertFillUp = db.prepare(`
    INSERT INTO fill_ups (id, car_id, created_at, date, litres, paid, currency, distance,
      station, octane, gauge, discount, reason, notes)
    VALUES ($id, $carId, $createdAt, $date, $litres, $paid, $currency, $distance,
      $station, $octane, $gauge, $discount, $reason, $notes)
    ON CONFLICT (id) DO NOTHING
  `);
  const updateFillUp = db.prepare(`
    UPDATE fill_ups SET date = $date, litres = $litres, paid = $paid, currency = $currency,
      distance = $distance, station = $station, octane = $octane, gauge = $gauge,
      discount = $discount, reason = $reason, notes = $notes
    WHERE id = $id
  `);
  const deleteFillUp = db.prepare('DELETE FROM fill_ups WHERE id = ?');

  // A new server instance also changes the version after a database restore or restart.
  const instance = randomUUID();
  const version = () => instance + '-' + getRevision.get().revision;

  function garage() {
    const cars = listVehicles.all().map(({ hasPhoto, photoVersion, ...car }) => {
      if (hasPhoto) car.photo = '/api/vehicles/' + car.id + '/photo?v=' + photoVersion;
      return car;
    });
    return { version: version(), defaultVehicleId: getDefaultVehicle.get()?.id ?? null, cars, entries: listFillUps.all() };
  }

  function write(change) {
    db.exec('BEGIN IMMEDIATE');
    try {
      if (change()) bumpRevision.run();
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }

  return {
    version,
    garage,
    photo: (id) => getPhoto.get(id)?.photo,
    setDefaultVehicle(id, { onlyIfUnconfigured = false } = {}) {
      write(() => {
        if (!findVehicle.get(id)) throw new RequestError('This vehicle is no longer in your garage.', 404);
        return saveDefaultVehicle.run(id, Number(!onlyIfUnconfigured)).changes;
      });
    },
    clearDefaultVehicle(id) {
      // Keep the settings row so a legacy browser cannot restore a cleared default.
      write(() => clearDefaultVehicle.run(id).changes);
    },
    addVehicle(id, vehicle) {
      write(() => insertVehicle.run({ ...vehicle, id, photo: vehicle.photo ?? null }).changes);
    },
    updateVehicle(id, vehicle) {
      write(() => {
        const result = updateVehicle.run({
          ...vehicle, id, photo: vehicle.photo ?? null, changePhoto: Number(Object.hasOwn(vehicle, 'photo'))
        });
        if (!result.changes) throw new RequestError('This vehicle is no longer in your garage.', 404);
        return result.changes;
      });
    },
    addFillUps(carId, entries) {
      write(() => {
        if (!findVehicle.get(carId)) throw new RequestError('This vehicle is no longer in your garage.', 404);
        const createdAt = Date.now();
        let changes = 0;
        for (const entry of entries) changes += insertFillUp.run({ ...entry, carId, createdAt }).changes;
        return changes;
      });
    },
    updateFillUp(id, entry) {
      write(() => {
        const result = updateFillUp.run({ ...entry, id });
        if (!result.changes) throw new RequestError('This fill-up was already deleted.', 404);
        return result.changes;
      });
    },
    deleteFillUp(id) {
      write(() => deleteFillUp.run(id).changes);
    },
    close: () => db.close()
  };
}

module.exports = { openStore };
