const { z, pagination } = require('./common');
const Policy = require('../models/Policy');

const text = (max) => z.string().trim().min(1).max(max);

const section = z.strictObject({
  sectionId: text(50),
  heading: text(200),
  text: text(4000),
});

const sections = z
  .array(section)
  .min(1)
  .max(50)
  .refine((list) => new Set(list.map((s) => s.sectionId)).size === list.length, {
    message: 'sectionId must be unique',
  });

const fields = {
  title: text(200),
  category: z.enum(Policy.CATEGORIES),
  sections,
};

// version and status are set by the server, so they are not accepted here.
const createPolicy = z.strictObject({
  key: z
    .string()
    .trim()
    .toLowerCase()
    .max(60)
    .regex(/^[a-z0-9]+([-_][a-z0-9]+)*$/, 'use letters, numbers, "-" or "_"'),
  ...fields,
});

const updatePolicy = z
  .strictObject(fields)
  .partial()
  .refine((body) => Object.keys(body).length > 0, { message: 'Provide at least one field' });

const listPolicies = z.strictObject({
  ...pagination,
  status: z.enum(Policy.STATUSES).optional(),
  category: z.enum(Policy.CATEGORIES).optional(),
});

module.exports = { createPolicy, updatePolicy, listPolicies };
