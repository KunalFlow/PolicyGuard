const service = require('../services/policy.service');

async function create(req, res) {
  const data = await service.createPolicy(req.organizationId, req.validated.body);
  res.status(201).json({ data });
}

async function list(req, res) {
  res.json(await service.listPolicies(req.organizationId, req.validated.query));
}

async function getById(req, res) {
  res.json({ data: await service.getPolicy(req.organizationId, req.validated.params.id) });
}

async function update(req, res) {
  const { params, body } = req.validated;
  res.json({ data: await service.updateDraft(req.organizationId, params.id, body) });
}

async function createVersion(req, res) {
  const data = await service.createVersion(req.organizationId, req.validated.params.id);
  res.status(201).json({ data });
}

async function activate(req, res) {
  res.json({ data: await service.activatePolicy(req.organizationId, req.validated.params.id) });
}

async function archive(req, res) {
  res.json({ data: await service.archivePolicy(req.organizationId, req.validated.params.id) });
}

module.exports = { create, list, getById, update, createVersion, activate, archive };
