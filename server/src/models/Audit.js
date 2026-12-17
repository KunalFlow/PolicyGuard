const mongoose = require('mongoose');
const Conversation = require('./Conversation');
const Policy = require('./Policy');
const { blockQueryUpdates } = require('./plugins');

const { ObjectId } = mongoose.Schema.Types;

const TRANSITIONS = {
  processing: ['pending_review', 'needs_human_review', 'failed'],
  pending_review: ['approved', 'rejected', 'escalated'],
  needs_human_review: ['approved', 'rejected', 'escalated'],
  escalated: ['approved', 'rejected'],
  approved: [],
  rejected: [],
  failed: [],
};
const STATUSES = Object.keys(TRANSITIONS);
const VERDICTS = ['violation', 'compliant', 'insufficient_evidence'];
const SEVERITIES = ['low', 'medium', 'high', 'critical'];

const retrievedEvidenceSchema = new mongoose.Schema(
  {
    refId: { type: String, required: true },
    policyId: { type: ObjectId, ref: 'Policy', required: true },
    version: { type: Number, required: true },
    sectionId: { type: String, required: true },
    text: { type: String, required: true },
    similarity: { type: Number, min: -1, max: 1 },
  },
  { _id: false }
);

const citationSchema = new mongoose.Schema(
  { refId: { type: String, required: true }, quote: { type: String, required: true } },
  { _id: false }
);

const findingSchema = new mongoose.Schema(
  {
    type: { type: String, required: true, maxlength: 60 },
    verdict: { type: String, required: true, enum: VERDICTS },
    severity: { type: String, enum: SEVERITIES },
    // Optional: a missing procedural step has no transcript line to quote.
    turn: Number,
    transcriptQuote: String,
    evidence: [citationSchema],
    explanation: { type: String, required: true, maxlength: 2000 },
  },
  { _id: false }
);

const reviewSchema = new mongoose.Schema(
  {
    action: { type: String, required: true, enum: ['approve', 'reject', 'escalate'] },
    reviewer: { type: String, required: true },
    comment: { type: String, maxlength: 2000 },
    editedResponse: { type: String, maxlength: 4000 },
    at: { type: Date, default: Date.now },
  },
  { _id: false }
);

const auditSchema = new mongoose.Schema(
  {
    organizationId: { type: ObjectId, ref: 'Organization', required: true, immutable: true },
    conversationId: { type: ObjectId, ref: 'Conversation', required: true, immutable: true },
    status: { type: String, enum: STATUSES, default: 'processing' },
    analysis: {
      intents: [String],
      sentiment: { type: String, enum: ['positive', 'neutral', 'negative'] },
      urgency: { type: String, enum: ['low', 'medium', 'high'] },
    },
    retrievedEvidence: [retrievedEvidenceSchema],
    findings: [findingSchema],
    suggestedResponse: {
      text: { type: String, maxlength: 4000 },
      citations: [String],
    },
    score: { type: Number, min: 0, max: 100, default: null },
    meta: { model: String, promptVersion: String, error: String },
    reviews: [reviewSchema],
  },
  // "model" inside meta is a field name, not a clash with Mongoose.
  { timestamps: true, suppressReservedKeysWarning: true }
);

auditSchema.index({ organizationId: 1, createdAt: -1, _id: -1 });
auditSchema.index({ organizationId: 1, status: 1, createdAt: -1 });
auditSchema.index({ organizationId: 1, conversationId: 1, createdAt: -1 });

function remember() {
  this.$locals.storedStatus = this.status;
  this.$locals.storedReviews = JSON.stringify(this.toObject().reviews || []);
}
auditSchema.post('init', remember);
auditSchema.post('save', remember);

// Runs before validation so that immutability errors are reported first.
auditSchema.pre('validate', function () {
  if (this.isNew) return;
  const stored = this.$locals.storedStatus;

  if (this.status !== stored && !TRANSITIONS[stored].includes(this.status)) {
    throw new Error(`Audit status cannot change from ${stored} to ${this.status}`);
  }

  if (stored !== 'processing') {
    const illegal = this.modifiedPaths().filter(
      (path) => !['status', 'reviews', 'updatedAt'].includes(path.split('.')[0])
    );
    if (illegal.length) {
      throw new Error(`Completed audits cannot be changed: ${illegal.join(', ')}`);
    }
  }

  const before = JSON.parse(this.$locals.storedReviews);
  const after = JSON.parse(JSON.stringify(this.toObject().reviews || []));
  if (JSON.stringify(after.slice(0, before.length)) !== JSON.stringify(before)) {
    throw new Error('Reviews are append-only');
  }
});

// Checks references and quotes against this organization's stored records.
auditSchema.pre('validate', async function () {
  const changed = ['retrievedEvidence', 'findings', 'suggestedResponse'].some((path) =>
    this.isModified(path)
  );
  if (!this.isNew && !changed) return;

  const session = this.$session();
  const { organizationId } = this;

  const conversation = await Conversation.findOne({
    _id: this.conversationId,
    organizationId,
  }).session(session);
  if (!conversation) throw new Error('Conversation not found in this organization');

  const evidenceByRef = new Map();
  for (const item of this.retrievedEvidence) {
    if (evidenceByRef.has(item.refId)) throw new Error(`Duplicate evidence refId ${item.refId}`);

    const policy = await Policy.findOne({
      _id: item.policyId,
      organizationId,
      version: item.version,
    }).session(session);
    const section = policy?.sections.find((s) => s.sectionId === item.sectionId);

    if (!section || section.text !== item.text) {
      throw new Error(`Evidence ${item.refId} does not match a policy in this organization`);
    }
    evidenceByRef.set(item.refId, item);
  }

  for (const finding of this.findings) {
    if (finding.verdict !== 'insufficient_evidence' && finding.evidence.length === 0) {
      throw new Error(`A ${finding.verdict} finding needs policy evidence`);
    }
    for (const citation of finding.evidence) {
      if (!evidenceByRef.get(citation.refId)?.text.includes(citation.quote)) {
        throw new Error(`Quote for ${citation.refId} was not found in the retrieved evidence`);
      }
    }
    if (finding.transcriptQuote) {
      const message = conversation.messages.find((m) => m.turn === finding.turn);
      if (!message?.text.includes(finding.transcriptQuote)) {
        throw new Error('Transcript quote was not found at the stated turn');
      }
    }
  }

  for (const refId of this.suggestedResponse?.citations || []) {
    if (!evidenceByRef.has(refId)) throw new Error(`Unknown citation ${refId}`);
  }
});

blockQueryUpdates(auditSchema, 'Audit');

const Audit = mongoose.model('Audit', auditSchema);
Audit.STATUSES = STATUSES;

module.exports = Audit;
