
const path = require('path');

require('dotenv').config({
  path: path.resolve(__dirname, '../../.env'),
  quiet: true
});

const errors = [];

function required(name) {
  const value = (process.env[name] || '').trim();

  if (!value) {
    errors.push(`${name} is missing`);
  }

  return value;
}

const nodeEnv = process.env.NODE_ENV || 'development';

if (!['development', 'production', 'test'].includes(nodeEnv)) {
  errors.push('NODE_ENV must be development, production or test');
}

const port = Number(process.env.PORT || 5000);

if (!Number.isInteger(port) || port < 1 || port > 65535) {
  errors.push('PORT must be a number from 1 to 65535');
}

const mongoUri = required('MONGODB_URI');

if (mongoUri && !/^mongodb(\+srv)?:\/\//.test(mongoUri)) {
  errors.push('MONGODB_URI must start with mongodb:// or mongodb+srv://');
}

const clientOrigins = required('CLIENT_ORIGIN')
  .split(',')
  .map(origin => origin.trim().replace(/\/$/, ''))
  .filter(Boolean);

if (errors.length) {
  console.error('Invalid environment configuration:');
  errors.forEach(message => console.error(`  - ${message}`));
  process.exit(1);
}

module.exports = Object.freeze({
  nodeEnv,
  port,
  mongoUri,
  clientOrigins
});
