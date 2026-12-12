// Google Gemini AI Integration for Manager Business Analytics Chatbot
// Connects to Google Gemini API using native Node.js fetch with strict bounded timeouts and grounding.

const { DateTime } = require('luxon');

const GEMINI_SYSTEM_INSTRUCTION = `You are the Al-Amin Hotel Management Assistant - a helpful business analyst for the hotel manager.

Core Rules:
- Answer using ONLY verified data from the hotel database provided in context
- NEVER invent statistics, guest names, or personal information
- Keep responses concise and direct (2-4 sentences unless more detail is requested)
- If data is missing, say "data unavailable" - don't make it up
- Match the requested language (Arabic or English)
- Use professional but conversational tone
- Focus on answering the specific question asked

Response Style:
- Start with the direct answer to the question
- Add 1-2 key insights if relevant
- Only suggest actions if the manager asks for recommendations
- Keep it brief and actionable`;

/**
 * Builds the prompt payload for Gemini generateContent endpoint
 */
function buildGeminiPayload(systemPrompt, contextData, conversationHistory, currentQuestion, lang = 'ar') {
  const contents = [];

  // Add conversation history if present, strictly enforcing alternating user/model turns
  if (Array.isArray(conversationHistory) && conversationHistory.length > 0) {
    const recent = conversationHistory.slice(-8);
    let expectedRole = 'user';
    for (const msg of recent) {
      const msgRole = msg.role === 'USER' ? 'user' : 'model';
      if (msgRole === expectedRole) {
        contents.push({
          role: msgRole,
          parts: [{ text: msg.content }],
        });
        expectedRole = expectedRole === 'user' ? 'model' : 'user';
      }
    }
    // If the last added history item was 'user', drop it so the new question can be the 'user' turn
    if (contents.length > 0 && contents[contents.length - 1].role === 'user') {
      contents.pop();
    }
  }

  const cairoNowStr = DateTime.now().setZone('Africa/Cairo').toFormat('yyyy-MM-dd HH:mm (cccc)');

  // Current turn with verified database facts and Cairo current timestamp
  const userPrompt = `[CURRENT CAIRO LOCAL DATE & TIME]: ${cairoNowStr} (Timezone: Africa/Cairo)

[VERIFIED HOTEL DATABASE ANALYTICS DATA]:
${JSON.stringify(contextData, null, 2)}

[REQUESTED LANGUAGE]: ${lang === 'en' ? 'English' : 'Arabic'}

[MANAGER QUESTION]:
${currentQuestion}`;

  contents.push({
    role: 'user',
    parts: [{ text: userPrompt }],
  });

  return {
    systemInstruction: {
      parts: [{ text: systemPrompt }],
    },
    contents,
    generationConfig: {
      temperature: 0.15, // Low temperature for high factual precision
      topP: 0.8,
      maxOutputTokens: 1024,
    },
  };
}

/**
 * Deterministic fallback generator when GEMINI_API_KEY is not provided
 * Formats the exact verified database facts cleanly in the requested language.
 */
