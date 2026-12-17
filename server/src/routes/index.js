const { Router } = require('express');
const healthRoutes = require('./health.routes');
const policyRoutes = require('./policy.routes');

const router = Router();

router.use('/health', healthRoutes);
router.use('/policies', policyRoutes);

module.exports = router;
