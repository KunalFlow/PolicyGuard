const { Router } = require('express');
const controller = require('../controllers/policy.controller');
const tenant = require('../middleware/tenant');
const validate = require('../middleware/validate');
const { idParams, emptyBody } = require('../validators/common');
const schemas = require('../validators/policy.validator');

const router = Router();
const action = validate({ params: idParams, body: emptyBody });

router.use(tenant);

router.post('/', validate({ body: schemas.createPolicy }), controller.create);
router.get('/', validate({ query: schemas.listPolicies }), controller.list);
router.get('/:id', validate({ params: idParams }), controller.getById);
router.patch('/:id', validate({ params: idParams, body: schemas.updatePolicy }), controller.update);
router.post('/:id/versions', action, controller.createVersion);
router.post('/:id/activate', action, controller.activate);
router.post('/:id/archive', action, controller.archive);

module.exports = router;
