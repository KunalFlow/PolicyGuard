const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const mongoose = require('mongoose');
const { mongoUri } = require('../src/config/env');
const Organization = require('../src/models/Organization');
const tenant = require('../src/middleware/tenant');
const errorHandler = require('../src/middleware/errorHandler');

// A separate, throwaway database. Your real data is never touched.
const TEST_DB = 'policyguard_test_tenant';

describe('tenant middleware', () => {
  let server;
  let url;
  let active;
  let suspended;

  const call = async (organizationId, body) => {
    const headers = { 'Content-Type': 'application/json' };
    if (organizationId !== undefined) headers['X-Organization-Id'] = organizationId;
    const response = await fetch(url, { method: 'POST', headers, body: JSON.stringify(body || {}) });
    return { status: response.status, body: await response.json() };
  };

  before(async () => {
    await mongoose.connect(mongoUri, { dbName: TEST_DB, serverSelectionTimeoutMS: 10000 });
    await mongoose.connection.dropDatabase();
    active = await Organization.create({ name: 'Active Co', slug: 'active-co' });
    suspended = await Organization.create({ name: 'Old Co', slug: 'old-co', status: 'suspended' });

    // A throwaway app, so no test route is added to the real one.
    const app = express();
    app.use(express.json());
    app.post('/probe', tenant, (req, res) => res.json({ organizationId: req.organizationId }));
    app.use(errorHandler);
    await new Promise((resolve) => (server = app.listen(0, resolve)));
    url = `http://127.0.0.1:${server.address().port}/probe`;
  });

  after(async () => {
  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }

  await mongoose.disconnect();
});

  it('attaches the organization from a valid header', async () => {
    const result = await call(active.id);
    assert.equal(result.status, 200);
    assert.equal(result.body.organizationId, active.id);
  });

  it('ignores organizationId in the body', async () => {
    const result = await call(active.id, { organizationId: suspended.id });
    assert.equal(result.body.organizationId, active.id);
    assert.equal((await call(undefined, { organizationId: active.id })).status, 400);
  });

  it('rejects missing and malformed IDs', async () => {
    for (const value of [undefined, '', 'abc', 'z'.repeat(24), `${active.id},${active.id}`]) {
      assert.equal((await call(value)).status, 400, `value: ${value}`);
    }
  });

  it('returns 404 for an unknown organization', async () => {
    assert.equal((await call(new mongoose.Types.ObjectId().toString())).status, 404);
  });

  it('returns 403 for a suspended organization', async () => {
    assert.equal((await call(suspended.id)).status, 403);
  });
});