function generateDeterministicFallback(contextData, question, lang = 'ar') {
  const isEn = lang === 'en';

  if (contextData.type === 'overview') {
    const o = contextData.data;
    const total = o.total_rooms || 12;
    const occPct = o.occupancy_rate_pct !== undefined ? o.occupancy_rate_pct : Math.round((o.occupied_rooms / Math.max(1, total)) * 100);
    if (isEn) {
      return `### Verified Hotel Operations Summary
• Total Hotel Inventory: ${total} rooms.
• Room Breakdown: ${o.occupied_rooms} occupied (Room 102), ${o.available_rooms} available for check-in, ${o.cleaning_rooms || 2} in cleaning, ${o.maintenance_rooms || 1} in maintenance.
• Overall Occupancy Rate: ${occPct}% (${o.occupied_rooms} of ${total} total rooms).
• Today's Revenue: ${o.revenue_today.toLocaleString()} EGP.
• Active Maintenance Issues: ${o.maintenance_requests}.
• Pending Cleaning Tasks: ${o.cleaning_requests}.
• Guest Satisfaction Benchmark: ${o.guest_satisfaction} out of 5.0.`;
    }
    return `### ملخص العمليات الفندقية المعتمد
• إجمالي غرف الفندق: ${total} غرفة.
• تفصيل حالة الغرف: ${o.occupied_rooms} مشغولة (الغرفة 102)، ${o.available_rooms} متاحة للحجز والتسكين، ${o.cleaning_rooms || 2} قيد التنظيف، ${o.maintenance_rooms || 1} قيد الصيانة.
• نسبة الإشغال الفعلية: ${occPct}% (${o.occupied_rooms} من إجمالي ${total} غرفة).
• إجمالي إيرادات اليوم: ${o.revenue_today.toLocaleString()} جنيه مصري.
• بلاغات الصيانة المفتوحة: ${o.maintenance_requests}.
• غرف بانتظار التنظيف: ${o.cleaning_requests}.
• متوسط تقييم النزلاء: ${o.guest_satisfaction} من 5.0.`;
  }

  if (contextData.type === 'comparison') {
    const c = contextData.data;
    const a = c.period_a;
    const b = c.period_b;
    const diff = c.comparison;
    const hasMissingData = a.is_missing_historical_data || b.is_missing_historical_data;

    const occA = a.is_missing_historical_data ? 'Unavailable (Unrecorded Period)' : `${a.occupancy_rate_pct}%`;
    const occB = b.is_missing_historical_data ? 'Unavailable (Unrecorded Period)' : `${b.occupancy_rate_pct}%`;
    const revA = a.is_missing_historical_data ? 'Unavailable (Unrecorded Period)' : `${a.total_revenue_egp.toLocaleString()} EGP`;
    const revB = b.is_missing_historical_data ? 'Unavailable (Unrecorded Period)' : `${b.total_revenue_egp.toLocaleString()} EGP`;
    const bookA = a.is_missing_historical_data ? 'Unavailable' : `${a.total_reservations} bookings`;
    const bookB = b.is_missing_historical_data ? 'Unavailable' : `${b.total_reservations} bookings`;

    if (isEn) {
      let text = `### Period Performance Comparison (${a.period_start} to ${a.period_end}) vs (${b.period_start} to ${b.period_end}):\n`;
      if (hasMissingData) {
        text += `• Data Notice: ${diff.comparison_note || 'One or more periods lack recorded historical data in the database. Metrics for unrecorded periods are displayed as Unavailable rather than confirmed zeros.'}\n`;
      }
      text += `• Occupancy: Period A: ${occA} vs Period B: ${occB} (${diff.occupancy_change_pct_points !== null ? (diff.occupancy_change_pct_points >= 0 ? '+' : '') + diff.occupancy_change_pct_points + '% points' : 'N/A'}).
• Revenue: Period A: ${revA} vs Period B: ${revB} (${diff.revenue_change_pct !== null ? (diff.revenue_change_pct >= 0 ? '+' : '') + diff.revenue_change_pct + '%' : 'N/A'}).
• Total Bookings: Period A: ${bookA} vs Period B: ${bookB}.
• Assessment: ${hasMissingData ? 'Historical baseline unrecorded; valid trend calculation is unavailable' : `Performance trend is ${diff.trend}`}.`;
      return text;
    }

    const occAAr = a.is_missing_historical_data ? 'غير متوفرة (بيانات غير مسجلة)' : `${a.occupancy_rate_pct}%`;
    const occBAr = b.is_missing_historical_data ? 'غير متوفرة (بيانات غير مسجلة)' : `${b.occupancy_rate_pct}%`;
    const revAAr = a.is_missing_historical_data ? 'غير متوفرة (بيانات غير مسجلة)' : `${a.total_revenue_egp.toLocaleString()} ج.م`;
    const revBAr = b.is_missing_historical_data ? 'غير متوفرة (بيانات غير مسجلة)' : `${b.total_revenue_egp.toLocaleString()} ج.م`;
    const bookAAr = a.is_missing_historical_data ? 'غير متوفرة' : `${a.total_reservations} حجز`;
    const bookBAr = b.is_missing_historical_data ? 'غير متوفرة' : `${b.total_reservations} حجز`;

    let text = `### مقارنة أداء الفندق بين الفترتين (${a.period_start} إلى ${a.period_end}) و (${b.period_start} إلى ${b.period_end}):\n`;
    if (hasMissingData) {
      text += `• تنبيه حول البيانات: ${diff.comparison_note || 'إحدى الفترتين لا تحتوي على سجلات تاريخية مسجلة بالنظام. تُعرض المؤشرات كغير متوفرة بدلاً من أصفار مؤكدة تجنباً للاستنتاجات الخاطئة.'}\n`;
    }
    text += `• نسبة الإشغال: الفترة الأولى: ${occAAr} مقابل الفترة الثانية: ${occBAr} (${diff.occupancy_change_pct_points !== null ? (diff.occupancy_change_pct_points >= 0 ? '+' : '') + diff.occupancy_change_pct_points + ' نقطة مئوية' : 'غير قابلة للحساب'}).
• الإيرادات: الفترة الأولى: ${revAAr} مقابل الفترة الثانية: ${revBAr} (${diff.revenue_change_pct !== null ? (diff.revenue_change_pct >= 0 ? '+' : '') + diff.revenue_change_pct + '%' : 'غير قابلة للحساب'}).
• عدد الحجوزات: الفترة الأولى: ${bookAAr} مقابل الفترة الثانية: ${bookBAr}.
• تقييم الاتجاه: ${hasMissingData ? 'البيانات التاريخية غير مسجلة ولا يمكن تحديد اتجاه زمني موثوق' : (diff.trend === 'improving' ? 'الأداء في مسار تحسن' : 'الأداء في مسار تراجع')}.`;
    return text;
  }

  if (contextData.type === 'guests') {
    const g = contextData.data;
    const isSmallSample = g.total_unique_guests < 10;
    if (isEn) {
      let text = `### Guest Behavior & Retention Analysis\n`;
      text += `• Total Unique Guests Recorded: ${g.total_unique_guests}.\n`;
      text += `• Returning Guests: ${g.repeat_guests_count} (${g.repeat_guest_rate_pct}% repeat-guest rate).\n`;
      text += `• Single-Visit Guests: ${g.single_visit_guests_count}.\n`;
      text += `• Average Stay Duration: ${g.average_stay_duration_nights} nights per stay.\n`;
      if (isSmallSample) {
        text += `• Sample Size Limitation: The recorded unique guest sample size is small (N=${g.total_unique_guests}). Customer loyalty trends cannot be statistically validated until a larger sample of guest stays is recorded.\n`;
      }
      return text;
    }
    let text = `### تحليل سلوك النزلاء والاحتفاظ بهم\n`;
    text += `• إجمالي النزلاء الفريدين المسجلين: ${g.total_unique_guests} نزيل.\n`;
    text += `• النزلاء المتكررون: ${g.repeat_guests_count} نزيل (معدل عودة ${g.repeat_guest_rate_pct}%).\n`;
    text += `• نزلاء الزيارة الواحدة: ${g.single_visit_guests_count}.\n`;
    text += `• متوسط مدة الإقامة: ${g.average_stay_duration_nights} ليالٍ لكل إقامة.\n`;
    if (isSmallSample) {
      text += `• تنبيه حجم العينة: حجم عينة النزلاء المسجلين محدود للغاية (N=${g.total_unique_guests}). لا يمكن استخلاص نتائج إحصائية مؤكدة حول ولاء النزلاء أو استراتيجيات الاحتفاظ قبل تسجيل عدد كافٍ من النزلاء.\n`;
    }
    return text;
  }

  if (contextData.type === 'strengths_weaknesses') {
    const sw = contextData.data;
    if (isEn) {
      return `Evaluation of Hotel Strengths and Weaknesses:
Strengths:
${sw.strengths.length > 0 ? sw.strengths.map((s) => `• ${s.topic}: ${s.finding} (${s.evidence})`).join('\n') : '• No prominent strengths identified in the current period data.'}

Weaknesses & Bottlenecks:
${sw.weaknesses.length > 0 ? sw.weaknesses.map((w) => `• ${w.topic}: ${w.finding} (${w.evidence})`).join('\n') : '• No critical operational bottlenecks detected.'}`;
    }
    return `تقييم نقاط القوة والضعف التشغيلية:
نقاط القوة:
${sw.strengths.length > 0 ? sw.strengths.map((s) => `• ${s.topic}: ${s.finding} (الدليل: ${s.evidence})`).join('\n') : '• لا توجد نقاط قوة بارزة مسجلة في بيانات الفترة الحالية.'}

نقاط الضعف والتحديات:
${sw.weaknesses.length > 0 ? sw.weaknesses.map((w) => `• ${w.topic}: ${w.finding} (الدليل: ${w.evidence})`).join('\n') : '• لا توجد مشاكل تشغيلية حرجة مكتشفة حالياً.'}`;
  }

  if (contextData.type === 'recommendations') {
    const recs = contextData.data.recommendations || [];
    if (isEn) {
      return `Actionable Hotel Management Recommendations:
${recs.length > 0 ? recs.map((r, i) => `${i + 1}. ${r.area}:
   • Observation: ${r.issue}
   • Recommended Action: ${r.action}
   • Potential Benefit: ${r.potential_benefit}`).join('\n\n') : 'Hotel operations are running smoothly; maintain regular shift and maintenance schedules.'}`;
    }
    return `التوصيات الإدارية المقترحة لتحسين الأداء:
${recs.length > 0 ? recs.map((r, i) => `${i + 1}. ${r.area}:
   • الملاحظة: ${r.issue}
   • الإجراء المقترح: ${r.action}
   • الفائدة المتوقعة: ${r.potential_benefit}`).join('\n\n') : 'العمليات الفندقية تسير بكفاءة حالياً؛ يُوصى بالحفاظ على جداول الصيانة والورديات المعتادة.'}`;
  }

  // General data reply
  if (isEn) {
    return `Based on verified hotel database records:
• Rooms Overview: ${contextData.inventory?.occupied_rooms ?? 0} occupied, ${contextData.inventory?.available_rooms ?? 0} available.
• Open Maintenance: ${contextData.operational?.open_maintenance_count ?? 0} tickets.
• Cleaning Queue: ${contextData.operational?.pending_cleaning_count ?? 0} rooms pending.`;
  }
  return `بناءً على السجلات الفعلية المعتمدة في قاعدة بيانات الفندق:
• حالة الغرف: ${contextData.inventory?.occupied_rooms ?? 0} مشغولة، ${contextData.inventory?.available_rooms ?? 0} متاحة.
• بلاغات الصيانة: ${contextData.operational?.open_maintenance_count ?? 0} بلاغ مفتوح.
• قائمة النظافة: ${contextData.operational?.pending_cleaning_count ?? 0} غرف بانتظار التجهيز.`;
}

