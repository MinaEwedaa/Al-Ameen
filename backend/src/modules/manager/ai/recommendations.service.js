const { isObjectIdOrHexString } = require('mongoose');
const Recommendation = require('./recommendation.model');
const { RecommendationBatch } = Recommendation;
const analytics = require('./analytics.service');
const { generateRecommendationsResponse } = require('./gemini.service');
const { AppError, E } = require('../../../utils/errors');

const MAX_RECOMMENDATIONS = 7;
const MAX_LIST_ITEMS = 3;
const CATEGORIES = Recommendation.schema.path('category').enumValues;
const PRIORITIES = Recommendation.schema.path('priority').enumValues;
const TEXT_FIELDS = ['title', 'summary', 'reason', 'expected_benefit'];
const activeGenerations = new Map();

function getRecommendationMetrics(overview, operational, guests) {
  const metrics = [
    ['total_rooms', overview.total_rooms, 'Total rooms', 'إجمالي الغرف'],
    ['occupied_rooms', overview.occupied_rooms, 'Occupied rooms', 'الغرف المشغولة'],
    ['available_rooms', overview.available_rooms, 'Available rooms', 'الغرف المتاحة'],
    ['cleaning_rooms', overview.cleaning_rooms, 'Rooms being cleaned', 'الغرف قيد التنظيف'],
    ['maintenance_rooms', overview.maintenance_rooms, 'Rooms in maintenance', 'الغرف قيد الصيانة'],
    ['occupancy_pct', overview.total_rooms > 0 ? overview.occupancy_of_total_pct : null, 'Room occupancy (%)', 'إشغال الغرف (%)'],
    ['revenue_today_egp', overview.revenue_today, 'Revenue today (EGP)', 'إيرادات اليوم (جنيه مصري)'],
    ['open_maintenance', operational.open_maintenance_count, 'Open maintenance requests', 'طلبات الصيانة المفتوحة'],
    ['urgent_maintenance', operational.open_maintenance_by_priority.urgent, 'Urgent maintenance requests', 'طلبات الصيانة العاجلة'],
    ['pending_cleaning', operational.pending_cleaning_count, 'Pending cleaning tasks', 'مهام التنظيف المعلقة'],
    ['recorded_guests', guests.total_unique_guests, 'Unique recorded guests', 'عدد النزلاء المسجلين دون تكرار'],
    ['repeat_guest_pct', guests.sample_size_assessment.is_statistically_significant ? guests.repeat_guest_rate_pct : null, 'Repeat guests (%)', 'النزلاء المتكررون (%)'],
  ];
  return new Map(metrics.filter(([, value]) => Number.isFinite(value))
    .map(([key, value, en, ar]) => [key, { value, en, ar }]));
}

function recommendationResponseSchema(metricKeys) {
  const text = { type: 'string' };
  const properties = {
    category: { ...text, enum: CATEGORIES },
    priority: { ...text, enum: PRIORITIES },
    title: text,
    summary: text,
    reason: text,
    expected_benefit: text,
    supporting_stats: { type: 'array', minItems: 1, maxItems: MAX_LIST_ITEMS, items: { ...text, enum: metricKeys } },
    suggested_actions: { type: 'array', minItems: 1, maxItems: MAX_LIST_ITEMS, items: text },
  };
  return {
    type: 'object',
    properties: {
      recommendations: {
        type: 'array',
        maxItems: MAX_RECOMMENDATIONS,
        items: { type: 'object', properties, required: Object.keys(properties) },
      },
    },
    required: ['recommendations'],
  };
}

function parseRecommendations(text, metrics, language) {
  let items;
  try {
    items = JSON.parse(text)?.recommendations;
  } catch {
    throw new Error('Gemini returned malformed recommendation JSON');
  }
  if (!Array.isArray(items) || items.length > MAX_RECOMMENDATIONS) {
    throw new Error('Gemini returned an invalid recommendation batch');
  }

  const formatter = new Intl.NumberFormat(language === 'ar' ? 'ar-EG' : 'en-EG');
  const isText = (value) => typeof value === 'string' && value.trim().length > 0;
  const isList = (value) => Array.isArray(value) && value.length >= 1 && value.length <= MAX_LIST_ITEMS;

  return items.map((item, index) => {
    if (
      !item ||
      !CATEGORIES.includes(item.category) ||
      !PRIORITIES.includes(item.priority) ||
      !TEXT_FIELDS.every((field) => isText(item[field])) ||
      !isList(item.supporting_stats) ||
      !item.supporting_stats.every((key) => metrics.has(key)) ||
      !isList(item.suggested_actions) ||
      !item.suggested_actions.every(isText)
    ) {
      throw new Error(`Gemini returned an invalid recommendation at position ${index + 1}`);
    }

    return {
      category: item.category,
      priority: item.priority,
      ...Object.fromEntries(TEXT_FIELDS.map((field) => [field, item[field].trim()])),
      supporting_stats: [...new Set(item.supporting_stats)].map((key) => {
        const metric = metrics.get(key);
        return `${metric[language]}: ${formatter.format(metric.value)}`;
      }),
      suggested_actions: item.suggested_actions.map((action) => action.trim()),
    };
  });
}

