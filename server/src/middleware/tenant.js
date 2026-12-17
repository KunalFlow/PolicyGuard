/**
 * DEVELOPMENT-ONLY TENANT IDENTIFICATION. THIS IS NOT AUTHENTICATION.
 *
 * Anyone can send any organization ID in the X-Organization-Id header, so it
 * protects nothing. It only lets us build and test data isolation before login
 * exists. M6 must replace it with the organization from a verified token.
 * As a safety net, it refuses every request when NODE_ENV=production.
 */
const Organization = require('../models/Organization');
const { nodeEnv } = require('../config/env');
const AppError = require('../utils/AppError');

const OBJECT_ID = /^[a-f0-9]{24}$/i;

async function tenant(req, res, next) {
  if (nodeEnv === 'production') {
    throw new AppError(403, 'Header-based tenant access is disabled in production');
  }

  const header = req.get('X-Organization-Id');
  if (!header) throw new AppError(400, 'X-Organization-Id header is required');
  if (!OBJECT_ID.test(header)) {
    throw new AppError(400, 'X-Organization-Id must be a 24-character hex ID');
  }

  const organization = await Organization.findById(header).select('status').lean();
  if (!organization) throw new AppError(404, 'Organization not found');
  if (organization.status !== 'active') throw new AppError(403, 'Organization is suspended');

  // The only source of organizationId for the rest of the request.
  req.organizationId = organization._id;
  next();
}

module.exports = tenant;
