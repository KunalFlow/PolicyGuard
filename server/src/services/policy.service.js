const mongoose = require('mongoose');
const Policy = require('../models/Policy');
const AppError = require('../utils/AppError');

async function findOwned(organizationId, id, session = null) {
  const policy = await Policy.findOne({ _id: id, organizationId }).session(session);
  // Same answer for "does not exist" and "belongs to someone else".
  if (!policy) throw new AppError(404, 'Policy not found');
  return policy;
}

/**
 * Saves only if the policy is still in the status we read. This stops a slow
 * request from editing a draft that another request has just activated.
 */
async function guardedSave(organizationId, policy, expectedStatus, session) {
  policy.$where = { organizationId, status: expectedStatus };
  try {
    return await policy.save({ session });
  } catch (err) {
    if (err instanceof mongoose.Error.DocumentNotFoundError) {
      throw new AppError(409, 'Policy was changed by another request. Reload and try again');
    }
    throw err;
  }
}

async function insert(data, conflictMessage) {
  try {
    return await Policy.create(data);
  } catch (err) {
    if (err.code === 11000) throw new AppError(409, conflictMessage);
    throw err;
  }
}

function createPolicy(organizationId, input) {
  return insert(
    { ...input, organizationId, version: 1, status: 'draft' },
    `Policy "${input.key}" already exists. Create a new version instead`
  );
}

async function listPolicies(organizationId, { page, limit, status, category }) {
  const filter = { organizationId };
  if (status) filter.status = status;
  if (category) filter.category = category;

  const [data, total] = await Promise.all([
    Policy.find(filter)
      .select('-sections')
      .sort({ createdAt: -1, _id: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    Policy.countDocuments(filter),
  ]);

  return { data, pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } };
}

const getPolicy = (organizationId, id) => findOwned(organizationId, id);

async function updateDraft(organizationId, id, changes) {
  const policy = await findOwned(organizationId, id);
  if (policy.status !== 'draft') throw new AppError(409, 'Only draft policies can be edited');

  policy.set(changes);
  return guardedSave(organizationId, policy, 'draft');
}

async function createVersion(organizationId, id) {
  const source = await findOwned(organizationId, id);
  const versions = await Policy.find({ organizationId, key: source.key })
    .select('version status')
    .lean();

  if (versions.some((v) => v.status === 'draft')) {
    throw new AppError(409, 'A draft already exists for this policy');
  }

  // Concurrent requests compute the same number; the unique index rejects one.
  return insert(
    {
      organizationId,
      key: source.key,
      version: Math.max(...versions.map((v) => v.version)) + 1,
      title: source.title,
      category: source.category,
      sections: source.toObject().sections,
      status: 'draft',
    },
    'A new version was just created by another request'
  );
}

async function activatePolicy(organizationId, id) {
  const session = await mongoose.startSession();
  try {
    let activated;
    // May run more than once on a write conflict, so everything is re-read inside.
    await session.withTransaction(async () => {
      const policy = await findOwned(organizationId, id, session);
      if (policy.status !== 'draft') {
        throw new AppError(409, `Only drafts can be activated; this one is ${policy.status}`);
      }

      const current = await Policy.findOne({
        organizationId,
        key: policy.key,
        status: 'active',
      }).session(session);
      if (current) {
        current.status = 'archived';
        await guardedSave(organizationId, current, 'active', session);
      }

      policy.status = 'active';
      policy.effectiveFrom = new Date();
      activated = await guardedSave(organizationId, policy, 'draft', session);
    });
    return activated;
  } catch (err) {
    if (err.code === 11000) throw new AppError(409, 'Another version is already active');
    throw err;
  } finally {
    await session.endSession();
  }
}

async function archivePolicy(organizationId, id) {
  const policy = await findOwned(organizationId, id);
  const previous = policy.status;
  if (previous === 'archived') throw new AppError(409, 'Policy is already archived');

  policy.status = 'archived';
  return guardedSave(organizationId, policy, previous);
}

module.exports = {
  createPolicy,
  listPolicies,
  getPolicy,
  updateDraft,
  createVersion,
  activatePolicy,
  archivePolicy,
};