function sortRecommendations(items) {
  return items.sort((a, b) => PRIORITIES.indexOf(a.priority) - PRIORITIES.indexOf(b.priority));
}

function batchResult(batch) {
  const { items, generated_at, language } = batch;
  return {
    items: sortRecommendations(items.map((item) => ({ ...item, generated_at, language }))),
    generatedAt: generated_at,
  };
}

async function createRecommendationBatch(language) {
  const [overview, operational, guests] = await Promise.all([
    analytics.getOverviewSnapshot(),
    analytics.getOperationalHealth(),
    analytics.getGuestBehaviorAnalysis(),
  ]);
  const metrics = getRecommendationMetrics(overview, operational, guests);
  const contextData = Object.fromEntries([...metrics].map(([key, { value }]) => [key, value]));

  let items;
  try {
    const response = await generateRecommendationsResponse({
      contextData,
      lang: language,
      responseJsonSchema: recommendationResponseSchema([...metrics.keys()]),
    });
    items = parseRecommendations(response, metrics, language);
  } catch (error) {
    console.warn('[Recommendations] Generation failed:', error.message);
    throw new AppError(503, 'AI_UNAVAILABLE', 'Recommendations could not be generated. Please try again.');
  }

  // A single document publishes the whole batch atomically on standalone MongoDB and replica sets.
  const batch = await RecommendationBatch.create({ items, language });
  return batchResult(batch.toObject());
}

function generateRecommendations(lang = 'ar') {
  const language = lang === 'en' ? 'en' : 'ar';
  if (!activeGenerations.has(language)) {
    activeGenerations.set(language, createRecommendationBatch(language)
      .finally(() => activeGenerations.delete(language)));
  }
  return activeGenerations.get(language);
}

async function getLatestRecommendations(lang = 'ar') {
  const language = lang === 'en' ? 'en' : 'ar';
  const batch = await RecommendationBatch.findOne({ language })
    .sort({ generated_at: -1, _id: -1 })
    .lean();
  if (batch) return batchResult(batch);

  // Existing installations may still have recommendations stored as individual documents.
  const latest = await Recommendation.findOne({ language })
    .sort({ generated_at: -1 })
    .select('generated_at')
    .lean();
  if (!latest) return generateRecommendations(language);

  const items = await Recommendation.find({ language, generated_at: latest.generated_at })
    .sort({ review_status: 1 })
    .lean();
  return { items: sortRecommendations(items), generatedAt: latest.generated_at };
}

async function reviewRecommendation(recommendationId, { review_status, manager_notes }) {
  if (!isObjectIdOrHexString(recommendationId)) {
    throw E.notFound('Recommendation not found');
  }
  if (!['REVIEWED', 'LATER'].includes(review_status)) {
    throw E.validation('review_status must be REVIEWED or LATER', { field: 'review_status' });
  }
  if (manager_notes != null && (typeof manager_notes !== 'string' || manager_notes.length > 500)) {
    throw E.validation('manager_notes must be text up to 500 characters', { field: 'manager_notes' });
  }

  const review = { review_status, manager_notes: manager_notes?.trim() || null, reviewed_at: new Date() };
  const batch = await RecommendationBatch.findOneAndUpdate(
    { 'items._id': recommendationId },
    { $set: Object.fromEntries(Object.entries(review).map(([key, value]) => [`items.$.${key}`, value])) },
    { returnDocument: 'after', runValidators: true }
  ).lean();
  if (batch) {
    const id = String(recommendationId).toLowerCase();
    const item = batch.items.find(({ _id }) => String(_id) === id);
    return { ...item, language: batch.language, generated_at: batch.generated_at };
  }

  const legacy = await Recommendation.findByIdAndUpdate(
    recommendationId, { $set: review }, { returnDocument: 'after', runValidators: true }
  ).lean();
  if (!legacy) throw E.notFound('Recommendation not found');
  return legacy;
}

async function cleanupOldRecommendations(language) {
  // A later cleanup can only remove batches older than the two newest it observed.
  const expired = await RecommendationBatch.find({ language })
    .sort({ generated_at: -1, _id: -1 })
    .skip(2)
    .select('_id')
    .lean();
  if (expired.length) {
    await RecommendationBatch.deleteMany({ _id: { $in: expired.map(({ _id }) => _id) } });
  }
}

module.exports = {
  generateRecommendations,
  getLatestRecommendations,
  reviewRecommendation,
  cleanupOldRecommendations,
};
