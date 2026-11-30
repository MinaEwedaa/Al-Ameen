// Manager AI Recommendations Service
// Generates AI-powered business recommendations based on hotel analytics

const { DateTime } = require('luxon');
const Recommendation = require('./recommendation.model');
const analytics = require('./analytics.service');
const { generateConsultantResponse } = require('./gemini.service');
const { ZONE } = require('../../../utils/time');
const { E } = require('../../../utils/errors');

const RECOMMENDATIONS_PROMPT = {
  ar: `بناءً على بيانات الفندق التالية، قدم 5-7 توصيات عملية لتحسين الأداء. لكل توصية:
- حدد الفئة (HOUSEKEEPING, MAINTENANCE, FRONT_DESK, FINANCE, GUEST_SATISFACTION, ROOM_MANAGEMENT)
- حدد الأولوية (HIGH, MEDIUM, LOW)
- اكتب عنوان واضح ومختصر
- اكتب ملخص (جملة واحدة)
- اشرح السبب (2-3 جمل)
- اذكر الفائدة المتوقعة
- أضف 2-3 إحصائيات داعمة من البيانات
- اقترح 2-3 إجراءات محددة

استخدم العربية الفصحى المهنية. المصطلحات التقنية يمكن أن تبقى بالإنجليزية حسب الممارسات المتعارف عليها.

رد بصيغة JSON مباشرة بدون markdown:
{
  "recommendations": [
    {
      "category": "HOUSEKEEPING",
      "priority": "HIGH",
      "title": "...",
      "summary": "...",
      "reason": "...",
      "expected_benefit": "...",
      "supporting_stats": ["...", "..."],
      "suggested_actions": ["...", "..."]
    }
  ]
}`,
  en: `Based on the following hotel data, provide 5-7 actionable business recommendations. For each:
- Specify category (HOUSEKEEPING, MAINTENANCE, FRONT_DESK, FINANCE, GUEST_SATISFACTION, ROOM_MANAGEMENT)
- Set priority (HIGH, MEDIUM, LOW)
- Write a clear, concise title
- Write a one-sentence summary
- Explain the reason (2-3 sentences)
- State the expected benefit
- Include 2-3 supporting statistics from the data
- Suggest 2-3 specific actions

Use professional executive English.

Respond with direct JSON without markdown:
{
  "recommendations": [
    {
      "category": "HOUSEKEEPING",
      "priority": "HIGH",
      "title": "...",
      "summary": "...",
      "reason": "...",
      "expected_benefit": "...",
      "supporting_stats": ["...", "..."],
      "suggested_actions": ["...", "..."]
    }
  ]
}`
};

/**
 * Parse Gemini's response and extract recommendations JSON
 */
function parseRecommendationsResponse(text) {
  if (!text) throw new Error('Empty response from AI');

  // Try to find JSON in the response
  let jsonText = text.trim();

  // Remove markdown code blocks if present
  jsonText = jsonText.replace(/```json\s*/g, '').replace(/```\s*/g, '');

  // Try to find JSON object
  const jsonMatch = jsonText.match(/\{[\s\S]*"recommendations"[\s\S]*\}/);
  if (jsonMatch) {
    jsonText = jsonMatch[0];
  }

  try {
    const parsed = JSON.parse(jsonText);
    if (!parsed.recommendations || !Array.isArray(parsed.recommendations)) {
      throw new Error('Invalid recommendations format');
    }
    return parsed.recommendations;
  } catch (error) {
    console.error('[Recommendations] Failed to parse AI response:', error.message);
    console.error('[Recommendations] Response text:', text.substring(0, 500));
    throw new Error('Failed to parse AI recommendations');
  }
}

/**
 * Generate recommendations using Gemini AI based on current hotel analytics
 */
