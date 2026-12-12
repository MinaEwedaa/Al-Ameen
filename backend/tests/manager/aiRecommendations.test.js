const request = require('supertest');
const app = require('../../src/app');
const { Room } = require('../../src/db/models');
const Recommendation = require('../../src/modules/manager/ai/recommendation.model');
const { RecommendationBatch } = Recommendation;
const { cleanupOldRecommendations } = require('../../src/modules/manager/ai/recommendations.service');
const { makeToken } = require('../helpers/managerAuth');

const BASE = '/api/v1/manager/ai/recommendations';
const example = {
  category: 'ROOM_MANAGEMENT',
  priority: 'HIGH',
  title: 'Review room availability',
  summary: 'Check whether available rooms can cover arrivals.',
  reason: 'Availability determines how many arrivals can be assigned rooms immediately.',
  expected_benefit: 'Fewer delays during room assignment.',
  supporting_stats: ['available_rooms'],
  suggested_actions: ['Compare ready rooms with scheduled arrivals.'],
};

function providerResponse(recommendations, finishReason = 'STOP') {
  return {
    ok: true,
    json: async () => ({
      candidates: [{ finishReason, content: { parts: [{ text: JSON.stringify({ recommendations }) }] } }],
    }),
  };
}

describe('manager AI recommendations', () => {
  let auth;
  let provider;
  let previousKey;

  beforeEach(async () => {
    await Promise.all([Recommendation.deleteMany({}), RecommendationBatch.deleteMany({}), Room.deleteMany({})]);
    auth = { Authorization: `Bearer ${(await makeToken()).token}` };
    previousKey = process.env.GEMINI_API_KEY;
    process.env.GEMINI_API_KEY = 'test-key';
    provider = jest.spyOn(global, 'fetch');
  });

  afterEach(() => {
    jest.restoreAllMocks();
    if (previousKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = previousKey;
  });

  async function addAvailableRoom(number) {
    await Room.create({
      room_number: number, room_type: 'single', floor: 1,
      price_per_night: 100000, half_day_price: 30000, status: 'available',
    });
  }

  test('generates from current metrics, refreshes, and persists reviewed or later status', async () => {
    await addAvailableRoom('101');
    provider.mockImplementation(async (_url, options) => {
      const payload = JSON.parse(options.body);
      expect(payload.generationConfig).toMatchObject({ maxOutputTokens: 4096, responseMimeType: 'application/json' });
      expect(payload.generationConfig.responseJsonSchema.properties.recommendations.items.properties.supporting_stats.items.enum)
        .toContain('available_rooms');
      const prompt = payload.contents[0].parts[0].text;
      expect(prompt).not.toContain('guest_satisfaction');
      expect(prompt.match(/"available_rooms"/g)).toHaveLength(1);
      const arabic = prompt.includes('[REQUESTED LANGUAGE]: Arabic');
      return providerResponse([{ ...example, title: arabic ? 'مراجعة الغرف المتاحة' : example.title }]);
    });

    const first = await request(app).get(`${BASE}?lang=en`).set(auth).expect(200);
    expect(first.body.data[0]).toMatchObject({ title: example.title, supporting_stats: ['Available rooms: 1'] });
    expect(first.body.meta.generated_at).toBeTruthy();

    await addAvailableRoom('102');
    const refreshed = await request(app).post(`${BASE}/refresh?lang=en`).set(auth).expect(200);
    const { recommendation_id: id } = refreshed.body.data[0];
    expect(id).toMatch(/^[a-f0-9]{24}$/);
    expect(id).not.toBe(first.body.data[0].recommendation_id);
    expect(refreshed.body.data[0].supporting_stats).toEqual(['Available rooms: 2']);

    for (const status of ['LATER', 'REVIEWED']) {
      const patch = await request(app).patch(`${BASE}/${id}`).set(auth)
        .send({ review_status: status, manager_notes: ' Check arrivals ' }).expect(200);
      expect(patch.body.data).toMatchObject({ recommendation_id: id, review_status: status, manager_notes: 'Check arrivals' });
      const saved = await request(app).get(`${BASE}?lang=en`).set(auth).expect(200);
      expect(saved.body.data[0]).toMatchObject({ recommendation_id: id, review_status: status, manager_notes: 'Check arrivals' });
    }

    const arabic = await request(app).get(`${BASE}?lang=ar`).set(auth).expect(200);
    expect(arabic.body.data[0]).toMatchObject({ title: 'مراجعة الغرف المتاحة', supporting_stats: ['الغرف المتاحة: ٢'] });
    expect(provider).toHaveBeenCalledTimes(3);
  });

  test.each(['invalid metric', 'malformed JSON', 'truncation', 'provider failure', 'database failure'])(
    'keeps the previous batch on %s and allows another refresh',
    async (failure) => {
      provider.mockResolvedValue(providerResponse([example]));
      const first = await request(app).post(`${BASE}/refresh?lang=en`).set(auth).expect(200);
      if (failure === 'invalid metric') {
        provider.mockResolvedValue(providerResponse([example, { ...example, supporting_stats: ['guest_satisfaction'] }]));
      } else if (failure === 'malformed JSON') {
        provider.mockResolvedValue({
          ok: true,
          json: async () => ({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: '{"recommendations":[' }] } }] }),
        });
      } else if (failure === 'truncation') {
        provider.mockResolvedValue(providerResponse([example], 'MAX_TOKENS'));
      } else if (failure === 'provider failure') {
        provider.mockResolvedValue({ ok: false, status: 503 });
      } else {
        jest.spyOn(RecommendationBatch, 'create').mockRejectedValueOnce(new Error('database write failed'));
      }

      const status = failure === 'database failure' ? 500 : 503;
      const failed = await request(app).post(`${BASE}/refresh?lang=en`).set(auth).expect(status);
      expect(failed.body.error.code).toBe(status === 500 ? 'SERVER_ERROR' : 'AI_UNAVAILABLE');
      expect(await RecommendationBatch.countDocuments()).toBe(1);
      const latest = await request(app).get(`${BASE}?lang=en`).set(auth).expect(200);
      expect(latest.body).toEqual(first.body);

      provider.mockResolvedValue(providerResponse([example]));
      await request(app).post(`${BASE}/refresh?lang=en`).set(auth).expect(200);
    }
  );

  test('serves and reviews a legacy record and preserves an intentional empty batch', async () => {
    const legacy = await Recommendation.create({ ...example, language: 'en' });
    const id = String(legacy._id);
    const first = await request(app).get(`${BASE}?lang=en`).set(auth).expect(200);
    expect(first.body.data[0].recommendation_id).toBe(id);
    await request(app).patch(`${BASE}/${id}`).set(auth).send({ review_status: 'LATER' }).expect(200);
    await request(app).patch(`${BASE}/undefined`).set(auth).send({ review_status: 'LATER' }).expect(404);

    provider.mockResolvedValue(providerResponse([]));
    const empty = await request(app).post(`${BASE}/refresh?lang=en`).set(auth).expect(200);
    expect(empty.body).toEqual({ data: [], meta: { generated_at: expect.any(String) } });
    const saved = await request(app).get(`${BASE}?lang=en`).set(auth).expect(200);
    expect(saved.body).toEqual(empty.body);
    expect(provider).toHaveBeenCalledTimes(1);
  });

  test('reports a retryable error on first load when Gemini cannot generate recommendations', async () => {
    delete process.env.GEMINI_API_KEY;
    const failure = await request(app).get(`${BASE}?lang=en`).set(auth).expect(503);
    expect(failure.body.error.code).toBe('AI_UNAVAILABLE');
    expect(await RecommendationBatch.countDocuments()).toBe(0);
    process.env.GEMINI_API_KEY = 'test-key';
    provider.mockResolvedValue(providerResponse([example]));
    await request(app).get(`${BASE}?lang=en`).set(auth).expect(200);
  });

  test('keeps the latest two batches only in the refreshed language', async () => {
    const dates = [new Date(1000), new Date(2000), new Date(3000)];
    await RecommendationBatch.insertMany(['ar', 'en'].flatMap((language) =>
      dates.map((generated_at) => ({ language, generated_at, items: [] }))
    ));
    await cleanupOldRecommendations('en');
    expect(await RecommendationBatch.countDocuments({ language: 'ar' })).toBe(3);
    const retained = await RecommendationBatch.find({ language: 'en' }).sort('generated_at').lean();
    expect(retained.map(({ generated_at }) => generated_at)).toEqual(dates.slice(1));
  });
});
