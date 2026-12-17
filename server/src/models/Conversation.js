const mongoose = require('mongoose');
const { blockQueryUpdates } = require('./plugins');

const CHANNELS = ['chat', 'email', 'phone'];
const SPEAKERS = ['customer', 'agent', 'system'];
const MAX_MESSAGES = 200;
const MAX_MESSAGE_LENGTH = 4000;

const messageSchema = new mongoose.Schema(
  {
    turn: { type: Number, required: true },
    speaker: { type: String, required: true, enum: SPEAKERS },
    // Not trimmed: the transcript is stored exactly as received.
    text: { type: String, required: true, maxlength: MAX_MESSAGE_LENGTH },
    sentAt: Date,
  },
  { _id: false }
);

const conversationSchema = new mongoose.Schema(
  {
    organizationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Organization',
      required: true,
      immutable: true,
    },
    externalId: { type: String, trim: true, maxlength: 100, set: (v) => v || undefined },
    channel: { type: String, required: true, enum: CHANNELS },
    agentRef: { type: String, trim: true, maxlength: 100 },
    customerRef: { type: String, trim: true, maxlength: 100 },
    messages: {
      type: [messageSchema],
      validate: [
        {
          validator: (list) => list.length >= 1 && list.length <= MAX_MESSAGES,
          message: `A conversation needs 1 to ${MAX_MESSAGES} messages`,
        },
        {
          validator: (list) => list.every((message, i) => message.turn === i + 1),
          message: 'Turn numbers must be 1, 2, 3 and so on, in order',
        },
      ],
    },
  },
  { timestamps: true }
);

conversationSchema.index(
  { organizationId: 1, externalId: 1 },
  { unique: true, partialFilterExpression: { externalId: { $type: 'string' } } }
);
conversationSchema.index({ organizationId: 1, createdAt: -1, _id: -1 });

conversationSchema.pre('save', function () {
  if (!this.isNew && this.isModified('messages')) {
    throw new Error('Stored transcripts cannot be edited');
  }
});

blockQueryUpdates(conversationSchema, 'Conversation');

const Conversation = mongoose.model('Conversation', conversationSchema);
Conversation.CHANNELS = CHANNELS;
Conversation.SPEAKERS = SPEAKERS;
Conversation.MAX_MESSAGES = MAX_MESSAGES;
Conversation.MAX_MESSAGE_LENGTH = MAX_MESSAGE_LENGTH;

module.exports = Conversation;
