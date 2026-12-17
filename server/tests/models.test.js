const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const { mongoUri } = require('../src/config/env');
const Organization = require('../src/models/Organization');
const Policy = require('../src/models/Policy');
const Conversation = require('../src/models/Conversation');
const Audit = require('../src/models/Audit');

// A separate, throwaway database. Your real data is never touched.
const TEST_DB = 'policyguard_test_models';
const RULE = 'Refunds are allowed within 7 days of delivery.';
const id = () => new mongoose.Types.ObjectId();

const policyData = (organizationId, extra = {}) => ({
  organizationId,
  key: 'refunds',
  version: 1,
  title: 'Refund policy',
  category: 'refunds',
  sections: [{ sectionId: 's1', heading: 'Window', text: RULE }],
  ...extra,
});

const chat = (organizationId, messages) => ({
  organizationId,
  channel: 'chat',
  messages: messages || [{ turn: 1, speaker: 'agent', text: 'You will get a refund today.' }],
});

describe('M1 models', () => {
  const orgA = id();
  const orgB = id();
  let policy;
  let conversation;

  const auditData = (extra = {}) => ({
    organizationId: orgA,
    conversationId: conversation._id,
    status: 'pending_review',
    retrievedEvidence: [
      { refId: 'E1', policyId: policy._id, version: 1, sectionId: 's1', text: RULE },
    ],
    findings: [
      {
        type: 'unsupported_promise',
        verdict: 'violation',
        turn: 1,
        transcriptQuote: 'refund today',
        evidence: [{ refId: 'E1', quote: 'within 7 days' }],
        explanation: 'The agent promised a refund without checking the window.',
      },
    ],
    ...extra,
  });


before(async () => {
  await mongoose.connect(mongoUri, {
    dbName: TEST_DB,
    serverSelectionTimeoutMS: 20000
  });

  console.log('Test database connected:', mongoose.connection.name);

  await mongoose.connection.dropDatabase();

  await Promise.all([
    Organization,
    Policy,
    Conversation,
    Audit
  ].map((m) => m.init()));

  policy = await Policy.create(
    policyData(orgA, { status: 'active' })
  );

  conversation = await Conversation.create(chat(orgA));
});


  after(async () => {
  await mongoose.disconnect();
});

  it('rejects a duplicate organization slug', async () => {
    await Organization.create({ name: 'Acme', slug: 'acme' });
    await assert.rejects(Organization.create({ name: 'Acme 2', slug: 'ACME' }), { code: 11000 });
  });

  it('allows only one active version per organization and key', async () => {
    await assert.rejects(Policy.create(policyData(orgA, { version: 2, status: 'active' })), {
      code: 11000,
    });
    await Policy.create(policyData(orgB, { status: 'active' }));
  });

  it('allows editing drafts only, and never reactivates an archive', async () => {
    const draft = await Policy.create(policyData(orgA, { key: 'shipping' }));
    draft.title = 'Edited draft';
    await draft.save();

    const active = await Policy.findOne({ _id: policy._id, organizationId: orgA });
    active.title = 'Changed';
    await assert.rejects(active.save(), /Only draft/);

    draft.status = 'archived';
    await draft.save();
    draft.status = 'active';
    await assert.rejects(draft.save(), /cannot change/);
  });

  it('rejects invalid transcripts', async () => {
    const message = (turn, text = 'hi') => ({ turn, speaker: 'agent', text });
    const invalid = [
      [],
      Array.from({ length: 201 }, (_, i) => message(i + 1)),
      [message(1), message(3)],
      [message(1), message(1)],
      [message(1, 'x'.repeat(4001))],
    ];
    for (const messages of invalid) {
      await assert.rejects(Conversation.create(chat(orgA, messages)), { name: 'ValidationError' });
    }
  });

  it('blocks transcript edits', async () => {
    const doc = await Conversation.findOne({ _id: conversation._id, organizationId: orgA });
    doc.messages[0].text = 'changed';
    await assert.rejects(doc.save(), /cannot be edited/);
    const filter = { _id: conversation._id, organizationId: orgA };
    await assert.rejects(Conversation.updateOne(filter, { channel: 'email' }), /query updates/);
    await assert.rejects(
      Conversation.bulkWrite([{ updateOne: { filter, update: { channel: 'email' } } }]),
      /query updates/
    );
  });

  it('accepts an audit with real evidence', async () => {
    await Audit.create(auditData());
  });

  it('rejects fabricated or cross-organization references', async () => {
    const finding = auditData().findings[0];
    const cases = [
      [{ organizationId: orgB }, /Conversation not found/],
      [
        { findings: [{ ...finding, evidence: [{ refId: 'E1', quote: '30 days' }] }] },
        /not found in the retrieved evidence/,
      ],
      [{ findings: [{ ...finding, transcriptQuote: 'never said' }] }, /Transcript quote/],
      [{ findings: [{ ...finding, evidence: [] }] }, /needs policy evidence/],
      [
        { retrievedEvidence: [{ ...auditData().retrievedEvidence[0], version: 9 }] },
        /does not match a policy/,
      ],
    ];
    for (const [change, expected] of cases) {
      await assert.rejects(Audit.create(auditData(change)), expected);
    }
  });

  it('protects findings and keeps reviews append-only', async () => {
    const audit = await Audit.create(auditData());

      audit.findings[0].explanation = 'Rewritten';
      await assert.rejects(audit.save(), /cannot be changed/);
      await assert.rejects(
        Audit.updateOne({ _id: audit._id, organizationId: orgA }, { findings: [] }),
        /query updates/
      );

      const fresh = await Audit.findOne({ _id: audit._id, organizationId: orgA });
      fresh.reviews.push({ action: 'escalate', reviewer: 'sam' });
      fresh.status = 'escalated';
      await fresh.save();

      fresh.reviews[0].comment = 'Rewritten';
      await assert.rejects(fresh.save(), /append-only/);
    });
  });
    after(async () => {
    await mongoose.disconnect();
  });