async function generateRecommendations(lang = 'ar') {
  const language = lang === 'en' ? 'en' : 'ar';

  // Gather comprehensive analytics data
  const [overview, inventory, operational, strengths, guestBehavior] = await Promise.all([
    analytics.getOverviewSnapshot(),
    analytics.getRoomInventoryDetails(),
    analytics.getOperationalHealth(),
    analytics.getStrengthsAndWeaknesses(),
    analytics.getGuestBehaviorAnalysis(),
  ]);

  const cairoNow = DateTime.now().setZone(ZONE);
  const contextData = {
    current_date: cairoNow.toFormat('yyyy-MM-dd'),
    overview,
    inventory,
    operational,
    strengths: strengths.strengths,
    weaknesses: strengths.weaknesses,
    guest_behavior: guestBehavior,
  };

  const prompt = RECOMMENDATIONS_PROMPT[language];
  const contextJson = JSON.stringify(contextData, null, 2);
  const fullPrompt = `${prompt}\n\n=== Hotel Analytics Data ===\n${contextJson}`;

  // Call Gemini AI
  const aiResponse = await generateConsultantResponse({
    contextData,
    conversationHistory: [],
    currentQuestion: fullPrompt,
    lang: language,
  });

  // Parse the AI response
  const recommendationsData = parseRecommendationsResponse(aiResponse);

  // Save to database
  const generatedAt = new Date();
  const savedRecommendations = [];

  for (const rec of recommendationsData) {
    const recommendation = await Recommendation.create({
      category: rec.category,
      priority: rec.priority || 'MEDIUM',
      title: rec.title,
      summary: rec.summary,
      reason: rec.reason,
      expected_benefit: rec.expected_benefit,
      supporting_stats: rec.supporting_stats || [],
      suggested_actions: rec.suggested_actions || [],
      review_status: 'NEW',
      language,
      generated_at: generatedAt,
    });
    savedRecommendations.push(recommendation);
  }

  return savedRecommendations;
}

/**
 * Get the latest recommendations for a language
 */
async function getLatestRecommendations(lang = 'ar') {
  const language = lang === 'en' ? 'en' : 'ar';

  // Get the most recent generation batch
  const latest = await Recommendation.findOne({ language })
    .sort({ generated_at: -1 })
    .select('generated_at')
    .lean();

  if (!latest) {
    // No recommendations yet, generate new ones
    return generateRecommendations(language);
  }

  // Get all recommendations from the latest batch
  const recommendations = await Recommendation.find({
    language,
    generated_at: latest.generated_at,
  })
    .sort({ priority: -1, review_status: 1 })
    .lean();

  return recommendations;
}

/**
 * Update a recommendation's review status and notes
 */
async function reviewRecommendation(recommendationId, reviewData) {
  const recommendation = await Recommendation.findById(recommendationId);
  if (!recommendation) {
    throw E.notFound('Recommendation not found');
  }

  const { review_status, manager_notes } = reviewData;

  if (!['REVIEWED', 'LATER'].includes(review_status)) {
    throw E.validation('review_status must be REVIEWED or LATER', { field: 'review_status' });
  }

  if (manager_notes && manager_notes.length > 500) {
    throw E.validation('manager_notes too long (max 500 characters)', { field: 'manager_notes' });
  }

  recommendation.review_status = review_status;
  recommendation.manager_notes = manager_notes?.trim() || null;
  recommendation.reviewed_at = new Date();

  await recommendation.save();
  return recommendation;
}

/**
 * Delete old recommendations (keep only latest 2 generations per language)
 */
async function cleanupOldRecommendations() {
  for (const lang of ['ar', 'en']) {
    const generations = await Recommendation.distinct('generated_at', { language: lang })
      .sort({ generated_at: -1 });

    if (generations.length > 2) {
      const oldGenerations = generations.slice(2);
      await Recommendation.deleteMany({
        language: lang,
        generated_at: { $in: oldGenerations },
      });
    }
  }
}

module.exports = {
  generateRecommendations,
  getLatestRecommendations,
  reviewRecommendation,
  cleanupOldRecommendations,
};
