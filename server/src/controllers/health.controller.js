
const mongoose = require('mongoose');

async function getHealth(req, res) {
  let database = 'disconnected';

  if (mongoose.connection.readyState === 1) {
    try {
      await mongoose.connection.db.admin().ping();
      database = 'connected';
    } catch (err) {
      console.error('Database ping failed:', err.message);
    }
  }

  const healthy = database === 'connected';

  res.status(healthy ? 200 : 503).json({
    status: healthy ? 'ok' : 'degraded',
    database,
    uptimeSeconds: Math.round(process.uptime()),
    timestamp: new Date().toISOString()
  });
}

module.exports = { getHealth };
