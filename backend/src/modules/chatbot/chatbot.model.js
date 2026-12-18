const { Schema, model, models } = require('mongoose');

const THIRTY_DAYS = 30 * 24 * 60 * 60;

const messageSchema = new Schema(
  {
    role: { type: String, enum: ['user', 'assistant'], required: true },
    content: { type: String, required: true, maxlength: 20000 }, // زي ما بيظهر للموظفة
    ai_text: { type: String, default: null }, // نسخة الرد بالرموز، هي اللي بتروح لجوجل كذاكرة
    created_at: { type: Date, default: Date.now },
  },
  { _id: false }
);

const conversationSchema = new Schema(
  {
    staff_id: { type: Schema.Types.ObjectId, ref: 'Staff', required: true },
    title: { type: String, required: true, trim: true },
    guest_names: { type: [String], default: [] }, // عشان الرموز تفضل ثابتة في نفس المحادثة
    messages: { type: [messageSchema], default: [] },
  },
  { timestamps: true }
);

conversationSchema.index({ staff_id: 1, updatedAt: -1 });
conversationSchema.index({ updatedAt: 1 }, { expireAfterSeconds: THIRTY_DAYS });

module.exports = models.ChatConversation || model('ChatConversation', conversationSchema);