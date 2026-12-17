const BLOCKED_OPERATIONS = [
  'updateOne',
  'updateMany',
  'findOneAndUpdate',
  'replaceOne',
  'findOneAndReplace',
];

// Forces changes through document.save(), where the model's guards run.
function blockQueryUpdates(schema, modelName) {
  const reject = () => {
    throw new Error(`${modelName} records cannot be changed with query updates`);
  };
  schema.pre(BLOCKED_OPERATIONS, { query: true, document: false }, reject);
  schema.pre('bulkWrite', reject);
}

module.exports = { blockQueryUpdates };