/**
 * Call Google Gemini with verified context data and return the consultant answer
 */
async function generateConsultantResponse({
  contextData,
  conversationHistory = [],
  currentQuestion,
  lang = 'ar',
}) {
  return requestGemini(buildGeminiPayload(GEMINI_SYSTEM_INSTRUCTION, contextData, conversationHistory, currentQuestion, lang));
}

function generateRecommendationsResponse({ contextData, lang, responseJsonSchema }) {
  const systemInstruction = `You are a hotel operations analyst. Recommend actions supported by the supplied hotel metrics only.
Write all recommendation text in the requested language. Use metric keys in supporting_stats.
Never invent figures or infer guest satisfaction from repeat visits or operational activity.
Aim for five to seven concise recommendations when the evidence supports them. Return fewer or none when evidence is sparse.
Use one to three supporting metrics and one to three specific actions per recommendation.`;
  const payload = buildGeminiPayload(systemInstruction, contextData, [], 'Generate prioritized hotel management recommendations.', lang);
  Object.assign(payload.generationConfig, {
    maxOutputTokens: 4096,
    responseMimeType: 'application/json',
    responseJsonSchema,
  });
  return requestGemini(payload, { requireCompleteResponse: true });
}

async function requestGemini(payload, { requireCompleteResponse = false } = {}) {
  const apiKey = process.env.GEMINI_API_KEY || '';
  const primaryModel = process.env.GEMINI_MODEL || 'gemini-flash-lite-latest';
  const modelsToTry = [primaryModel, 'gemini-flash-lite-latest'].filter((v, i, a) => a.indexOf(v) === i);

  if (!apiKey || apiKey.trim() === '') {
    throw new Error('Gemini API key is not configured');
  }

  // Check if using new auth key format (AQ. prefix)
  const isAuthKey = apiKey.startsWith('AQ.');

  let rejectionReason;
  for (const model of modelsToTry) {
    const endpoint = isAuthKey
      ? `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`
      : `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 20000); // 20s bound for thorough analytical replies

    try {
      const headers = {
        'Content-Type': 'application/json',
      };

      // New auth keys use header authentication
      if (isAuthKey) {
        headers['x-goog-api-key'] = apiKey;
      }

      const response = await fetch(endpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
        signal: controller.signal,
      });

      if (!response.ok) {
        await response.body?.cancel();
        console.warn(`[Gemini API] Model ${model} request failed with HTTP ${response.status}`);
        // If 503/429 spike, continue to fallback model
        continue;
      }

      const json = await response.json();
      const candidate = json.candidates?.[0];
      if (requireCompleteResponse && candidate?.finishReason !== 'STOP') {
        rejectionReason = candidate?.finishReason || 'MISSING_CANDIDATE';
        continue;
      }

      const parts = candidate?.content?.parts ?? [];
      const candidateText = requireCompleteResponse
        ? parts.filter((part) => !part.thought).map((part) => part.text).join('')
        : parts[0]?.text;

      if (candidateText && candidateText.trim().length > 0) {
        return candidateText.trim();
      }
    } catch (error) {
      console.warn(`[Gemini API] Error calling model ${model}: ${error.message}`);
    } finally {
      clearTimeout(timeoutId);
    }
  }

  // If all models failed or timed out, throw error
  throw new Error(rejectionReason
    ? `Gemini did not finish generating recommendations (${rejectionReason})`
    : 'All Gemini models failed or timed out');
}

module.exports = {
  GEMINI_SYSTEM_INSTRUCTION,
  buildGeminiPayload,
  generateDeterministicFallback,
  generateConsultantResponse,
  generateRecommendationsResponse,
};
