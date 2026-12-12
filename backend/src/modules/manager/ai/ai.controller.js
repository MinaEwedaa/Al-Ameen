// Manager AI Assistant Controller
const aiService = require('./ai.service');
const recommendationsService = require('./recommendations.service');

async function getOverview(req, res, next) {
  try {
    const data = await aiService.getOverview();
    res.json({ data });
  } catch (err) {
    next(err);
  }
}

async function listConversations(req, res, next) {
  try {
    const managerId = req.staff._id;
    const data = await aiService.listConversations(managerId);
    res.json({ data });
  } catch (err) {
    next(err);
  }
}

async function createConversation(req, res, next) {
  try {
    const managerId = req.staff._id;
    const lang = req.query.lang || 'ar';
    const data = await aiService.createConversation(managerId, lang);
    res.status(201).json({ data });
  } catch (err) {
    next(err);
  }
}

async function getConversation(req, res, next) {
  try {
    const managerId = req.staff._id;
    const { id } = req.params;
    const data = await aiService.getConversationById(id, managerId);
    res.json({ data });
  } catch (err) {
    next(err);
  }
}

async function postMessage(req, res, next) {
  try {
    const managerId = req.staff._id;
    const { id } = req.params;
    const { content } = req.body || {};
    const lang = req.query.lang || 'ar';

    const data = await aiService.postMessage({
      conversationId: id,
      managerId,
      content,
      lang,
    });

    res.status(201).json({ data });
  } catch (err) {
    console.error('[AI Controller] postMessage error:', err.message, err.stack);
    next(err);
  }
}

function serializeRecommendation(item) {
  return { ...item, recommendation_id: String(item._id) };
}

function sendRecommendations(res, { items, generatedAt }) {
  res.json({
    data: items.map(serializeRecommendation),
    meta: { generated_at: generatedAt },
  });
}

async function getRecommendations(req, res, next) {
  try {
    const lang = req.query.lang || 'ar';
    const recommendations = await recommendationsService.getLatestRecommendations(lang);
    sendRecommendations(res, recommendations);
  } catch (err) {
    next(err);
  }
}

async function refreshRecommendations(req, res, next) {
  try {
    const lang = req.query.lang === 'en' ? 'en' : 'ar';
    const recommendations = await recommendationsService.generateRecommendations(lang);

    // Cleanup old recommendations in the background
    recommendationsService.cleanupOldRecommendations(lang).catch((err) => {
      console.error('[Recommendations] Cleanup failed:', err);
    });

    sendRecommendations(res, recommendations);
  } catch (err) {
    next(err);
  }
}

async function updateRecommendation(req, res, next) {
  try {
    const { id } = req.params;
    const { review_status, manager_notes } = req.body || {};

    const recommendation = await recommendationsService.reviewRecommendation(id, {
      review_status,
      manager_notes,
    });

    res.json({ data: serializeRecommendation(recommendation) });
  } catch (err) {
    next(err);
  }
}

module.exports = {
  getOverview,
  listConversations,
  createConversation,
  getConversation,
  postMessage,
  getRecommendations,
  refreshRecommendations,
  updateRecommendation,
};
