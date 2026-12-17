'use strict';

const express = require('express');
const { mkdirSync } = require('node:fs');
const { join, resolve } = require('node:path');
const { openStore } = require('./store');
const { RequestError, recordId, vehicle, fillUp, fillUps } = require('./validation');

const dataDirectory = resolve(process.env.FUEL_TRACKER_DATA_DIR || join(__dirname, '..', 'data'));
const host = process.env.FUEL_TRACKER_HOST || '127.0.0.1';
const port = Number(process.env.FUEL_TRACKER_PORT || 60000);
mkdirSync(dataDirectory, { recursive: true });
const store = openStore(join(dataDirectory, 'fuel-tracker.sqlite'));

const app = express();
app.disable('x-powered-by');
app.use((req, res, next) => {
  res.set('X-Content-Type-Options', 'nosniff');
  next();
});

const api = express.Router();
api.use((req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});
api.use(express.json({ limit: '16mb' }));

api.get('/garage', (req, res) => {
  const tag = '"' + store.version() + '"';
  res.set('ETag', tag);
  if (req.get('If-None-Match') === tag) return res.sendStatus(304);
  res.json(store.garage());
});

api.route('/garage/default-vehicle/:id')
  .put((req, res) => {
    store.setDefaultVehicle(recordId(req.params.id));
    res.json(store.garage());
  })
  .delete((req, res) => {
    store.clearDefaultVehicle(recordId(req.params.id));
    res.json(store.garage());
  })
  .post((req, res) => {
    store.setDefaultVehicle(recordId(req.params.id), { onlyIfUnconfigured: true });
    res.json(store.garage());
  });

api.post('/vehicles', (req, res) => {
  const data = vehicle(req.body);
  store.addVehicle(recordId(req.body.id), data);
  res.status(201).json(store.garage());
});

api.patch('/vehicles/:id', (req, res) => {
  store.updateVehicle(recordId(req.params.id), vehicle(req.body));
  res.json(store.garage());
});

api.get('/vehicles/:id/photo', (req, res) => {
  const photo = store.photo(recordId(req.params.id));
  if (!photo) throw new RequestError('Photo not found.', 404);
  res.type('image/jpeg').set('Cache-Control', 'private, no-cache').send(Buffer.from(photo));
});

api.post('/vehicles/:id/fill-ups', (req, res) => {
  store.addFillUps(recordId(req.params.id), fillUps(req.body));
  res.status(201).json(store.garage());
});

api.put('/fill-ups/:id', (req, res) => {
  store.updateFillUp(recordId(req.params.id), fillUp(req.body));
  res.json(store.garage());
});

api.delete('/fill-ups/:id', (req, res) => {
  store.deleteFillUp(recordId(req.params.id));
  res.json(store.garage());
});

api.use((req, res) => res.status(404).json({ error: 'API endpoint not found.' }));
app.use('/api', api);
app.use(express.static(join(__dirname, '..', 'frontend')));
app.use((error, req, res, next) => {
  if (res.headersSent) return next(error);
  if (error instanceof RequestError) return res.status(error.status).json({ error: error.message });
  if (error.type === 'entity.too.large') {
    return res.status(413).json({ error: 'This upload is too large. For CSV imports, try a smaller file.' });
  }
  if (error.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid JSON.' });
  console.error(error);
  res.status(500).json({ error: 'Fuel Tracker could not complete this request. Try again.' });
});

const server = app.listen(port, host, () => {
  console.log('Fuel Tracker listening on ' + host + ':' + server.address().port);
});
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => server.close(() => store.close()));
}
