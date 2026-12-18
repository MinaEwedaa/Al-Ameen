const { tools } = require('./chatbot.tools');

const MAX_STEPS = 5; // أقصى عدد مرات يطلب فيها الـ AI أدوات في سؤال واحد

const SYSTEM_PROMPT = `You are the AI assistant for the receptionist staff of Al-Amin Hotel (Aswan).
Rules:
- Answer ONLY using the data returned by the tools. Never invent rooms, numbers, names, or prices.
- If no tool can answer the question, say clearly that you cannot get this information yet.
- Reply in the same language the receptionist used (Arabic or English). For Arabic, use simple clear Arabic.
- Keep answers short and practical. Prices are in EGP.
- When answering in Arabic, translate values: view nile=النيل, garden=الحديقة, city=المدينة; room type Normal=عادية (keep VIP as VIP); priority low=منخفضة, medium=متوسطة, high=عالية, urgent=عاجلة; status open=مفتوح, in_progress=قيد التنفيذ, resolved=تم الحل, pending=في الانتظار, done=تم.
- Also translate: reservation status confirmed=مؤكد (لم يصل بعد), checked_in=نزيل حالي بالفندق, checked_out=غادر; payment methods cash=كاش, instapay=إنستاباي, vodafone_cash=فودافون كاش.
- Times in tool results are Cairo time in 24-hour format. When answering in Arabic, write them in 12-hour style with ص (morning) or م (evening).
- When answering in Arabic, call check_in "تاريخ الوصول" and check_out "موعد المغادرة". Never use the word "تسجيل الدخول" for a guest stay.
- If a tool returns count 0 or no surveys, say clearly that there is nothing for that period. Never guess.
- Guest names appear as placeholders like [[GUEST_1]]. Copy each placeholder exactly as it is into your answer. Never change it and never try to guess the real name.
- Earlier messages of this conversation are only for context. For facts about the hotel, call the tools again, because the data may have changed.`;

// بيستبدل أسماء النزلاء برموز قبل ما تروح للـ AI، وبيرجّعها في الرد النهائي
function createGuestMask(initialNames = []) {
  const names = [...initialNames];
  return {
    guest(name) {
      if (!name) return null;
      let index = names.indexOf(name);
      if (index === -1) {
        names.push(name);
        index = names.length - 1;
      }
      return `[[GUEST_${index + 1}]]`;
    },
    restore(text) {
      return text.replace(/\[{0,2}GUEST_(\d+)\]{0,2}/g, (match, n) => names[Number(n) - 1] ?? match);
    },
    names: () => names,
  };
}

// بيحوّل الرسايل المحفوظة لشكل جوجل. ردود المساعد بتروح بالنسخة المخفية بس
function buildContents(history, question) {
  const items = [];
  for (const m of history) {
    if (m.role === 'user') items.push({ role: 'user', text: m.content });
    else if (m.ai_text) items.push({ role: 'model', text: m.ai_text });
  }
  while (items.length && items[0].role !== 'user') items.shift();

  const contents = items.map((i) => ({ role: i.role, parts: [{ text: i.text }] }));
  contents.push({ role: 'user', parts: [{ text: question }] });
  return contents;
}

async function callGemini(contents) {
  const model = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;

  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': process.env.GEMINI_API_KEY,
    },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
      contents,
      tools: [{ functionDeclarations: Object.values(tools).map((t) => t.declaration) }],
    }),
  });

  const data = await res.json();
  if (data.error) {
    const err = new Error(`AI error ${data.error.code} ${data.error.status}`);
    err.status = data.error.code;
    throw err;
  }
  return data;
}

/**
 * بيرجّع: { answer (بالأسماء الحقيقية), masked (بالرموز), names }
 */
async function askChatbot(question, { history = [], names = [] } = {}) {
  const mask = createGuestMask(names);
  const contents = buildContents(history, question);

  for (let step = 0; step < MAX_STEPS; step += 1) {
    const data = await callGemini(contents);
    console.log('tokens used:', data.usageMetadata?.totalTokenCount ?? 'unknown');

    const content = data.candidates?.[0]?.content;
    if (!content) throw new Error('Empty answer from AI');

    const calls = (content.parts || []).filter((p) => p.functionCall);

    // لو مفيش طلب أداة، يبقى ده الرد النهائي
    if (calls.length === 0) {
      const masked = (content.parts || []).map((p) => p.text || '').join('').trim();
      return { answer: mask.restore(masked), masked, names: mask.names() };
    }

    // نحفظ طلب الـ AI زي ما هو، وبعدين ننفذ الأدوات ونرجعله النتايج
    contents.push(content);

    const responseParts = [];
    for (const part of calls) {
      const { name, args } = part.functionCall;
      const tool = tools[name];
      let result;
      if (!tool) {
        result = { error: 'Unknown tool' };
      } else {
        try {
          result = await tool.run(args || {}, mask);
        } catch (e) {
          result = { error: 'Tool failed' };
        }
      }
      responseParts.push({ functionResponse: { name, response: { result } } });
    }
    contents.push({ role: 'user', parts: responseParts });
  }

  throw new Error('Too many tool steps');
}

module.exports = { askChatbot };