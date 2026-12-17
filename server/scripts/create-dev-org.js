const mongoose = require('mongoose');
const { connectDB, disconnectDB } = require('../src/config/db');
const Organization = require('../src/models/Organization');

async function main() {
  await connectDB();
  const slug = 'dev-org';
  const organization =
    (await Organization.findOne({ slug })) ||
    (await Organization.create({ name: 'Dev Organization', slug }));
  console.log(`X-Organization-Id: ${organization.id}`);
}

main()
  .catch((err) => {
    console.error(err.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    if (mongoose.connection.readyState) await disconnectDB();
  });
