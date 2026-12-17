const { z, pagination } = require('./common');
const Conversation = require('../models/Conversation');

const ref = z.string().trim().min(1).max(100);

const message = z.strictObject({
  turn: z.number().int().min(1),
  speaker: z.enum(Conversation.SPEAKERS),
  // Checked for blankness but never trimmed: transcripts are stored as sent.
  text: z
    .string()
    .max(Conversation.MAX_MESSAGE_LENGTH)
    .refine((value) => value.trim().length > 0, { message: 'cannot be blank' }),
  sentAt: z.iso.datetime({ offset: true }).optional(),
});

// There is deliberately no update schema: transcripts cannot be edited.
const createConversation = z.strictObject({
  externalId: ref.optional(),
  channel: z.enum(Conversation.CHANNELS),
  agentRef: ref.optional(),
  customerRef: ref.optional(),
  messages: z
    .array(message)
    .min(1)
    .max(Conversation.MAX_MESSAGES)
    .refine((list) => list.every((m, i) => m.turn === i + 1), {
      message: 'turn numbers must be 1, 2, 3 and so on, in order',
    }),
});

const listConversations = z.strictObject({
  ...pagination,
  channel: z.enum(Conversation.CHANNELS).optional(),
});

module.exports = { createConversation, listConversations };
