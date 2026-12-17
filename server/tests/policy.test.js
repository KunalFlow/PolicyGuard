const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const { mongoUri } = require('../src/config/env');
const app = require('../src/app');
const Organization = require('../src/models/Organization');
const Policy = require('../src/models/Policy');
const TEST_DB = 'policyguard_test_policies';

describe('policy API', () => {
  let server;
  let base;
  let orgA;
  let orgB;

  const call = async (method, path, { org = orgA, body } = {}) => {
    const response = await fetch(`${base}${path}`, {
      method,
      headers: { 'X-Organization-Id': org, 'Content-Type': 'application/json' },
      body: body && JSON.stringify(body),
    });
    return { status: response.status, body: await response.json() };
  };

  const input = (key = 'refunds') => ({
    key,
    title: 'Refund policy',
    category: 'refunds',
    sections: [{ sectionId: 's1', heading: 'Window', text: 'Within 7 days.' }],
  });
  const create = async (key, org) => (await call('POST', '', { org, body: input(key) })).body.data;
  const act = (id, action, org) => call('POST', `/${id}/${action}`, { org });
  const statusOf = async (id) => (await call('GET', `/${id}`)).body.data.status;

  before(async () => {
    await mongoose.connect(mongoUri, { dbName: TEST_DB, serverSelectionTimeoutMS: 10000 });
    await mongoose.connection.dropDatabase();
    await Promise.all([Organization.init(), Policy.init()]);
    orgA = (await Organization.create({ name: 'Org A', slug: 'org-a' })).id;
    orgB = (await Organization.create({ name: 'Org B', slug: 'org-b' })).id;
    await new Promise((resolve) => (server = app.listen(0, resolve)));
    base = `http://127.0.0.1:${server.address().port}/api/policies`;
  });

  beforeEach(() => Policy.deleteMany({ organizationId: { $in: [orgA, orgB] } }));

  after(async () => {
  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }

  await mongoose.disconnect();
});

  it('creates a draft at version 1', async () => {
    const result = await call('POST', '', { body: input() });
    assert.equal(result.status, 201);
    assert.equal(result.body.data.status, 'draft');
    assert.equal(result.body.data.version, 1);
    assert.equal(result.body.data.organizationId, orgA);
  });

  it('rejects duplicate keys, but lets another organization use the key', async () => {
    await create('refunds');
    assert.equal((await call('POST', '', { body: input() })).status, 409);
    assert.equal((await call('POST', '', { org: orgB, body: input() })).status, 201);
  });

  it('rejects invalid input, including organizationId in the body', async () => {
    const bad = [{ ...input(), organizationId: orgB }, { ...input(), sections: [] }, {}];
    for (const body of bad) {
      assert.equal((await call('POST', '', { body })).status, 400);
    }
    assert.equal((await call('GET', '/not-an-id')).status, 400);
  });

  it('lists newest first with pagination and filters', async () => {
    for (let i = 1; i <= 12; i += 1) await create(`policy-${i}`);
    await create('other-org', orgB);

    const first = (await call('GET', '')).body;
    assert.equal(first.data.length, 10);
    assert.equal(first.data[0].key, 'policy-12');
    assert.deepEqual(first.pagination, { page: 1, limit: 10, total: 12, totalPages: 2 });
    assert.equal((await call('GET', '?page=2')).body.data.length, 2);
    assert.equal((await call('GET', '?status=active')).body.pagination.total, 0);
    assert.equal((await call('GET', '?limit=51')).status, 400);
  });

  it('reads and updates a draft', async () => {
    const { _id } = await create();
    const updated = await call('PATCH', `/${_id}`, { body: { title: 'New title' } });
    assert.equal(updated.status, 200);
    const read = await call('GET', `/${_id}`);
    assert.equal(read.body.data.title, 'New title');
    assert.equal(read.body.data.sections.length, 1);
  });

  it('returns 404 for every operation on another organization\u2019s policy', async () => {
    const { _id } = await create();
    const options = { org: orgB };
    const results = [
      await call('GET', `/${_id}`, options),
      await call('PATCH', `/${_id}`, { ...options, body: { title: 'Stolen' } }),
      await act(_id, 'versions', orgB),
      await act(_id, 'activate', orgB),
      await act(_id, 'archive', orgB),
    ];
    assert.deepEqual(results.map((r) => r.status), [404, 404, 404, 404, 404]);
    assert.equal((await call('GET', '', options)).body.data.length, 0);

    const unchanged = (await call('GET', `/${_id}`)).body.data;
    assert.equal(unchanged.title, 'Refund policy');
    assert.equal(unchanged.status, 'draft');
  });

  it('versions and activates, archiving the previous version', async () => {
    const v1 = await create();
    assert.equal((await act(v1._id, 'activate')).status, 200);

    const v2 = await act(v1._id, 'versions');
    assert.equal(v2.status, 201);
    assert.equal(v2.body.data.version, 2);
    assert.equal(await statusOf(v1._id), 'active');

    const activated = await act(v2.body.data._id, 'activate');
    assert.equal(activated.body.data.status, 'active');
    assert.ok(activated.body.data.effectiveFrom);
    assert.equal(await statusOf(v1._id), 'archived');
    assert.equal(await Policy.countDocuments({ organizationId: orgA, status: 'active' }), 1);
  });

  it('allows only one open draft per key', async () => {
    const v1 = await create();
    assert.equal((await act(v1._id, 'versions')).status, 409);
  });

  it('keeps one active version under concurrent requests', async () => {
    const v1 = await create();
    await act(v1._id, 'activate');
    const v2 = (await act(v1._id, 'versions')).body.data;

    const results = await Promise.all([1, 2, 3, 4].map(() => act(v2._id, 'activate')));
    assert.deepEqual(results.map((r) => r.status).sort(), [200, 409, 409, 409]);
    assert.equal(await Policy.countDocuments({ organizationId: orgA, status: 'active' }), 1);
  });

  it('creates only one version when requests race', async () => {
    const v1 = await create();
    await act(v1._id, 'activate');

    const results = await Promise.all([1, 2, 3, 4].map(() => act(v1._id, 'versions')));
    assert.deepEqual(results.map((r) => r.status).sort(), [201, 409, 409, 409]);
  });

  it('does not edit a draft that was activated mid-request', async (t) => {
    const { _id } = await create();
    const realSave = Policy.prototype.save;
    t.mock.method(Policy.prototype, 'save', async function (...args) {
      // Simulates another request activating it between our read and write.
      await Policy.collection.updateOne(
        { _id: this._id, organizationId: this.organizationId },
        { $set: { status: 'active' } }
      );
      return realSave.apply(this, args);
    });

    const result = await call('PATCH', `/${_id}`, { body: { title: 'Too late' } });
    assert.equal(result.status, 409);
    const stored = await Policy.findOne({ _id, organizationId: orgA }).lean();
    assert.equal(stored.title, 'Refund policy');
  });

  it('rolls back activation if the second write fails', async (t) => {
    const v1 = await create();
    await act(v1._id, 'activate');
    const v2 = (await act(v1._id, 'versions')).body.data;

    const realSave = Policy.prototype.save;
    t.mock.method(Policy.prototype, 'save', async function (...args) {
      if (this.status === 'active') throw new Error('Simulated failure');
      return realSave.apply(this, args);
    });
    t.mock.method(console, 'error', () => {});

    assert.equal((await act(v2._id, 'activate')).status, 500);
    assert.equal(await statusOf(v1._id), 'active');
    assert.equal(await statusOf(v2._id), 'draft');
  });

  it('archives and then refuses further changes', async () => {
    const { _id } = await create();
    await act(_id, 'activate');
    assert.equal((await call('PATCH', `/${_id}`, { body: { title: 'x' } })).status, 409);
    assert.equal((await act(_id, 'activate')).status, 409);
    assert.equal((await act(_id, 'archive')).status, 200);
    assert.equal((await act(_id, 'archive')).status, 409);
    assert.equal((await act(_id, 'activate')).status, 409);
    assert.equal((await call('PATCH', `/${_id}`, { body: { title: 'x' } })).status, 409);

    const next = await act(_id, 'versions');
    assert.equal(next.body.data.version, 2);
  });
});
