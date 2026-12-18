const { askChatbot } = require('./chatbot.service');
const { tools } = require('./chatbot.tools');
const ChatConversation = require('./chatbot.model');

const HISTORY_LIMIT = 8; // آخر 8 رسايل بس بتروح كذاكرة
const isId = (v) => typeof v === 'string' && /^[a-f0-9]{24}$/i.test(v);
const titleOf = (text) => (text.length > 40 ? `${text.slice(0, 40)}…` : text);
const notFound = (res) =>
  res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Conversation not found.' } });

async function sendMessage(req, res) {
  const content = typeof req.body?.content === 'string' ? req.body.content.trim() : '';

  if (content.length < 1 || content.length > 500) {
    return res.status(400).json({
      error: { code: 'VALIDATION_ERROR', message: 'content must be 1 to 500 characters' },
    });
  }

  const staffId = req.auth.staff._id;
  const conversationId = req.body?.conversation_id;

  // لو فيه محادثة، لازم تكون بتاعة الموظفة نفسها
  let conversation = null;
  if (conversationId !== undefined && conversationId !== null && conversationId !== '') {
    if (!isId(conversationId)) return notFound(res);
    conversation = await ChatConversation.findOne({ _id: conversationId, staff_id: staffId }).lean();
    if (!conversation) return notFound(res);
  }

  let result;
  try {
    const history = conversation ? conversation.messages.slice(-HISTORY_LIMIT) : [];
    result = await askChatbot(content, { history, names: conversation?.guest_names ?? [] });
  } catch (err) {
    // بنسجل رسالة الخطأ بس، من غير أي مفاتيح أو بيانات
    console.error('chatbot error:', err.message);
    return res.status(503).json({
      error: { code: 'AI_UNAVAILABLE', message: 'The AI assistant is not available right now.' },
    });
  }

  // التخزين: لو فشل، الموظفة تاخد الرد برضه
  let savedId = null;
  try {
    const now = new Date();
    const userMsg = { role: 'user', content, ai_text: null, created_at: now };
    const botMsg = { role: 'assistant', content: result.answer, ai_text: result.masked, created_at: now };

    if (conversation) {
      await ChatConversation.updateOne(
        { _id: conversation._id, staff_id: staffId },
        {
          $set: { guest_names: result.names },
          $push: { messages: { $each: [userMsg, botMsg], $slice: -100 } },
        }
      );
      savedId = conversation._id;
    } else {
      const created = await ChatConversation.create({
        staff_id: staffId,
        title: titleOf(content),
        guest_names: result.names,
        messages: [userMsg, botMsg],
      });
      savedId = created._id;
    }
  } catch (err) {
    console.error('chat save failed:', err.message);
  }

  return res.status(200).json({
    data: { conversation_id: savedId ? String(savedId) : null, answer: result.answer },
  });
}

async function listConversations(req, res) {
  const rows = await ChatConversation.find({ staff_id: req.auth.staff._id })
    .sort({ updatedAt: -1 })
    .limit(20)
    .select('title updatedAt messages.role')
    .lean();

  return res.status(200).json({
    data: rows.map((c) => ({
      conversation_id: String(c._id),
      title: c.title,
      question_count: c.messages.filter((m) => m.role === 'user').length,
      updated_at: new Date(c.updatedAt).toISOString(),
    })),
  });
}

async function getConversation(req, res) {
  const { id } = req.params;
  if (!isId(id)) return notFound(res);

  const c = await ChatConversation.findOne({ _id: id, staff_id: req.auth.staff._id }).lean();
  if (!c) return notFound(res);

  return res.status(200).json({
    data: {
      conversation_id: String(c._id),
      title: c.title,
      updated_at: new Date(c.updatedAt).toISOString(),
      messages: c.messages.map((m) => ({
        role: m.role,
        content: m.content,
        created_at: new Date(m.created_at).toISOString(),
      })),
    },
  });
}

// أرقام كروت الصفحة (قراءة بس، بنفس أدوات الشات بوت)
async function getOverview(req, res) {
  try {
    const [rooms, cleaning, maintenance, revenue, arrivals, departures] = await Promise.all([
      tools.get_rooms.run({}),
      tools.get_cleaning_tasks.run({}),
      tools.get_maintenance_issues.run({}),
      tools.get_revenue.run({ period: 'today' }),
      tools.get_stays.run({ type: 'arriving_today' }),
      tools.get_stays.run({ type: 'departing_today' }),
    ]);

    return res.status(200).json({
      data: {
        available_rooms: rooms.counts_by_status.available,
        occupied_rooms: rooms.counts_by_status.occupied,
        cleaning_requests: cleaning.count,
        maintenance_requests: maintenance.count,
        payments_today_count: revenue.payments_count,
        revenue_today_egp: revenue.total_egp,
        departures_today: departures.count,
        arrivals_today: arrivals.count,
      },
    });
  } catch (err) {
    console.error('chatbot overview error:', err.message);
    return res.status(500).json({
      error: { code: 'SERVER_ERROR', message: 'Could not load the overview.' },
    });
  }
}

module.exports = { sendMessage, listConversations, getConversation, getOverview };