const { z } = require('zod');

const objectId = z.string().regex(/^[a-f0-9]{24}$/i, 'must be a 24-character hex ID');

const idParams = z.strictObject({ id: objectId });

// For action endpoints that take no input.
const emptyBody = z.strictObject({});

const pagination = {
  page: z.coerce.number().int().min(1).max(10000).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(10),
};

module.exports = { z, objectId, idParams, emptyBody, pagination };
