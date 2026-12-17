const { z, objectId, pagination } = require('./common');
const Audit = require('../models/Audit');

// Audits are read-only over the API in M1, so only the list query needs a schema.
const listAudits = z.strictObject({
  ...pagination,
  status: z.enum(Audit.STATUSES).optional(),
  conversationId: objectId.optional(),
});

module.exports = { listAudits };
