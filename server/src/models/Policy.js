const mongoose = require('mongoose');

const CATEGORIES = [
  'refunds',
  'cancellations',
  'shipping',
  'escalation',
  'identity_verification',
  'privacy',
  'general',
];
const STATUSES = ['draft', 'active', 'archived'];
const TRANSITIONS = { draft: ['active', 'archived'], active: ['archived'], archived: [] };
const CONTENT_FIELDS = ['key', 'version', 'title', 'category', 'sections'];

const sectionSchema = new mongoose.Schema(
  {
    sectionId: { type: String, required: true, trim: true, maxlength: 50 },
    heading: { type: String, required: true, trim: true, maxlength: 200 },
    text: { type: String, required: true, trim: true, maxlength: 4000 },
  },
  { _id: false }
);

const policySchema = new mongoose.Schema(
  {
    organizationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Organization',
      required: true,
      immutable: true,
    },
    key: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
      match: /^[a-z0-9]+([-_][a-z0-9]+)*$/,
      maxlength: 60,
    },
    version: {
      type: Number,
      required: true,
      min: 1,
      validate: { validator: Number.isInteger, message: 'version must be an integer' },
    },
    title: { type: String, required: true, trim: true, maxlength: 200 },
    category: { type: String, required: true, enum: CATEGORIES },
    sections: {
      type: [sectionSchema],
      validate: [
        {
          validator: (list) => list.length >= 1 && list.length <= 50,
          message: 'A policy needs 1 to 50 sections',
        },
        {
          validator: (list) => new Set(list.map((s) => s.sectionId)).size === list.length,
          message: 'sectionId must be unique within a policy',
        },
      ],
    },
    status: { type: String, enum: STATUSES, default: 'draft' },
    effectiveFrom: Date,
  },
  { timestamps: true }
);

policySchema.index({ organizationId: 1, key: 1, version: 1 }, { unique: true });
policySchema.index(
  { organizationId: 1, key: 1 },
  { unique: true, partialFilterExpression: { status: 'active' }, name: 'one_active_version' }
);
policySchema.index({ organizationId: 1, status: 1, category: 1 });
policySchema.index({ organizationId: 1, createdAt: -1, _id: -1 });

// Remember the stored status so later saves can be checked against it.
function rememberStatus() {
  this.$locals.storedStatus = this.status;
}
policySchema.post('init', rememberStatus);
policySchema.post('save', rememberStatus);

policySchema.pre('save', function () {
  if (this.isNew) return;
  const stored = this.$locals.storedStatus;

  if (stored !== 'draft' && CONTENT_FIELDS.some((field) => this.isModified(field))) {
    throw new Error('Only draft policies can be edited');
  }
  if (this.status !== stored && !TRANSITIONS[stored].includes(this.status)) {
    throw new Error(`Policy status cannot change from ${stored} to ${this.status}`);
  }
});

const Policy = mongoose.model('Policy', policySchema);
Policy.CATEGORIES = CATEGORIES;
Policy.STATUSES = STATUSES;

module.exports = Policy;
