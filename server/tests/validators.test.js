const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const validate = require('../src/middleware/validate');
const { idParams, emptyBody } = require('../src/validators/common');
const { createPolicy, updatePolicy, listPolicies } = require('../src/validators/policy.validator');
const { createConversation } = require('../src/validators/conversation.validator');
const { listAudits } = require('../src/validators/audit.validator');

const policy = {
  key: 'Refunds',
  title: 'Refund policy',
  category: 'refunds',
  sections: [{ sectionId: 's1', heading: 'Window', text: 'Within 7 days.' }],
};
const message = (turn, text = 'hi') => ({ turn, speaker: 'agent', text });
const chat = (messages) => ({ channel: 'chat', messages });
const fails = (schema, value) => assert.equal(schema.safeParse(value).success, false);

describe('validators', () => {
  it('accepts a valid policy and normalises the key', () => {
    assert.equal(createPolicy.parse(policy).key, 'refunds');
  });

  it('rejects invalid policies and server-controlled fields', () => {
    fails(createPolicy, { ...policy, category: 'unknown' });
    fails(createPolicy, { ...policy, sections: [] });
    fails(createPolicy, { ...policy, sections: [...policy.sections, ...policy.sections] });
    for (const field of ['organizationId', 'status', 'version']) {
      fails(createPolicy, { ...policy, [field]: 'x' });
    }
    fails(updatePolicy, {});
    fails(updatePolicy, { key: 'other' });
  });

  it('keeps transcript text exactly as sent', () => {
    const parsed = createConversation.parse(chat([message(1, '  spaced  ')]));
    assert.equal(parsed.messages[0].text, '  spaced  ');
  });

  it('rejects invalid transcripts', () => {
    fails(createConversation, chat([]));
    fails(createConversation, chat(Array.from({ length: 201 }, (_, i) => message(i + 1))));
    fails(createConversation, chat([message(2)]));
    fails(createConversation, chat([message(1), message(1)]));
    fails(createConversation, chat([message(1), message(3)]));
    fails(createConversation, chat([message(1, 'x'.repeat(4001))]));
    fails(createConversation, chat([message(1, '   ')]));
    fails(createConversation, { ...chat([message(1)]), organizationId: 'a'.repeat(24) });
  });

  it('applies pagination defaults and limits', () => {
    assert.deepEqual(listPolicies.parse({}), { page: 1, limit: 10 });
    assert.equal(listPolicies.parse({ limit: '50' }).limit, 50);
    for (const query of [{ limit: '51' }, { limit: '0' }, { page: 'abc' }, { limit: ['1', '2'] }]) {
      fails(listPolicies, query);
    }
    fails(listAudits, { status: { $ne: null } });
    fails(listAudits, { conversationId: 'abc' });
  });

  it('middleware stores parsed data and reports failures as 400', () => {
    const req = { params: { id: 'a'.repeat(24) }, body: undefined };
    let called = false;
    validate({ params: idParams, body: emptyBody })(req, {}, () => (called = true));
    assert.ok(called);
    assert.deepEqual(req.validated.body, {});

    assert.throws(() => validate({ params: idParams })({ params: { id: '1' } }, {}, () => {}), {
      statusCode: 400,
      message: /params\.id/,
    });
  });
});
