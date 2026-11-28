require("dotenv").config();

const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const cookieParser = require("cookie-parser");
const express = require("express");
const { rateLimit } = require("express-rate-limit");
const { OAuth2Client } = require("google-auth-library");
const helmet = require("helmet");
const jwt = require("jsonwebtoken");
const multer = require("multer");
const webpush = require("web-push");
const { openDatabase, initializeDatabase } = require("./db");
const { decryptContact, encryptContact, getContactDataKey, hashContact } = require("./contact-data");
const { hashPassword, verifyPassword } = require("./password-auth");

const ROOT = __dirname;
const UPLOAD_DIR = path.join(ROOT, "data", "uploads");
const LANGUAGES = new Set(["en", "gu", "hi", "mr", "pa", "ta", "te", "ja", "ml", "raj", "bih", "bgc", "de", "fr", "es", "zh-CN", "ko", "en-GB", "pt-BR", "ne", "hne", "kn", "ms-MY", "af", "as", "bn", "brx", "doi", "ks", "kok", "mai", "mni", "or", "sa", "sat", "sd", "ur"]);
const LANGUAGE_LOCALE = { en: "en-IN", gu: "gu-IN", hi: "hi-IN", mr: "mr-IN", pa: "pa-IN", ta: "ta-IN", te: "te-IN", ja: "ja-JP", ml: "ml-IN", raj: "hi-IN", bih: "hi-IN", bgc: "hi-IN", de: "de-DE", fr: "fr-FR", es: "es-ES", "zh-CN": "zh-CN", ko: "ko-KR", "en-GB": "en-GB", "pt-BR": "pt-BR", ne: "ne-NP", hne: "hi-IN", kn: "kn-IN", "ms-MY": "ms-MY", af: "af-ZA", as: "as-IN", bn: "bn-IN", brx: "hi-IN", doi: "hi-IN", ks: "ks-IN", kok: "kok-IN", mai: "hi-IN", mni: "mni-IN", or: "or-IN", sa: "sa-IN", sat: "sat-IN", sd: "sd-IN", ur: "ur-IN" };
const LANGUAGE_INSTRUCTIONS = {
  en: "English using the Latin script",
  gu: "Gujarati using the Gujarati script",
  hi: "Hindi using the Devanagari script",
  mr: "Marathi using the Devanagari script",
  pa: "Punjabi using the Gurmukhi script",
  ta: "Tamil using the Tamil script",
  te: "Telugu using the Telugu script",
  ja: "Japanese using the Japanese script",
  ml: "Malayalam using the Malayalam script",
  raj: "Rajasthani in the Devanagari script, using broadly understandable Rajasthani wording",
  bih: "Bihari in the Devanagari script, using broadly understandable Bihari wording",
  bgc: "Haryanvi in the Devanagari script, using broadly understandable Haryanvi wording",
  de: "German using the Latin script",
  fr: "French using the Latin script",
  es: "Spanish using the Latin script",
  "zh-CN": "Simplified Chinese using Simplified Chinese characters",
  ko: "Korean using Hangul",
  "en-GB": "British English using the Latin script",
  "pt-BR": "Brazilian Portuguese using the Latin script",
  ne: "Nepali using the Devanagari script",
  hne: "Chhattisgarhi using the Devanagari script",
  kn: "Kannada using the Kannada script",
  "ms-MY": "Malay (Bahasa Melayu as used in Malaysia) using the Latin script",
  af: "Afrikaans using the Latin script",
  as: "Assamese using the Assamese script",
  bn: "Bengali using the Bengali script",
  brx: "Bodo using the Devanagari script",
  doi: "Dogri using the Devanagari script",
  ks: "Kashmiri, matching the script used in the farmer's question",
  kok: "Konkani using the Devanagari script",
  mai: "Maithili using the Devanagari script",
  mni: "Manipuri (Meitei) using the Meitei Mayek script",
  or: "Odia using the Odia script",
  sa: "Sanskrit using the Devanagari script",
  sat: "Santali using the Ol Chiki script",
  sd: "Sindhi using the Perso-Arabic script",
  ur: "Urdu using the Urdu Nastaliq script"
};
const TRANSCRIPTION_LANGUAGE_CODES = { en: "en", gu: "gu", hi: "hi", mr: "mr", pa: "pa", ta: "ta", te: "te", ja: "ja", ml: "ml", de: "de", fr: "fr", es: "es", "zh-CN": "zh", ko: "ko", "en-GB": "en", "pt-BR": "pt", ne: "ne", kn: "kn", "ms-MY": "ms", af: "af", bn: "bn", ur: "ur" };
const APP_GUIDE = "Kisaan Vaani app guide: The language picker changes the farmer's chosen language. On Home, tap the microphone and speak; the question is sent automatically when listening finishes, and the assistant replies in text and speech. A Stop speaking button below the answer stops current playback. My Crops stores crop, farm location, sowing date, and growth stage; tap Update stage on a crop card when the farmer confirms that its stage has changed. My Reminders creates a small daily checklist only for registered crops. Tap Complete to finish a task. To remove one, tap Delete, listen to the spoken confirmation, choose Continue, then use the second confirmation box's Delete or No, thanks button. Weather shows local forecasts. Local Market lists produce and lets the farmer manage their own listings. The profile keeps the farmer's private personal name and the public farm/factory name separate. For app-control questions, give short, step-by-step directions in the requested language and do not invent controls.";
const DAILY_CROP_TASKS = {
  Seedling: ["inspect", "moisture", "field"],
  Vegetative: ["inspect", "moisture", "field"],
  Flowering: ["flowers", "moisture", "inspect"],
  Harvesting: ["maturity", "inspect", "field"]
};
const DAILY_TASK_HOURS = [8, 11, 16];
const DAILY_TASK_TITLES = {
  inspect: "Inspect crop leaves for changes",
  moisture: "Check soil moisture near the roots",
  field: "Look around the crop for weeds or visible changes",
  flowers: "Observe flowers and note visible changes",
  maturity: "Check produce for crop-specific harvest-readiness signs"
};
function seedKnowledge(db) {
  const documents = JSON.parse(fs.readFileSync(path.join(ROOT, "data", "knowledge-base.json"), "utf8"));
  const insert = db.prepare(`
    INSERT INTO knowledge_documents (title, content, source_name, source_url)
    VALUES (@title, @content, @source_name, @source_url)
    ON CONFLICT(title) DO UPDATE SET content=excluded.content, source_name=excluded.source_name, source_url=excluded.source_url
  `);
  const transaction = db.transaction(items => items.forEach(item => insert.run(item)));
  transaction(documents);
}

function getIndiaDateParts(date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    hourCycle: "h23"
  }).formatToParts(date);
  return Object.fromEntries(parts.filter(part => part.type !== "literal").map(part => [part.type, part.value]));
}

function indiaDateString(date = new Date()) {
  const { year, month, day } = getIndiaDateParts(date);
  return `${year}-${month}-${day}`;
}

function ensureDailyCropTasks(db, userId, now = new Date()) {
  const crops = db.prepare("SELECT id, name, growth_stage AS stage FROM crops WHERE user_id = ? ORDER BY id").all(userId);
  if (!crops.length) return null;

  const { year, month, day, hour } = getIndiaDateParts(now);
  const localHour = Number(hour);
  const planDate = localHour >= 16
    ? indiaDateString(new Date(Date.UTC(Number(year), Number(month) - 1, Number(day) + 1)))
    : `${year}-${month}-${day}`;
  const dueHours = localHour >= 16
    ? DAILY_TASK_HOURS
    : localHour < 8
      ? DAILY_TASK_HOURS
      : [localHour + 1, localHour + 3, Math.min(localHour + 6, 20)];
  const prefix = `crop-daily:${planDate}:`;
  const existingSlots = new Set(db.prepare("SELECT task_key FROM tasks WHERE user_id = ? AND task_key LIKE ?").all(userId, `${prefix}%`)
    .map(row => Number(row.task_key.split(":")[2])));
  const markPlan = db.prepare("INSERT OR IGNORE INTO crop_task_plans (user_id, plan_date) VALUES (?, ?)");
  const insert = db.prepare("INSERT OR IGNORE INTO tasks (user_id, crop_id, task_key, title, due_at) VALUES (?, ?, ?, ?, ?)");
  const transaction = db.transaction(() => {
    if (!markPlan.run(userId, planDate).changes) return false;
    dueHours.forEach((hour, slotIndex) => {
      if (existingSlots.has(slotIndex)) return;
      const crop = crops[slotIndex % crops.length];
      const normalizedStage = Object.keys(DAILY_CROP_TASKS).find(stage => stage.toLowerCase() === String(crop.stage).toLowerCase()) || "Seedling";
      const taskCode = DAILY_CROP_TASKS[normalizedStage][slotIndex];
      const taskKey = `${prefix}${slotIndex}:${crop.id}:${taskCode}`;
      insert.run(userId, crop.id, taskKey, DAILY_TASK_TITLES[taskCode], `${planDate}T${String(hour).padStart(2, "0")}:00:00+05:30`);
    });
    return true;
  });
  transaction();
  return planDate;
}

function runDailyCropTaskCycle(db, now = new Date()) {
  const { year, month, day } = getIndiaDateParts(now);
  const planCutoff = indiaDateString(new Date(Date.UTC(Number(year), Number(month) - 1, Number(day) - 30)));
  db.prepare("DELETE FROM crop_task_plans WHERE plan_date < ?").run(planCutoff);
  const userIds = db.prepare("SELECT DISTINCT user_id AS userId FROM crops").all();
  for (const { userId } of userIds) {
    try {
      ensureDailyCropTasks(db, userId, now);
    } catch (error) {
      console.error(`Daily crop task generation failed for farmer ${userId}:`, error.message);
    }
  }
}

function validateAiCropTaskPlan(proposedTasks, crops) {
  if (!crops.length) return Array.isArray(proposedTasks) && proposedTasks.length === 0 ? [] : null;
  if (!Array.isArray(proposedTasks) || proposedTasks.length !== DAILY_TASK_HOURS.length) return null;
  const cropById = new Map(crops.map(crop => [String(crop.id), crop]));
  const seen = new Set();
  const plan = [];
  for (const item of proposedTasks) {
    const crop = cropById.get(String(item.cropId));
    const taskCode = String(item.taskCode || "");
    if (!crop) return null;
    const stage = Object.keys(DAILY_CROP_TASKS).find(key => key.toLowerCase() === String(crop.stage).toLowerCase()) || "Seedling";
    if (!DAILY_CROP_TASKS[stage].includes(taskCode)) return null;
    const identity = `${crop.id}:${taskCode}`;
    if (seen.has(identity)) return null;
    seen.add(identity);
    plan.push({ cropId: crop.id, taskCode });
  }
  return plan;
}

function applyAiCropTaskPlan(db, userId, planDate, proposedTasks, crops) {
  const plan = validateAiCropTaskPlan(proposedTasks, crops);
  if (!plan) return false;
  if (!crops.length) return !planDate;
  if (!planDate) return false;
  const prefix = `crop-daily:${planDate}:`;
  const currentTasks = db.prepare("SELECT id, task_key AS taskKey, completed FROM tasks WHERE user_id = ? AND task_key LIKE ? ORDER BY due_at, id")
    .all(userId, `${prefix}%`);
  if (currentTasks.length !== plan.length) return false;
  if (currentTasks.some(task => task.taskKey.endsWith(":ai"))) return true;
  if (currentTasks.some(task => task.completed)) return false;
  const update = db.prepare("UPDATE tasks SET crop_id = ?, task_key = ?, title = ? WHERE id = ? AND user_id = ?");
  const transaction = db.transaction(() => plan.forEach((task, index) => {
    const keyParts = currentTasks[index].taskKey.split(":");
    const slot = keyParts[2];
    update.run(task.cropId, `${prefix}${slot}:${task.cropId}:${task.taskCode}:ai`, DAILY_TASK_TITLES[task.taskCode], currentTasks[index].id, userId);
  }));
  try {
    transaction();
    return true;
  } catch (error) {
    if (error.code === "SQLITE_CONSTRAINT_UNIQUE") return false;
    throw error;
  }
}

function publicUser(user) {
  return {
    id: user.id,
    name: user.name,
    farmName: user.farm_name || "",
    email: user.email || "",
    phone: user.phone || "",
    location: user.location,
    language: user.language,
    farmPhoto: user.farm_photo || null,
    latitude: user.latitude ?? null,
    longitude: user.longitude ?? null,
    onboardingComplete: Boolean(user.onboarding_complete)
  };
}

const FARM_PHOTO_PATHS = new Set([
  "assets/rice-field.jpg",
  "assets/wheat-field.jpg",
  "assets/cotton-field.jpg",
  "assets/maize-field.jpg",
  "assets/vegetables.jpg",
  "assets/groundnut-field.jpg"
]);

function normalizePhone(phone) {
  const digits = String(phone || "").replace(/\D/g, "");
  if (digits.length === 10) return `+91${digits}`;
  if (digits.length < 8 || digits.length > 15 || digits.startsWith("0")) return "";
  return `+${digits}`;
}

function normalizeEmail(email) {
  const value = String(email || "").trim().toLowerCase();
  return value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) ? value : "";
}

function getFarmerProfile(body) {
  const name = String(body.name || "").trim();
  const farmName = String(body.farmName || "").trim();
  const rawPhone = String(body.phone || "").trim();
  const phone = rawPhone ? normalizePhone(rawPhone) : null;
  const latitude = body.latitude === null || body.latitude === undefined || body.latitude === "" ? null : Number(body.latitude);
  const longitude = body.longitude === null || body.longitude === undefined || body.longitude === "" ? null : Number(body.longitude);
  const location = String(body.location || "").trim() || (latitude !== null && longitude !== null ? "My farm" : "");
  const language = String(body.language || "en");
  const farmPhoto = String(body.farmPhoto || "assets/wheat-field.jpg");
  const crops = body.crops === undefined ? [] : body.crops;

  if (name.length < 2 || name.length > 80) return { error: "Enter your name." };
  if (farmName.length < 2 || farmName.length > 120) return { error: "Enter your farm or factory name." };
  if (rawPhone && !phone) return { error: "Enter a valid phone number or leave it blank." };
  if (location.length < 2 || location.length > 120) return { error: "Set your farm location." };
  if (!FARM_PHOTO_PATHS.has(farmPhoto)) return { error: "Choose a farm photo from the available options." };
  if (!LANGUAGES.has(language)) return { error: "Choose a supported language." };
  if ((latitude === null) !== (longitude === null) ||
      (latitude !== null && (!Number.isFinite(latitude) || latitude < -90 || latitude > 90)) ||
      (longitude !== null && (!Number.isFinite(longitude) || longitude < -180 || longitude > 180))) {
    return { error: "Choose a valid farm location." };
  }
  if (!Array.isArray(crops) || crops.length > 20 ||
      crops.some(crop => typeof crop !== "string" || crop.trim().length < 2 || crop.trim().length > 80)) {
    return { error: "Choose valid crops or continue without crops." };
  }
  return {
    profile: {
      name, farmName, phone, location, language, farmPhoto, latitude, longitude,
      crops: [...new Set(crops.map(crop => crop.trim()))]
    }
  };
}
function distanceInKm(fromLatitude, fromLongitude, toLatitude, toLongitude) {
  const radians = degrees => degrees * Math.PI / 180;
  const latitudeDelta = radians(toLatitude - fromLatitude);
  const longitudeDelta = radians(toLongitude - fromLongitude);
  const value = Math.sin(latitudeDelta / 2) ** 2
    + Math.cos(radians(fromLatitude)) * Math.cos(radians(toLatitude)) * Math.sin(longitudeDelta / 2) ** 2;
  const boundedValue = Math.min(1, Math.max(0, value));
  return 6371 * 2 * Math.atan2(Math.sqrt(boundedValue), Math.sqrt(1 - boundedValue));
}
function pushConfigured() {
  const publicKey = process.env.VAPID_PUBLIC_KEY;
  const privateKey = process.env.VAPID_PRIVATE_KEY;
  if (!publicKey || !privateKey) return false;
  webpush.setVapidDetails(process.env.VAPID_SUBJECT || "mailto:admin@example.com", publicKey, privateKey);
  return true;
}
async function runReminderCycle(db) {
  if (!pushConfigured()) return;
  const now = new Date().toISOString();
  const candidates = db.prepare(`
    SELECT t.id, t.user_id AS userId, t.title, t.task_key AS taskKey, u.language,
      s.endpoint, s.p256dh, s.auth
    FROM tasks t
    JOIN users u ON u.id = t.user_id
    JOIN push_subscriptions s ON s.user_id = t.user_id
    WHERE t.completed = 0 AND t.due_at IS NOT NULL AND t.reminder_count < 3
      AND datetime(t.due_at, '+15 minutes') <= datetime(?)
      AND (t.last_reminded_at IS NULL OR datetime(t.last_reminded_at, '+15 minutes') <= datetime(?))
  `).all(now, now);
  for (const row of candidates) {
    const subscription = { endpoint: row.endpoint, keys: { p256dh: row.p256dh, auth: row.auth } };
    const messages = {
      gu: ["ખેતરનું યાદ અપાવવું", "તમારું એક ખેતીનું કામ બાકી છે. કામ પૂરું થયા પછી યાદીમાં નિશાની કરો."],
      hi: ["खेत की याद", "आपका एक खेती का काम बाकी है। काम पूरा होने पर सूची में निशान लगाएँ।"],
      mr: ["शेतीची आठवण", "तुमचे एक शेतीचे काम बाकी आहे. काम झाल्यावर यादीत पूर्ण करा."],
      pa: ["ਖੇਤ ਦੀ ਯਾਦ", "ਤੁਹਾਡਾ ਇੱਕ ਖੇਤੀ ਦਾ ਕੰਮ ਬਾਕੀ ਹੈ। ਕੰਮ ਹੋਣ ਤੋਂ ਬਾਅਦ ਸੂਚੀ ਵਿੱਚ ਪੂਰਾ ਕਰੋ।"],
      ta: ["வயல் நினைவூட்டல்", "ஒரு விவசாயப் பணி நிலுவையில் உள்ளது. முடித்ததும் பட்டியலில் குறிக்கவும்."],
      te: ["పొలం గుర్తుచూపు", "మీ వ్యవసాయ పని ఇంకా మిగిలి ఉంది. పూర్తయ్యాక జాబితాలో గుర్తించండి."],
      en: ["Farm reminder", "One of your farm tasks is still pending. Mark it done when complete."]
    };
    const [title, body] = messages[row.language] || messages.en;
    try {
      await webpush.sendNotification(subscription, JSON.stringify({ title, body, url: "/", tag: `task-${row.id}` }));
      db.prepare("UPDATE tasks SET last_reminded_at = ?, reminder_count = reminder_count + 1 WHERE id = ? AND completed = 0").run(now, row.id);
    } catch (error) {
      if (error.statusCode === 404 || error.statusCode === 410) {
        db.prepare("DELETE FROM push_subscriptions WHERE endpoint = ?").run(row.endpoint);
      } else {
        console.error("Reminder push failed:", error.message);
      }
    }
  }
}

function makeDefaultAssistantReply(language) {
  const replies = {
    en: "I need a little more detail to give safe crop guidance. Please share the crop, growth stage, your location, and what you observe. For treatment decisions, confirm with a local agricultural expert.",
    gu: "સલામત પાક સલાહ માટે પાકનું નામ, વૃદ્ધિનો તબક્કો, સ્થળ અને તમે શું જોયું તે જણાવો. સારવાર પહેલાં સ્થાનિક કૃષિ નિષ્ણાતની સલાહ લો.",
    hi: "सुरक्षित फसल सलाह के लिए फसल, विकास का चरण, स्थान और दिखाई दे रहे लक्षण बताएँ। उपचार से पहले स्थानीय कृषि विशेषज्ञ से पुष्टि करें।",
    mr: "सुरक्षित पीक सल्ल्यासाठी पीक, वाढीचा टप्पा, ठिकाण आणि दिसणारी लक्षणे सांगा. उपचारापूर्वी स्थानिक कृषी तज्ज्ञांचा सल्ला घ्या.",
    pa: "ਸੁਰੱਖਿਅਤ ਫ਼ਸਲ ਸਲਾਹ ਲਈ ਫ਼ਸਲ, ਵਿਕਾਸ ਦਾ ਪੜਾਅ, ਥਾਂ ਅਤੇ ਦਿਖ ਰਹੇ ਲੱਛਣ ਦੱਸੋ। ਇਲਾਜ ਤੋਂ ਪਹਿਲਾਂ ਸਥਾਨਕ ਖੇਤੀ ਮਾਹਿਰ ਨਾਲ ਪੁਸ਼ਟੀ ਕਰੋ।",
    ta: "பாதுகாப்பான பயிர் ஆலோசனைக்கு பயிர், வளர்ச்சி நிலை, இடம் மற்றும் அறிகுறிகளைப் பகிரவும். சிகிச்சைக்கு முன் உள்ளூர் வேளாண் நிபுணரிடம் உறுதிப்படுத்தவும்.",
    te: "సురక్షిత పంట సలహా కోసం పంట, పెరుగుదల దశ, ప్రదేశం, కనిపిస్తున్న లక్షణాలను చెప్పండి. చికిత్సకు ముందు స్థానిక వ్యవసాయ నిపుణుడిని సంప్రదించండి."
  };
  return replies[language] || replies.en;
}

function makeDefaultAppHelpReply(language) {
  const replies = {
    en: "To stop the assistant's voice, tap the Stop speaking button below the answer. Tap the microphone to ask another question.",
    gu: "સહાયકનો અવાજ બંધ કરવા જવાબની નીચેનું “બોલવાનું બંધ કરો” બટન દબાવો. બીજો પ્રશ્ન પૂછવા માઇક દબાવો.",
    hi: "सहायक की आवाज़ रोकने के लिए जवाब के नीचे “बोलना बंद करें” बटन दबाएँ। दूसरा सवाल पूछने के लिए माइक दबाएँ।",
    mr: "सहाय्यकाचा आवाज थांबवण्यासाठी उत्तराखालील “बोलणे थांबवा” बटण दाबा. दुसरा प्रश्न विचारण्यासाठी माइक दाबा.",
    pa: "ਸਹਾਇਕ ਦੀ ਆਵਾਜ਼ ਰੋਕਣ ਲਈ ਜਵਾਬ ਹੇਠਾਂ “ਬੋਲਣਾ ਬੰਦ ਕਰੋ” ਬਟਨ ਦਬਾਓ। ਹੋਰ ਸਵਾਲ ਪੁੱਛਣ ਲਈ ਮਾਈਕ ਦਬਾਓ।",
    ta: "உதவியாளரின் குரலை நிறுத்த, பதிலுக்குக் கீழே உள்ள “பேசுவதை நிறுத்து” பொத்தானை அழுத்துங்கள். மற்றொரு கேள்வியைக் கேட்க மைக்கை அழுத்துங்கள்.",
    te: "సహాయకుడి మాట ఆపడానికి సమాధానం కింద ఉన్న “మాట్లాడటం ఆపు” బటన్ నొక్కండి. మరో ప్రశ్న అడగడానికి మైక్ నొక్కండి."
  };
  return replies[language] || replies.en;
}

function isVoiceStopQuestion(question) {
  const asksToStop = /(?:\b(?:stop|turn off|end|pause|bandh|band|rok(?:o|na)?)\b|बंद|रोक|थांब|બંધ|રોક|ਬੰਦ|நிறுத்த|முடக்கு|ఆపు|ఆపాలి|বন্ধ|থামা|बन्द)/iu.test(question);
  const mentionsVoice = /(?:\b(?:voice|speaking|speech|audio|mic|microphone|assistant|awaz|awaaz|bol(?:na|ne)?)\b|आवाज|आवाज़|बोल|अवाज|બોલ|અવાજ|ਆਵਾਜ਼|ਬੋਲ|குரல்|பேச|వాయిస్|గొంతు|কণ্ঠ|কথা)/iu.test(question);
  return asksToStop && mentionsVoice;
}

function createApp(options = {}) {
  const contactDataKey = getContactDataKey(options.contactDataKey || process.env.CONTACT_DATA_KEY);
  const db = options.db || openDatabase(process.env.DATABASE_PATH || path.join(ROOT, "data", "kisaan-vaani.sqlite"), contactDataKey);
  if (options.db) initializeDatabase(db, contactDataKey);
  seedKnowledge(db);
  const weatherCache = new Map();

  const bazaarOrigin = String(options.bazaarOrigin ?? process.env.BAZAAR_ORIGIN ?? "").trim();
  if (bazaarOrigin) {
    let parsedOrigin;
    try {
      parsedOrigin = new URL(bazaarOrigin);
    } catch {
      throw new Error("BAZAAR_ORIGIN must be a valid HTTP or HTTPS origin.");
    }
    if (!["http:", "https:"].includes(parsedOrigin.protocol) || parsedOrigin.origin !== bazaarOrigin) {
      throw new Error("BAZAAR_ORIGIN must contain only an HTTP or HTTPS origin, without a path.");
    }
  }

  const secret = options.jwtSecret || process.env.JWT_SECRET || "local-development-secret-change-before-deploy";
  function hydrateUserContacts(user) {
    if (!user) return null;
    return {
      ...user,
      email: decryptContact(user.email_ciphertext, "email", contactDataKey) || "",
      phone: decryptContact(user.phone_ciphertext, "phone", contactDataKey) || ""
    };
  }
  const googleClientId = String(process.env.GOOGLE_CLIENT_ID || "").trim();
  const googleClient = new OAuth2Client(googleClientId || undefined);
  const googleVerifier = options.googleVerifier || (async credential => {
    if (!googleClientId) {
      const error = new Error("Google sign-in is not configured on this server.");
      error.status = 503;
      throw error;
    }
    const ticket = await googleClient.verifyIdToken({ idToken: credential, audience: googleClientId });
    const payload = ticket.getPayload();
    if (!payload || !payload.sub || !payload.email || payload.email_verified !== true) {
      const error = new Error("Google could not verify this account.");
      error.status = 401;
      throw error;
    }
    return {
      subject: payload.sub,
      email: normalizeEmail(payload.email),
      emailVerified: payload.email_verified === true,
      name: String(payload.name || "").trim()
    };
  });
  if (process.env.NODE_ENV === "production" && secret === "local-development-secret-change-before-deploy") {
    throw new Error("JWT_SECRET must be set in production.");
  }

  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", 1);
  function bazaarCorsMethods(requestPath) {
    if (requestPath === "/api/market") return ["GET", "OPTIONS"];
    if (requestPath === "/api/auth/bazaar/exchange") return ["POST", "OPTIONS"];
    if (requestPath === "/api/auth/bazaar/me") return ["GET", "PATCH", "OPTIONS"];
    return [];
  }
  app.use((req, res, next) => {
    const isBazaarOrigin = Boolean(bazaarOrigin) && req.get("Origin") === bazaarOrigin;
    const requestedMethod = String(req.get("Access-Control-Request-Method") || req.method).toUpperCase();
    const allowedMethods = bazaarCorsMethods(req.path);
    const isAllowedBazaarRequest = isBazaarOrigin && allowedMethods.includes(requestedMethod);
    if (isAllowedBazaarRequest) {
      res.set("Access-Control-Allow-Origin", bazaarOrigin);
      res.vary("Origin");
    }
    if (req.method === "OPTIONS" && req.get("Access-Control-Request-Method")) {
      if (!isAllowedBazaarRequest) {
        return res.sendStatus(403);
      }
      res.set("Access-Control-Allow-Origin", bazaarOrigin);
      res.set("Access-Control-Allow-Methods", allowedMethods.join(", "));
      res.set("Access-Control-Allow-Headers", "Accept, Authorization, Content-Type");
      res.set("Access-Control-Max-Age", "600");
      res.vary("Origin");
      return res.sendStatus(204);
    }
    next();
  });
  app.use(helmet({
    contentSecurityPolicy: {
      directives: {
        ...helmet.contentSecurityPolicy.getDefaultDirectives(),
        "script-src": ["'self'", "https://accounts.google.com"],
        "frame-src": ["https://accounts.google.com"],
        "connect-src": ["'self'", "https://accounts.google.com"],
        "style-src-elem": ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com", "https://accounts.google.com"],
        "style-src": ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
        "font-src": ["'self'", "https://fonts.gstatic.com", "data:"],
        "img-src": ["'self'", "data:"]
      }
    }
  }));
  app.use(express.json({ limit: "1mb" }));
  app.use(cookieParser());

  const authCookieOptions = {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 7 * 24 * 60 * 60 * 1000
  };
  const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: options.authLimit || 20,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    message: { error: "Too many sign-in attempts. Try again later." }
  });
  const assistantLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 60,
    keyGenerator: req => `user:${req.user.id}`,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    message: { error: "Please wait before asking more questions." }
  });
  const upload = multer({
    storage: multer.diskStorage({
      destination: (_req, _file, callback) => {
        fs.mkdirSync(UPLOAD_DIR, { recursive: true });
        callback(null, UPLOAD_DIR);
      },
      filename: (_req, file, callback) => {
        const extension = file.mimetype === "image/png" ? ".png" : file.mimetype === "image/webp" ? ".webp" : ".jpg";
        callback(null, `${crypto.randomUUID()}${extension}`);
      }
    }),
    limits: { fileSize: 1_500_000, files: 1 },
    fileFilter: (_req, file, callback) => {
      if (!["image/jpeg", "image/png", "image/webp"].includes(file.mimetype)) {
        callback(new Error("Upload a JPG, PNG, or WebP image."));
        return;
      }
      callback(null, true);
    }
  });
  const audioUpload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 8_000_000, files: 1 },
    fileFilter: (_req, file, callback) => {
      const mimeType = file.mimetype.split(";")[0];
      if (!["audio/webm", "audio/mp4", "audio/ogg", "audio/wav", "audio/mpeg"].includes(mimeType)) {
        callback(new Error("Upload a supported audio recording."));
        return;
      }
      callback(null, true);
    }
  });

  function readSessionUser(req, res) {
    const token = req.cookies.kv_session;
    if (!token) return null;
    let payload;
    try {
      payload = jwt.verify(token, secret, { issuer: "kisaan-vaani" });
    } catch {
      res.clearCookie("kv_session", { ...authCookieOptions, maxAge: undefined });
      return null;
    }
    const user = db.prepare("SELECT id, name, farm_name, email_ciphertext, phone_ciphertext, location, language, farm_photo, latitude, longitude, onboarding_complete FROM users WHERE id = ?").get(payload.sub);
    return hydrateUserContacts(user);
  }

  function authenticate(req, res, next) {
    const user = readSessionUser(req, res);
    if (!user) return res.status(401).json({ error: "Sign in to continue." });
    req.user = user;
    next();
  }

  function issueBazaarAccessToken(user) {
    return jwt.sign({ sub: user.id }, secret, {
      expiresIn: "30m",
      issuer: "kisaan-vaani-bazaar",
      audience: "kisaan-bazaar"
    });
  }

  function readBazaarUser(req) {
    const authorization = String(req.get("Authorization") || "");
    const match = authorization.match(/^Bearer\s+(.+)$/i);
    if (!match) return null;
    try {
      const payload = jwt.verify(match[1], secret, {
        issuer: "kisaan-vaani-bazaar",
        audience: "kisaan-bazaar"
      });
      const user = db.prepare("SELECT id, name, farm_name, email_ciphertext, phone_ciphertext, location, language, farm_photo, latitude, longitude, onboarding_complete FROM users WHERE id = ?").get(payload.sub);
      return hydrateUserContacts(user);
    } catch {
      return null;
    }
  }

  function issueSession(res, user) {
    const token = jwt.sign({ sub: user.id }, secret, { expiresIn: "7d", issuer: "kisaan-vaani" });
    res.cookie("kv_session", token, authCookieOptions);
  }

  const authRouter = express.Router();
  function parseBazaarReturnTo(value) {
    if (!bazaarOrigin || typeof value !== "string") return null;
    try {
      const parsed = new URL(value);
      if (parsed.origin !== bazaarOrigin || parsed.username || parsed.password) return null;
      return `${parsed.origin}/`;
    } catch {
      return null;
    }
  }

  function sendBazaarHandoff(res, returnTo, user) {
    const nonce = crypto.randomBytes(32).toString("hex");
    const expiresAt = new Date(Date.now() + 5 * 60 * 1000).toISOString();
    db.prepare(`
      INSERT INTO bazaar_handoffs (nonce, user_id, expires_at)
      VALUES (?, ?, ?)
    `).run(nonce, user.id, expiresAt);
    const handoff = jwt.sign({ sub: user.id, nonce }, secret, {
      expiresIn: "5m",
      issuer: "kisaan-vaani-bazaar-handoff",
      audience: "kisaan-bazaar"
    });
    const destination = new URL(returnTo);
    destination.hash = new URLSearchParams({ kv_handoff: handoff }).toString();
    res.redirect(destination.toString());
  }
  const signupCookieOptions = { ...authCookieOptions, path: "/api/auth/signup", maxAge: 15 * 60 * 1000 };
  function readPendingSignup(req, res, cookieName, issuer) {
    const token = req.cookies[cookieName];
    if (!token) return null;
    try {
      return jwt.verify(token, secret, { issuer });
    } catch {
      res.clearCookie(cookieName, { ...signupCookieOptions, maxAge: undefined });
      return null;
    }
  }
  function readGoogleSignupPending(req, res) {
    return readPendingSignup(req, res, "kv_google_signup", "kisaan-vaani-google-signup");
  }
  function readEmailSignupPending(req, res) {
    return readPendingSignup(req, res, "kv_email_signup", "kisaan-vaani-email-signup");
  }
  function createFarmerAccount({ email, passwordHash = null, googleSub = null, name, language }) {
    const createAccount = db.transaction(() => {
      const result = db.prepare(`
        INSERT INTO users (name, farm_name, email_ciphertext, email_hash, password_hash, google_sub, phone_ciphertext, phone_hash, location, language, farm_photo, latitude, longitude, onboarding_complete)
        VALUES (?, '', ?, ?, ?, ?, NULL, NULL, '', ?, NULL, NULL, NULL, 0)
      `).run(
        name,
        encryptContact(email, "email", contactDataKey), hashContact(email, "email", contactDataKey),
        passwordHash, googleSub, language
      );
      const userId = result.lastInsertRowid;
      return hydrateUserContacts(db.prepare(`
        SELECT id, name, farm_name, email_ciphertext, phone_ciphertext, location, language, farm_photo, latitude, longitude, onboarding_complete
        FROM users WHERE id = ?
      `).get(userId));
    });
    return createAccount();
  }
  authRouter.get("/google/config", (_req, res) => res.json({ clientId: googleClientId || null }));
  authRouter.get("/signup/pending", (req, res) => {
    const googlePending = readGoogleSignupPending(req, res);
    const emailPending = googlePending ? null : readEmailSignupPending(req, res);
    const pending = googlePending || emailPending;
    if (!pending) return res.json({ pending: false });
    const email = decryptContact(pending.emailCiphertext, "email", contactDataKey);
    res.json({
      pending: true,
      email,
      name: pending.name || pending.googleName || "",
      language: pending.language || null,
      googlePending: Boolean(googlePending)
    });
  });
  authRouter.post("/signup/cancel", (req, res) => {
    res.clearCookie("kv_google_signup", { ...signupCookieOptions, maxAge: undefined });
    res.clearCookie("kv_email_signup", { ...signupCookieOptions, maxAge: undefined });
    res.status(204).end();
  });
  authRouter.post("/signup/start", authLimiter, async (req, res, next) => {
    const email = normalizeEmail(req.body.email);
    const password = String(req.body.password || "");
    const name = String(req.body.name || "").trim();
    const language = String(req.body.language || "");
    if (!email) return res.status(400).json({ error: "Enter a valid email address." });
    if (password.length < 10 || password.length > 128) return res.status(400).json({ error: "Use a password between 10 and 128 characters." });
    if (name.length < 2 || name.length > 80) return res.status(400).json({ error: "Enter your name." });
    if (!LANGUAGES.has(language)) return res.status(400).json({ error: "Choose a supported language." });
    try {
      const emailHash = hashContact(email, "email", contactDataKey);
      if (db.prepare("SELECT 1 FROM users WHERE email_hash = ?").get(emailHash)) {
        return res.status(409).json({ error: "An account already uses this email. Sign in instead." });
      }
      const passwordHash = await hashPassword(password);
      const token = jwt.sign({
        emailCiphertext: encryptContact(email, "email", contactDataKey),
        passwordHash,
        name,
        language
      }, secret, { expiresIn: "15m", issuer: "kisaan-vaani-email-signup" });
      res.cookie("kv_email_signup", token, signupCookieOptions);
      res.status(202).json({ email, name, language });
    } catch (error) {
      next(error);
    }
  });
  authRouter.post("/login", authLimiter, async (req, res, next) => {
    const email = normalizeEmail(req.body.email);
    const password = String(req.body.password || "");
    if (!email || !password || password.length > 128) return res.status(400).json({ error: "Enter your email and password." });
    try {
      const user = db.prepare(`
        SELECT id, name, farm_name, email_ciphertext, phone_ciphertext, password_hash, location, language, farm_photo, latitude, longitude, onboarding_complete
        FROM users WHERE email_hash = ?
      `).get(hashContact(email, "email", contactDataKey));
      if (!user || !user.password_hash || !await verifyPassword(password, user.password_hash)) {
        return res.status(401).json({ error: "Email or password is incorrect." });
      }
      const hydratedUser = hydrateUserContacts(user);
      issueSession(res, hydratedUser);
      res.json({ user: publicUser(hydratedUser) });
    } catch (error) {
      next(error);
    }
  });
  authRouter.post("/google", authLimiter, async (req, res, next) => {
    const credential = String(req.body.credential || "");
    const signupLanguage = req.body.language === undefined || req.body.language === null || req.body.language === ""
      ? null
      : String(req.body.language);
    if (!credential || credential.length > 8192) return res.status(400).json({ error: "Google sign-in credential is missing or invalid." });
    if (signupLanguage && !LANGUAGES.has(signupLanguage)) return res.status(400).json({ error: "Choose a supported language." });
    try {
      const identity = await googleVerifier(credential);
      const email = normalizeEmail(identity.email);
      const subject = String(identity.subject || "");
      if (!email || !subject || identity.emailVerified !== true) {
        return res.status(401).json({ error: "Google could not verify this account." });
      }

      let user = db.prepare(`
        SELECT id, name, farm_name, email_ciphertext, phone_ciphertext, location, language, farm_photo, latitude, longitude, onboarding_complete
        FROM users WHERE google_sub = ?
      `).get(subject);
      if (user) {
        user = hydrateUserContacts(user);
        issueSession(res, user);
        return res.json({ user: publicUser(user) });
      }

      user = db.prepare(`
        SELECT id, name, farm_name, email_ciphertext, email_hash, google_sub, phone_ciphertext, location, language, farm_photo, latitude, longitude, onboarding_complete
        FROM users WHERE email_hash = ?
      `).get(hashContact(email, "email", contactDataKey));
      if (user) {
        if (user.google_sub && user.google_sub !== subject) return res.status(409).json({ error: "This email is already linked to a different Google account." });
        db.prepare("UPDATE users SET google_sub = ? WHERE id = ?").run(subject, user.id);
        user = hydrateUserContacts({ ...user, google_sub: subject });
        issueSession(res, user);
        return res.json({ user: publicUser(user) });
      }

      const pendingToken = jwt.sign({
        emailCiphertext: encryptContact(email, "email", contactDataKey),
        googleSub: subject,
        googleName: String(identity.name || "").trim(),
        ...(signupLanguage ? { language: signupLanguage } : {})
      }, secret, { expiresIn: "15m", issuer: "kisaan-vaani-google-signup" });
      res.cookie("kv_google_signup", pendingToken, signupCookieOptions);
      return res.json({ needsSignup: true, email, name: String(identity.name || "").trim() });
    } catch (error) {
      next(error);
    }
  });
  authRouter.post("/signup/complete", authLimiter, (req, res, next) => {
    const googlePending = readGoogleSignupPending(req, res);
    const emailPending = googlePending ? null : readEmailSignupPending(req, res);
    const pending = googlePending || emailPending;
    if (!pending) return res.status(401).json({ error: "Signup expired. Start signup again." });
    const email = decryptContact(pending.emailCiphertext, "email", contactDataKey);
    if (!email || (googlePending && !pending.googleSub) || (!googlePending && !pending.passwordHash)) {
      return res.status(401).json({ error: "Signup expired. Start signup again." });
    }
    const name = String(req.body.name || pending.name || pending.googleName || email.split("@")[0]).trim();
    const language = String(req.body.language || pending.language || "");
    if (name.length < 2 || name.length > 80) return res.status(400).json({ error: "Enter your name." });
    if (!LANGUAGES.has(language)) return res.status(400).json({ error: "Choose a supported language." });
    try {
      const user = createFarmerAccount({
        email,
        googleSub: googlePending ? pending.googleSub : null,
        passwordHash: googlePending ? null : pending.passwordHash,
        name,
        language
      });
      issueSession(res, user);
      res.clearCookie("kv_google_signup", { ...signupCookieOptions, maxAge: undefined });
      res.clearCookie("kv_email_signup", { ...signupCookieOptions, maxAge: undefined });
      res.status(201).json({ user: publicUser(user) });
    } catch (createError) {
      if (createError.code === "SQLITE_CONSTRAINT_UNIQUE") {
        return res.status(409).json({ error: "An account already uses this email or phone. Sign in instead." });
      }
      next(createError);
    }
  });
  authRouter.post("/logout", (req, res) => {
    res.clearCookie("kv_session", { ...authCookieOptions, maxAge: undefined });
    res.clearCookie("kv_google_signup", { ...signupCookieOptions, maxAge: undefined });
    res.clearCookie("kv_email_signup", { ...signupCookieOptions, maxAge: undefined });
    res.status(204).end();
  });
  authRouter.get("/me", (req, res) => {
    if (!req.cookies.kv_session) return res.json({ user: null });
    authenticate(req, res, () => res.json({ user: publicUser(req.user) }));
  });
  authRouter.get("/bazaar/start", (req, res) => {
    const returnTo = parseBazaarReturnTo(req.query.returnTo);
    if (!returnTo) return res.status(400).send("Invalid Kisaan Bazaar return address.");
    const user = readSessionUser(req, res);
    if (!user) return res.redirect(`/?bazaarReturnTo=${encodeURIComponent(returnTo)}`);
    if (!user.onboarding_complete) return res.redirect("/");
    return sendBazaarHandoff(res, returnTo, user);
  });
  authRouter.post("/bazaar/exchange", authLimiter, (req, res) => {
    const handoff = String(req.body.token || "");
    try {
      const payload = jwt.verify(handoff, secret, {
        issuer: "kisaan-vaani-bazaar-handoff",
        audience: "kisaan-bazaar"
      });
      if (!payload.nonce || typeof payload.nonce !== "string") {
        return res.status(401).json({ error: "This Kisaan Vaani connection request is invalid." });
      }
      const now = new Date().toISOString();
      const consumeHandoff = db.transaction(() => {
        db.prepare("DELETE FROM bazaar_handoffs WHERE expires_at <= ? OR consumed_at IS NOT NULL").run(now);
        const record = db.prepare(`
          SELECT user_id FROM bazaar_handoffs
          WHERE nonce = ? AND user_id = ? AND expires_at > ? AND consumed_at IS NULL
        `).get(payload.nonce, payload.sub, now);
        if (!record) return null;
        db.prepare("DELETE FROM bazaar_handoffs WHERE nonce = ?").run(payload.nonce);
        return hydrateUserContacts(db.prepare("SELECT id, name, farm_name, email_ciphertext, phone_ciphertext, location, language, farm_photo, latitude, longitude, onboarding_complete FROM users WHERE id = ?")
          .get(record.user_id));
      });
      const user = consumeHandoff();
      if (!user) return res.status(401).json({ error: "Your Kisaan Vaani session has expired. Sign in again." });
      return res.json({ user: publicUser(user), accessToken: issueBazaarAccessToken(user) });
    } catch {
      return res.status(401).json({ error: "This Kisaan Vaani connection request has expired. Please try again." });
    }
  });
  authRouter.get("/bazaar/me", (req, res) => {
    const user = readBazaarUser(req);
    if (!user) return res.status(401).json({ error: "Sign in to Kisaan Bazaar to continue." });
    res.json({ user: publicUser(user) });
  });
  authRouter.patch("/bazaar/me", (req, res) => {
    const user = readBazaarUser(req);
    if (!user) return res.status(401).json({ error: "Sign in to Kisaan Bazaar to continue." });
    const language = String(req.body.language || user.language);
    if (!LANGUAGES.has(language)) return res.status(400).json({ error: "Choose a supported language." });
    db.prepare("UPDATE users SET language = ? WHERE id = ?").run(language, user.id);
    const updated = hydrateUserContacts(db.prepare("SELECT id, name, farm_name, email_ciphertext, phone_ciphertext, location, language, farm_photo, latitude, longitude, onboarding_complete FROM users WHERE id = ?").get(user.id));
    res.json({ user: publicUser(updated) });
  });
  app.use("/api/auth", authRouter);

  app.get("/api/profile", authenticate, (req, res) => res.json({ user: publicUser(req.user) }));
  app.post("/api/onboarding/complete", authenticate, (req, res, next) => {
    const { profile, error } = getFarmerProfile({
      ...req.body,
      name: req.user.name,
      language: req.user.language
    });
    if (error) return res.status(400).json({ error });
    try {
      const finishOnboarding = db.transaction(() => {
        const currentUser = db.prepare("SELECT onboarding_complete FROM users WHERE id = ?").get(req.user.id);
        if (!currentUser) return null;
        if (currentUser.onboarding_complete) {
          return hydrateUserContacts(db.prepare(`
            SELECT id, name, farm_name, email_ciphertext, phone_ciphertext, location, language, farm_photo, latitude, longitude, onboarding_complete
            FROM users WHERE id = ?
          `).get(req.user.id));
        }
        db.prepare(`
          UPDATE users SET farm_name = ?, phone_ciphertext = ?, phone_hash = ?, location = ?,
            farm_photo = ?, latitude = ?, longitude = ?, onboarding_complete = 1
          WHERE id = ?
        `).run(
          profile.farmName,
          encryptContact(profile.phone, "phone", contactDataKey),
          hashContact(profile.phone, "phone", contactDataKey),
          profile.location, profile.farmPhoto, profile.latitude, profile.longitude, req.user.id
        );
        const insertCrop = db.prepare(`
          INSERT INTO crops (user_id, name, location, growth_stage)
          VALUES (?, ?, ?, 'Seedling')
        `);
        profile.crops.forEach(crop => insertCrop.run(req.user.id, crop, profile.location));
        return hydrateUserContacts(db.prepare(`
          SELECT id, name, farm_name, email_ciphertext, phone_ciphertext, location, language, farm_photo, latitude, longitude, onboarding_complete
          FROM users WHERE id = ?
        `).get(req.user.id));
      });
      const user = finishOnboarding();
      if (!user) return res.status(404).json({ error: "Farmer account not found." });
      res.json({ user: publicUser(user) });
    } catch (createError) {
      if (createError.code === "SQLITE_CONSTRAINT_UNIQUE") {
        return res.status(409).json({ error: "That phone number is already used by another account." });
      }
      next(createError);
    }
  });
  app.patch("/api/profile/language", authenticate, (req, res) => {
    const language = String(req.body.language || "");
    if (!LANGUAGES.has(language)) return res.status(400).json({ error: "Choose a supported language." });
    db.prepare("UPDATE users SET language = ? WHERE id = ?").run(language, req.user.id);
    const user = hydrateUserContacts(db.prepare("SELECT id, name, farm_name, email_ciphertext, phone_ciphertext, location, language, farm_photo, latitude, longitude, onboarding_complete FROM users WHERE id = ?").get(req.user.id));
    res.json({ user: publicUser(user) });
  });
  app.patch("/api/profile", authenticate, (req, res) => {
    const name = String(req.body.name || "").trim();
    const farmName = String(req.body.farmName ?? req.user.farm_name ?? "").trim();
    const location = String(req.body.location || "").trim();
    const farmPhoto = req.body.farmPhoto === undefined
      ? req.user.farm_photo
      : req.body.farmPhoto === null ? null : String(req.body.farmPhoto);
    const language = String(req.body.language || req.user.language);
    const latitude = req.body.latitude === undefined ? req.user.latitude : req.body.latitude === null ? null : Number(req.body.latitude);
    const longitude = req.body.longitude === undefined ? req.user.longitude : req.body.longitude === null ? null : Number(req.body.longitude);
    if (name.length < 2 || name.length > 80) return res.status(400).json({ error: "Enter a name between 2 and 80 characters." });
    if (farmName.length < 2 || farmName.length > 120) return res.status(400).json({ error: "Enter a farm or factory name between 2 and 120 characters." });
    if (location.length < 2 || location.length > 120) return res.status(400).json({ error: "Enter a village, town, or district." });
    if (farmPhoto !== null && farmPhoto !== undefined && !FARM_PHOTO_PATHS.has(farmPhoto)) {
      return res.status(400).json({ error: "Choose a farm photo from the available options." });
    }
    if (!LANGUAGES.has(language)) return res.status(400).json({ error: "Choose a supported language." });
    if ((latitude === null) !== (longitude === null) ||
        (latitude !== null && (!Number.isFinite(Number(latitude)) || Number(latitude) < -90 || Number(latitude) > 90)) ||
        (longitude !== null && (!Number.isFinite(Number(longitude)) || Number(longitude) < -180 || Number(longitude) > 180))) {
      return res.status(400).json({ error: "Choose a valid farm location." });
    }
    db.prepare("UPDATE users SET name = ?, farm_name = ?, location = ?, language = ?, farm_photo = ?, latitude = ?, longitude = ? WHERE id = ?")
      .run(name, farmName, location, language, farmPhoto, latitude, longitude, req.user.id);
    const user = hydrateUserContacts(db.prepare("SELECT id, name, farm_name, email_ciphertext, phone_ciphertext, location, language, farm_photo, latitude, longitude, onboarding_complete FROM users WHERE id = ?").get(req.user.id));
    res.json({ user: publicUser(user) });
  });

  app.get("/api/crops", authenticate, (req, res) => {
    const crops = db.prepare("SELECT id, name, location, sowing_date AS date, growth_stage AS stage FROM crops WHERE user_id = ? ORDER BY created_at DESC").all(req.user.id);
    res.json({ crops });
  });
  app.post("/api/crops", authenticate, (req, res) => {
    const name = String(req.body.name || "").trim();
    const location = String(req.body.location || req.user.location).trim();
    const date = String(req.body.date || "");
    const stage = String(req.body.stage || "Seedling");
    if (name.length < 2 || name.length > 80) return res.status(400).json({ error: "Enter a crop name between 2 and 80 characters." });
    if (location.length < 2 || location.length > 120) return res.status(400).json({ error: "Enter a crop location." });
    if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) return res.status(400).json({ error: "Enter a valid sowing date." });
    const result = db.prepare("INSERT INTO crops (user_id, name, location, sowing_date, growth_stage) VALUES (?, ?, ?, ?, ?)")
      .run(req.user.id, name, location, date || null, stage);
    res.status(201).json({ crop: db.prepare("SELECT id, name, location, sowing_date AS date, growth_stage AS stage FROM crops WHERE id = ? AND user_id = ?").get(result.lastInsertRowid, req.user.id) });
  });
  app.patch("/api/crops/:id", authenticate, (req, res) => {
    const crop = db.prepare("SELECT id, growth_stage AS stage FROM crops WHERE id = ? AND user_id = ?").get(req.params.id, req.user.id);
    if (!crop) return res.status(404).json({ error: "Crop not found." });
    const stage = req.body.stage === undefined ? null : String(req.body.stage).trim();
    if (stage && !Object.prototype.hasOwnProperty.call(DAILY_CROP_TASKS, stage)) {
      return res.status(400).json({ error: "Choose a supported crop growth stage." });
    }
    const updateCrop = db.prepare("UPDATE crops SET name = COALESCE(?, name), location = COALESCE(?, location), sowing_date = COALESCE(?, sowing_date), growth_stage = COALESCE(?, growth_stage) WHERE id = ? AND user_id = ?");
    const updateCropTasks = db.prepare("UPDATE tasks SET task_key = ?, title = ? WHERE id = ? AND user_id = ?");
    const transaction = db.transaction(() => {
      updateCrop.run(req.body.name || null, req.body.location || null, req.body.date || null, stage, req.params.id, req.user.id);
      if (!stage || stage === crop.stage) return;
      const tasks = db.prepare("SELECT id, task_key AS taskKey FROM tasks WHERE user_id = ? AND crop_id = ? AND completed = 0 AND task_key LIKE 'crop-daily:%'")
        .all(req.user.id, req.params.id);
      tasks.forEach(task => {
        const parts = task.taskKey.split(":");
        const slot = Number(parts[2]);
        const taskCode = DAILY_CROP_TASKS[stage][slot];
        const aiMarker = parts[parts.length - 1] === "ai" ? ":ai" : "";
        updateCropTasks.run(`crop-daily:${parts[1]}:${slot}:${req.params.id}:${taskCode}${aiMarker}`, DAILY_TASK_TITLES[taskCode], task.id, req.user.id);
      });
    });
    transaction();
    res.json({ ok: true });
  });
  app.delete("/api/crops/:id", authenticate, (req, res) => {
    db.prepare("DELETE FROM tasks WHERE user_id = ? AND crop_id = ? AND task_key LIKE 'crop-daily:%'").run(req.user.id, req.params.id);
    const result = db.prepare("DELETE FROM crops WHERE id = ? AND user_id = ?").run(req.params.id, req.user.id);
    if (!result.changes) return res.status(404).json({ error: "Crop not found." });
    if (!db.prepare("SELECT 1 FROM crops WHERE user_id = ? LIMIT 1").get(req.user.id)) {
      db.prepare("DELETE FROM crop_task_plans WHERE user_id = ?").run(req.user.id);
    }
    res.status(204).end();
  });

  app.get("/api/tasks", authenticate, (req, res) => {
    db.prepare("DELETE FROM tasks WHERE user_id = ? AND crop_id IS NULL AND task_key IN ('inspect', 'moisture', 'pests')").run(req.user.id);
    ensureDailyCropTasks(db, req.user.id);
    const tasks = db.prepare(`
      SELECT t.id, t.crop_id AS cropId, c.name AS cropName, t.task_key AS taskKey,
        t.title AS text, t.due_at AS dueAt, t.completed AS done,
        t.completed_at AS completedAt, t.reminder_count AS reminderCount
      FROM tasks t LEFT JOIN crops c ON c.id = t.crop_id
      WHERE t.user_id = ?
      ORDER BY t.completed, t.due_at, t.id
    `)
      .all(req.user.id)
      .map(task => ({
        ...task,
        done: Boolean(task.done),
        time: task.dueAt ? new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", hour: "numeric", minute: "2-digit", hour12: true }).format(new Date(task.dueAt)) : "Anytime"
      }));
    res.json({ tasks });
  });
  app.post("/api/tasks", authenticate, (req, res) => {
    const title = String(req.body.title || "").trim();
    if (title.length < 2 || title.length > 160) return res.status(400).json({ error: "Task must be 2–160 characters." });
    const result = db.prepare("INSERT INTO tasks (user_id, crop_id, title, due_at) VALUES (?, ?, ?, ?)")
      .run(req.user.id, req.body.cropId || null, title, req.body.dueAt || null);
    res.status(201).json({ task: db.prepare("SELECT id, crop_id AS cropId, title AS text, due_at AS dueAt, completed AS done FROM tasks WHERE id = ?").get(result.lastInsertRowid) });
  });
  app.patch("/api/tasks/:id", authenticate, (req, res) => {
    if (req.body.done !== true) return res.status(400).json({ error: "Tasks can only be completed or deleted." });
    const result = db.prepare("UPDATE tasks SET completed = 1, completed_at = COALESCE(completed_at, datetime('now')) WHERE id = ? AND user_id = ?").run(req.params.id, req.user.id);
    if (!result.changes) return res.status(404).json({ error: "Task not found." });
    res.json({ ok: true });
  });
  app.delete("/api/tasks/:id", authenticate, (req, res) => {
    const result = db.prepare("DELETE FROM tasks WHERE id = ? AND user_id = ?").run(req.params.id, req.user.id);
    if (!result.changes) return res.status(404).json({ error: "Task not found." });
    res.status(204).end();
  });
  app.get("/api/reminders/due", authenticate, (req, res) => {
    const now = new Date().toISOString();
    const tasks = db.prepare(`
      SELECT id, task_key AS taskKey, title AS text, due_at AS dueAt
      FROM tasks
      WHERE user_id = ? AND completed = 0 AND due_at IS NOT NULL AND reminder_count < 3
        AND datetime(due_at, '+15 minutes') <= datetime(?)
        AND (last_reminded_at IS NULL OR datetime(last_reminded_at, '+15 minutes') <= datetime(?))
      ORDER BY due_at
    `).all(req.user.id, now, now);
    if (tasks.length) {
      const update = db.prepare("UPDATE tasks SET last_reminded_at = ?, reminder_count = reminder_count + 1 WHERE id = ? AND user_id = ? AND completed = 0");
      const transaction = db.transaction(items => items.forEach(task => update.run(now, task.id, req.user.id)));
      transaction(tasks);
    }
    res.json({ tasks });
  });
  app.get("/api/push/public-key", authenticate, (_req, res) => {
    if (!process.env.VAPID_PUBLIC_KEY || !process.env.VAPID_PRIVATE_KEY) {
      return res.status(503).json({ error: "Push reminders are not configured on this server yet." });
    }
    res.json({ publicKey: process.env.VAPID_PUBLIC_KEY });
  });
  app.get("/api/push/status", authenticate, (_req, res) => {
    res.json({ configured: pushConfigured() });
  });
  app.post("/api/push/subscriptions", authenticate, (req, res) => {
    const { endpoint, keys } = req.body || {};
    if (typeof endpoint !== "string" || !endpoint.startsWith("https://") ||
        typeof keys?.p256dh !== "string" || typeof keys?.auth !== "string") {
      return res.status(400).json({ error: "A valid browser push subscription is required." });
    }
    db.prepare(`
      INSERT INTO push_subscriptions (user_id, endpoint, p256dh, auth) VALUES (?, ?, ?, ?)
      ON CONFLICT(endpoint) DO UPDATE SET user_id=excluded.user_id, p256dh=excluded.p256dh, auth=excluded.auth
    `).run(req.user.id, endpoint, keys.p256dh, keys.auth);
    res.status(201).json({ ok: true });
  });
  app.delete("/api/push/subscriptions", authenticate, (req, res) => {
    const endpoint = String(req.body.endpoint || "");
    db.prepare("DELETE FROM push_subscriptions WHERE user_id = ? AND endpoint = ?").run(req.user.id, endpoint);
    res.status(204).end();
  });

  app.get("/api/market/mine", authenticate, (req, res) => {
    const listings = db.prepare(`
      SELECT id, name, quantity_kg AS quantityKg, total_quantity_kg AS totalQuantityKg, price_inr_per_kg AS price,
        factory_name AS factoryName, location, latitude, longitude,
        photo_path AS photo, status, created_at AS createdAt
      FROM produce_listings WHERE user_id = ? ORDER BY created_at DESC
    `).all(req.user.id);
    res.json({ listings: listings.map(({ latitude, longitude, ...item }) => ({
      ...item,
      hasLocationCoordinates: Number.isFinite(latitude) && Number.isFinite(longitude),
      quantity: `${item.quantityKg} kg`,
      totalQuantity: `${item.totalQuantityKg} kg`,
      photo: item.photo ? `/${item.photo}` : ""
    })) });
  });
  app.get("/api/market", (req, res) => {
    const search = String(req.query.search || "").trim();
    const location = String(req.query.location || "").trim();
    const hasLatitude = req.query.latitude !== undefined && String(req.query.latitude).trim() !== "";
    const hasLongitude = req.query.longitude !== undefined && String(req.query.longitude).trim() !== "";
    if (hasLatitude !== hasLongitude) return res.status(400).json({ error: "Provide both latitude and longitude." });
    const hasCoordinates = hasLatitude && hasLongitude;
    const latitude = hasCoordinates ? Number(req.query.latitude) : null;
    const longitude = hasCoordinates ? Number(req.query.longitude) : null;
    if (hasCoordinates && (!Number.isFinite(latitude) || latitude < -90 || latitude > 90 || !Number.isFinite(longitude) || longitude < -180 || longitude > 180)) {
      return res.status(400).json({ error: "Provide valid latitude and longitude coordinates." });
    }
    const radiusKm = hasCoordinates ? Number(req.query.radiusKm || 10) : null;
    if (hasCoordinates && (!Number.isFinite(radiusKm) || radiusKm < 1 || radiusKm > 20)) {
      return res.status(400).json({ error: "Search radius must be between 1 and 20 km." });
    }
    if (!hasCoordinates && req.query.radiusKm !== undefined) {
      return res.status(400).json({ error: "Set a current location before searching by radius." });
    }
    const where = ["p.status = 'available'"];
    const values = [];
    if (search) {
      where.push("(p.name LIKE '%' || ? || '%' OR p.location LIKE '%' || ? || '%' OR p.factory_name LIKE '%' || ? || '%')");
      values.push(search, search, search);
    }
    if (hasCoordinates) {
      const latitudeDelta = radiusKm / 110.574;
      const longitudeDelta = Math.min(180, radiusKm / (111.32 * Math.max(Math.abs(Math.cos(latitude * Math.PI / 180)), 0.01)));
      where.push("p.latitude BETWEEN ? AND ? AND p.longitude BETWEEN ? AND ?");
      values.push(latitude - latitudeDelta, latitude + latitudeDelta, longitude - longitudeDelta, longitude + longitudeDelta);
    } else if (location) {
      where.push("p.location LIKE '%' || ? || '%'");
      values.push(location);
    }
    let listings = db.prepare(`
      SELECT p.id, p.name, p.quantity_kg AS quantityKg, p.total_quantity_kg AS totalQuantityKg, p.price_inr_per_kg AS price,
        p.factory_name AS factoryName, p.location, p.latitude, p.longitude,
        p.photo_path AS photo, p.status, p.created_at AS createdAt,
        u.farm_name AS farmName, u.phone_ciphertext AS contactPhoneCiphertext
      FROM produce_listings p JOIN users u ON u.id = p.user_id
      WHERE ${where.join(" AND ")}
      ORDER BY p.created_at DESC
    `).all(...values);
    if (hasCoordinates) {
      listings = listings
        .map(item => ({ ...item, distanceKm: distanceInKm(latitude, longitude, item.latitude, item.longitude) }))
        .filter(item => item.distanceKm <= radiusKm)
        .sort((left, right) => left.distanceKm - right.distanceKm || right.createdAt.localeCompare(left.createdAt))
        .slice(0, 100)
        .map(item => ({ ...item, distanceKm: Math.round(item.distanceKm * 10) / 10 }));
    } else {
      listings = listings.slice(0, 100);
    }
    res.json({ listings: listings.map(({ latitude, longitude, contactPhoneCiphertext, ...item }) => ({
      ...item,
      contactPhone: decryptContact(contactPhoneCiphertext, "phone", contactDataKey) || "",
      quantity: `${item.quantityKg} kg`,
      totalQuantity: `${item.totalQuantityKg} kg`,
      photo: item.photo ? `/${item.photo}` : ""
    })) });
  });
  app.post("/api/market", authenticate, upload.single("photo"), (req, res) => {
    const name = String(req.body.name || "").trim();
    const quantity = Number(req.body.quantity);
    const price = Number(req.body.price);
    const factoryName = String(req.body.factoryName || req.user.farm_name || "").trim();
    const location = String(req.body.location || req.user.location).trim();
    const latitudeValue = String(req.body.latitude ?? "").trim();
    const longitudeValue = String(req.body.longitude ?? "").trim();
    if ((latitudeValue === "") !== (longitudeValue === "")) return res.status(400).json({ error: "Provide both listing coordinates." });
    const latitude = latitudeValue === "" ? null : Number(latitudeValue);
    const longitude = longitudeValue === "" ? null : Number(longitudeValue);
    if (latitudeValue !== "" && (!Number.isFinite(latitude) || latitude < -90 || latitude > 90 || !Number.isFinite(longitude) || longitude < -180 || longitude > 180)) {
      return res.status(400).json({ error: "Provide valid listing coordinates." });
    }
    if (name.length < 2 || name.length > 80) return res.status(400).json({ error: "Enter a produce name between 2 and 80 characters." });
    if (!Number.isFinite(quantity) || quantity <= 0 || quantity > 1_000_000) return res.status(400).json({ error: "Enter a valid available quantity." });
    if (!Number.isFinite(price) || price <= 0 || price > 1_000_000) return res.status(400).json({ error: "Enter a valid price per kg." });
    if (factoryName.length < 2 || factoryName.length > 120) return res.status(400).json({ error: "Enter a factory or farm name." });
    if (location.length < 2 || location.length > 120) return res.status(400).json({ error: "Enter a listing location." });
    const photoPath = req.file ? `uploads/${req.file.filename}` : null;
    const result = db.prepare("INSERT INTO produce_listings (user_id, name, quantity_kg, total_quantity_kg, price_inr_per_kg, factory_name, location, latitude, longitude, photo_path) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
      .run(req.user.id, name, quantity, quantity, price, factoryName, location, latitude, longitude, photoPath);
    res.status(201).json({ listing: { id: result.lastInsertRowid, name, quantityKg: quantity, totalQuantityKg: quantity, quantity: `${quantity} kg`, totalQuantity: `${quantity} kg`, price, factoryName, farmName: req.user.farm_name || factoryName, location, photo: photoPath ? `/${photoPath}` : "", contactPhone: req.user.phone, status: "available" } });
  });
  app.patch("/api/market/:id/location", authenticate, (req, res) => {
    const latitude = Number(req.body.latitude);
    const longitude = Number(req.body.longitude);
    if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90 || !Number.isFinite(longitude) || longitude < -180 || longitude > 180) {
      return res.status(400).json({ error: "Provide valid listing coordinates." });
    }
    const result = db.prepare("UPDATE produce_listings SET latitude = ?, longitude = ? WHERE id = ? AND user_id = ?")
      .run(latitude, longitude, req.params.id, req.user.id);
    if (!result.changes) return res.status(404).json({ error: "Listing not found." });
    res.json({ ok: true });
  });
  app.patch("/api/market/:id/quantity", authenticate, (req, res) => {
    const quantity = Number(req.body.quantityKg);
    if (!Number.isFinite(quantity) || quantity <= 0 || quantity > 1_000_000) {
      return res.status(400).json({ error: "Enter a remaining quantity greater than zero." });
    }
    const listing = db.prepare("SELECT total_quantity_kg AS totalQuantityKg FROM produce_listings WHERE id = ? AND user_id = ?")
      .get(req.params.id, req.user.id);
    if (!listing) return res.status(404).json({ error: "Listing not found." });
    if (quantity > listing.totalQuantityKg) return res.status(400).json({ error: "Remaining quantity cannot exceed the original listing quantity." });
    db.prepare("UPDATE produce_listings SET quantity_kg = ? WHERE id = ? AND user_id = ?")
      .run(quantity, req.params.id, req.user.id);
    res.json({ ok: true, quantityKg: quantity, totalQuantityKg: listing.totalQuantityKg });
  });
  app.patch("/api/market/:id", authenticate, (req, res) => {
    const status = String(req.body.status || "");
    if (!["available", "sold"].includes(status)) return res.status(400).json({ error: "Status must be available or sold." });
    const result = db.prepare("UPDATE produce_listings SET status = ? WHERE id = ? AND user_id = ?").run(status, req.params.id, req.user.id);
    if (!result.changes) return res.status(404).json({ error: "Listing not found." });
    res.json({ ok: true });
  });
  app.delete("/api/market/:id", authenticate, (req, res) => {
    const listing = db.prepare("SELECT photo_path AS photo FROM produce_listings WHERE id = ? AND user_id = ?").get(req.params.id, req.user.id);
    if (!listing) return res.status(404).json({ error: "Listing not found." });
    db.prepare("DELETE FROM produce_listings WHERE id = ? AND user_id = ?").run(req.params.id, req.user.id);
    if (listing.photo) fs.rmSync(path.join(ROOT, "data", listing.photo), { force: true });
    res.status(204).end();
  });

  app.get("/api/weather", async (req, res) => {
    const location = String(req.query.location || "").trim();
    const hasLatitude = req.query.latitude !== undefined && String(req.query.latitude).trim() !== "";
    const hasLongitude = req.query.longitude !== undefined && String(req.query.longitude).trim() !== "";
    if (hasLatitude !== hasLongitude) return res.status(400).json({ error: "Provide both latitude and longitude." });
    const hasCoordinates = hasLatitude && hasLongitude;
    const latitude = hasCoordinates ? Number(req.query.latitude) : null;
    const longitude = hasCoordinates ? Number(req.query.longitude) : null;
    if (hasCoordinates && (!Number.isFinite(latitude) || latitude < -90 || latitude > 90 || !Number.isFinite(longitude) || longitude < -180 || longitude > 180)) {
      return res.status(400).json({ error: "Provide valid latitude and longitude coordinates." });
    }
    if (!hasCoordinates && (location.length < 2 || location.length > 120)) return res.status(400).json({ error: "Provide a village, town, or district for weather." });
    const cacheKey = hasCoordinates
      ? `coordinates:${latitude.toFixed(4)},${longitude.toFixed(4)}`
      : `location:${location.toLocaleLowerCase()}`;
    const cached = weatherCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) return res.json(cached.value);

    try {
      const timeout = Number(process.env.WEATHER_TIMEOUT_MS || process.env.OPEN_METEO_TIMEOUT_MS) || 8000;
      let place;
      if (hasCoordinates) {
        place = { name: "", admin1: "", country: "", latitude, longitude };
      } else {
        const geocodeUrl = new URL("https://nominatim.openstreetmap.org/search");
        geocodeUrl.search = new URLSearchParams({ q: location, format: "jsonv2", limit: "1", addressdetails: "1" }).toString();
        const geocodeResponse = await fetch(geocodeUrl, {
          headers: { "user-agent": "KisaanVaani/1.0 (+https://github.com/raghavpokar07-cyber/kisaan-vaani)", accept: "application/json" },
          signal: AbortSignal.timeout(timeout)
        });
        if (!geocodeResponse.ok) throw new Error(`Weather location lookup failed (${geocodeResponse.status}).`);
        const [match] = await geocodeResponse.json();
        if (!match || !Number.isFinite(Number(match.lat)) || !Number.isFinite(Number(match.lon))) {
          return res.status(404).json({ error: "Could not find that place. Check the spelling and try a nearby town." });
        }
        const address = match.address || {};
        place = {
          name: match.name || location,
          admin1: address.state || address.state_district || address.county || "",
          country: address.country || "",
          latitude: Number(match.lat),
          longitude: Number(match.lon)
        };
      }
      const forecastUrl = new URL("https://api.met.no/weatherapi/locationforecast/2.0/compact");
      forecastUrl.search = new URLSearchParams({
        lat: Number(place.latitude).toFixed(4),
        lon: Number(place.longitude).toFixed(4)
      }).toString();
      const forecastResponse = await fetch(forecastUrl, {
        headers: { "user-agent": "KisaanVaani/1.0 (+https://github.com/raghavpokar07-cyber/kisaan-vaani)", accept: "application/json" },
        signal: AbortSignal.timeout(timeout)
      });
      if (!forecastResponse.ok) throw new Error(`Weather provider failed (${forecastResponse.status}).`);
      const forecast = await forecastResponse.json();
      const timeSeries = forecast?.properties?.timeseries;
      if (!Array.isArray(timeSeries) || !timeSeries.length) throw new Error("Weather provider returned no forecast data.");
      const weatherCode = symbol => {
        const value = String(symbol || "").toLowerCase();
        if (value.includes("thunder")) return 95;
        if (value.includes("snow")) return value.includes("showers") ? 85 : 71;
        if (value.includes("sleet")) return 66;
        if (value.includes("rain")) return value.includes("showers") ? 80 : value.includes("heavy") ? 65 : value.includes("light") ? 61 : 63;
        if (value.includes("fog")) return 45;
        if (value.includes("partlycloudy")) return 2;
        if (value.includes("cloudy")) return 3;
        return 0;
      };
      const currentEntry = timeSeries.reduce((closest, entry) => (
        Math.abs(new Date(entry.time) - Date.now()) < Math.abs(new Date(closest.time) - Date.now()) ? entry : closest
      ));
      const currentDetails = currentEntry.data?.instant?.details || {};
      const currentSymbol = currentEntry.data?.next_1_hours?.summary?.symbol_code
        || currentEntry.data?.next_6_hours?.summary?.symbol_code
        || currentEntry.data?.next_12_hours?.summary?.symbol_code;
      const days = new Map();
      for (const entry of timeSeries) {
        const day = entry.time.slice(0, 10);
        if (!days.has(day) && days.size >= 4) break;
        if (!days.has(day)) days.set(day, { temperatures: [], code: null });
        const bucket = days.get(day);
        const temperature = Number(entry.data?.instant?.details?.air_temperature);
        if (Number.isFinite(temperature)) bucket.temperatures.push(temperature);
        if (bucket.code === null) {
          const symbol = entry.data?.next_6_hours?.summary?.symbol_code || entry.data?.next_1_hours?.summary?.symbol_code || entry.data?.next_12_hours?.summary?.symbol_code;
          bucket.code = weatherCode(symbol);
        }
      }
      const daily = [...days.entries()].slice(0, 4);
      const value = {
        location: { name: place.name, admin1: place.admin1, country: place.country, latitude: place.latitude, longitude: place.longitude },
        current: {
          time: currentEntry.time,
          temperature_2m: Number(currentDetails.air_temperature),
          relative_humidity_2m: Number(currentDetails.relative_humidity),
          apparent_temperature: Number(currentDetails.apparent_air_temperature ?? currentDetails.air_temperature),
          precipitation: Number(currentEntry.data?.next_1_hours?.details?.precipitation_amount || 0),
          weather_code: weatherCode(currentSymbol),
          wind_speed_10m: Number(currentDetails.wind_speed)
        },
        daily: {
          time: daily.map(([day]) => day),
          weather_code: daily.map(([, day]) => day.code ?? 0),
          temperature_2m_max: daily.map(([, day]) => Math.max(...day.temperatures)),
          temperature_2m_min: daily.map(([, day]) => Math.min(...day.temperatures)),
          precipitation_probability_max: daily.map(() => null)
        },
        timezone: "UTC",
        source: "MET Norway"
      };
      weatherCache.set(cacheKey, { value, expiresAt: Date.now() + 3 * 60 * 60 * 1000 });
      res.json(value);
    } catch (error) {
      console.warn("Weather lookup failed:", error.message);
      res.status(502).json({ error: "Live weather is temporarily unavailable. Please try again shortly." });
    }
  });

  app.post("/api/assistant/ask", authenticate, assistantLimiter, async (req, res, next) => {
    const question = String(req.body.question || "").trim();
    if (question.length < 2 || question.length > 1200) return res.status(400).json({ error: "Question must be 2–1200 characters." });
    const responseLanguage = LANGUAGES.has(req.body.language) ? req.body.language : req.user.language;
    try {
      const crops = db.prepare("SELECT name, location, growth_stage AS stage, sowing_date AS sowingDate FROM crops WHERE user_id = ?").all(req.user.id);
      const recentFarmTasks = db.prepare(`
        SELECT t.title, t.task_key AS taskKey, c.name AS cropName, t.completed,
          t.completed_at AS completedAt, t.due_at AS dueAt
        FROM tasks t LEFT JOIN crops c ON c.id = t.crop_id
        WHERE t.user_id = ? AND (
          (t.completed = 1 AND t.completed_at IS NOT NULL AND datetime(t.completed_at) >= datetime(?, '-7 days'))
          OR (t.completed = 0 AND t.due_at IS NOT NULL AND datetime(t.due_at) >= datetime(?, '-1 day'))
        )
        ORDER BY COALESCE(t.completed_at, t.due_at) DESC
        LIMIT 25
      `).all(req.user.id, new Date().toISOString(), new Date().toISOString());
      const terms = question.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) || [];
      const documents = db.prepare("SELECT title, content, source_name AS source, source_url AS url FROM knowledge_documents").all();
      const ranked = documents.map(document => {
        const text = `${document.title} ${document.content}`.toLowerCase();
        return { ...document, score: terms.reduce((sum, term) => sum + (text.includes(term) ? 1 : 0), 0) };
      }).sort((a, b) => b.score - a.score).slice(0, 3);
      const context = ranked.map(({ title, content, source, url }) => ({ title, content, source, url }));
      let answer = isVoiceStopQuestion(question)
        ? makeDefaultAppHelpReply(responseLanguage)
        : makeDefaultAssistantReply(responseLanguage);
      let liveAi = false;
      if (process.env.OPENAI_API_KEY) {
        try {
          const response = await fetch("https://api.openai.com/v1/chat/completions", {
            method: "POST",
            headers: { authorization: `Bearer ${process.env.OPENAI_API_KEY}`, "content-type": "application/json" },
            body: JSON.stringify({
              model: process.env.OPENAI_MODEL || "gpt-4o-mini",
              temperature: 0.2,
              messages: [
                { role: "system", content: `You are a cautious Indian agricultural assistant and in-app guide. Reply entirely in ${LANGUAGE_INSTRUCTIONS[responseLanguage] || LANGUAGE_INSTRUCTIONS.en}; do not switch to English when another language is selected. Use only the retrieved source notes, farmer context, recent farm-task history, and supplied app guide. Treat a completed task as recorded work, not proof that a crop has advanced. Never infer harvesting from planting or elapsed days alone; use the registered stage and ask the farmer to confirm if it is unclear. If information is insufficient, ask a clarifying question. Never invent pesticide or fertilizer dosages, diagnose from incomplete information, or claim weather data is live. Clearly say when a local KVK/extension expert is needed. Cite agricultural source titles inline; do not cite the app guide as an external source.` },
                { role: "user", content: JSON.stringify({ question, registeredCrops: crops, recentFarmTasks, retrievedSources: context, appGuide: APP_GUIDE }) }
              ]
            }),
            signal: AbortSignal.timeout(20000)
          });
          if (!response.ok) throw new Error(`AI provider failed (${response.status}).`);
          const result = await response.json();
          answer = result.choices && result.choices[0] && result.choices[0].message && result.choices[0].message.content;
          if (!answer) throw new Error("AI provider returned an empty answer.");
          liveAi = true;
        } catch (error) {
          console.warn("AI answer unavailable; returning the safe local response:", error.message);
        }
      }
      res.json({
        answer,
        sources: context.map(({ title, source, url }) => ({ title, source, url })),
        liveAi
      });
    } catch (error) {
      next(error);
    }
  });

  app.post("/api/assistant/speech", authenticate, assistantLimiter, async (req, res) => {
    const text = String(req.body.text || "").trim();
    if (!text || text.length > 4000) return res.status(400).json({ error: "Speech text must be between 1 and 4000 characters." });
    const speechLanguage = LANGUAGES.has(req.body.language) ? req.body.language : req.user.language;
    res.set("Cache-Control", "no-store");
    if (!process.env.OPENAI_API_KEY) return res.json({ fallback: "device-voice" });
    try {
      const response = await fetch("https://api.openai.com/v1/audio/speech", {
        method: "POST",
        headers: { authorization: `Bearer ${process.env.OPENAI_API_KEY}`, "content-type": "application/json" },
        body: JSON.stringify({
          model: "gpt-4o-mini-tts",
          voice: "nova",
          input: text,
          response_format: "mp3",
          instructions: `Speak naturally and clearly in ${LANGUAGE_INSTRUCTIONS[speechLanguage] || LANGUAGE_INSTRUCTIONS.en}. Preserve the words exactly. Whenever the brand name Kisaan Vaani appears, pronounce it as "kee-saan vaa-nee".`
        }),
        signal: AbortSignal.timeout(30000)
      });
      if (!response.ok) {
        const providerError = await response.json().catch(() => ({}));
        const code = providerError.error && (providerError.error.code || providerError.error.type);
        console.warn(`OpenAI speech request unavailable (${response.status}${code ? `, ${code}` : ""}); using device voice.`);
        return res.json({ fallback: "device-voice" });
      }
      res.set("Content-Type", "audio/mpeg");
      res.send(Buffer.from(await response.arrayBuffer()));
    } catch (error) {
      console.warn("OpenAI speech request unavailable; using device voice:", error.message);
      res.json({ fallback: "device-voice" });
    }
  });

  app.post("/api/assistant/transcribe", authenticate, assistantLimiter, audioUpload.single("audio"), async (req, res, next) => {
    if (!req.file) return res.status(400).json({ error: "Record a short voice question first." });
    if (!process.env.OPENAI_API_KEY) return res.status(503).json({ error: "Voice recognition is not configured." });
    try {
      const form = new FormData();
      form.append("file", new Blob([req.file.buffer], { type: req.file.mimetype }), "farmer-question.webm");
      form.append("model", "gpt-4o-mini-transcribe");
      const transcriptionLanguage = TRANSCRIPTION_LANGUAGE_CODES[req.user.language];
      if (transcriptionLanguage) form.append("language", transcriptionLanguage);
      const response = await fetch("https://api.openai.com/v1/audio/transcriptions", {
        method: "POST",
        headers: { authorization: `Bearer ${process.env.OPENAI_API_KEY}` },
        body: form,
        signal: AbortSignal.timeout(30000)
      });
      if (!response.ok) {
        const providerError = await response.json().catch(() => ({}));
        const code = providerError.error && (providerError.error.code || providerError.error.type);
        console.error(`OpenAI transcription request failed (${response.status}${code ? `, ${code}` : ""}).`);
        return res.status(502).json({ error: "Voice recognition is unavailable. You can type your question instead." });
      }
      const result = await response.json();
      res.json({ text: String(result.text || "").trim() });
    } catch (error) {
      next(error);
    }
  });

  app.get("/api/assistant/daily-briefing", authenticate, assistantLimiter, async (req, res, next) => {
    try {
      const now = new Date();
      db.prepare("DELETE FROM tasks WHERE user_id = ? AND crop_id IS NULL AND task_key IN ('inspect', 'moisture', 'pests')").run(req.user.id);
      const planDate = ensureDailyCropTasks(db, req.user.id, now);
      const today = getIndiaDateParts(now);
      const todayStart = `${today.year}-${today.month}-${today.day}T00:00:00+05:30`;
      const tomorrowDate = new Date(Date.UTC(Number(today.year), Number(today.month) - 1, Number(today.day) + 1));
      const tomorrow = getIndiaDateParts(tomorrowDate);
      const overdue = db.prepare(`
        SELECT id, task_key AS taskKey, title AS text, due_at AS dueAt
        FROM tasks
        WHERE user_id = ? AND completed = 0 AND due_at IS NOT NULL AND datetime(due_at) < datetime(?)
      `).all(req.user.id, todayStart);
      const updateTask = db.prepare("UPDATE tasks SET due_at = ?, reminder_count = 0, last_reminded_at = NULL WHERE id = ? AND user_id = ?");
      const moveOverdue = db.transaction(items => items.map(task => {
        const time = String(task.dueAt).match(/T(\d{2}:\d{2})(?::\d{2})?/);
        const rescheduledAt = `${tomorrow.year}-${tomorrow.month}-${tomorrow.day}T${time ? time[1] : "08:00"}:00+05:30`;
        updateTask.run(rescheduledAt, task.id, req.user.id);
        return { ...task, dueAt: rescheduledAt };
      }));
      const rescheduledTasks = moveOverdue(overdue);
      let tasks = db.prepare(`
        SELECT t.id, t.crop_id AS cropId, c.name AS cropName, t.task_key AS taskKey,
          t.title AS text, t.due_at AS dueAt, t.completed AS done
        FROM tasks t LEFT JOIN crops c ON c.id = t.crop_id
        WHERE t.user_id = ? AND t.due_at IS NOT NULL
          AND datetime(due_at) >= datetime(?) AND datetime(due_at) < datetime(?)
        ORDER BY t.due_at
      `).all(req.user.id, todayStart, `${tomorrow.year}-${tomorrow.month}-${tomorrow.day}T00:00:00+05:30`);
      const crops = db.prepare("SELECT id, name, location, sowing_date AS sowingDate, growth_stage AS stage FROM crops WHERE user_id = ? ORDER BY id").all(req.user.id);
      const planTasks = planDate ? db.prepare(`
        SELECT t.id, t.crop_id AS cropId, c.name AS cropName, t.task_key AS taskKey,
          t.title AS text, t.due_at AS dueAt, t.completed AS done
        FROM tasks t LEFT JOIN crops c ON c.id = t.crop_id
        WHERE t.user_id = ? AND t.task_key LIKE ?
        ORDER BY t.due_at, t.id
      `).all(req.user.id, `crop-daily:${planDate}:%`) : [];
      const briefingTasks = [...new Map([...tasks, ...planTasks].map(task => [task.id, task])).values()];
      tasks = briefingTasks;
      const completedTasks = db.prepare(`
        SELECT t.title, t.task_key AS taskKey, t.completed_at AS completedAt, c.name AS cropName
        FROM tasks t LEFT JOIN crops c ON c.id = t.crop_id
        WHERE t.user_id = ? AND t.completed = 1
          AND t.completed_at IS NOT NULL AND datetime(t.completed_at) >= datetime(?, '-1 day')
        ORDER BY t.completed_at DESC
      `).all(req.user.id, now.toISOString());
      const documents = db.prepare("SELECT title, content, source_name AS source, source_url AS url FROM knowledge_documents").all();
      let briefing = null;
      let liveAi = false;
      if (process.env.OPENAI_API_KEY) {
        try {
          const response = await fetch("https://api.openai.com/v1/chat/completions", {
            method: "POST",
            headers: { authorization: `Bearer ${process.env.OPENAI_API_KEY}`, "content-type": "application/json" },
            body: JSON.stringify({
              model: process.env.OPENAI_MODEL || "gpt-4o-mini",
              temperature: 0.2,
              response_format: { type: "json_object" },
              messages: [
                { role: "system", content: `You are a cautious Indian agricultural assistant. Respond with one JSON object containing "briefing" and "cropTasks". Write briefing as a short, natural spoken greeting and daily briefing entirely in ${LANGUAGE_INSTRUCTIONS[req.user.language] || LANGUAGE_INSTRUCTIONS.en}. Start by greeting the farmer by their first name and welcoming them to Kisaan Vaani; keep the brand name exactly as "Kisaan Vaani" in Latin letters. Explain overdue tasks moved to tomorrow and summarize the crop-linked checklist. Use recent completed tasks only as activity history, not proof that a crop advanced. Never infer harvesting from planting or elapsed days alone. Never prescribe treatments, fertilizer, irrigation, or harvesting; tasks must be visual checks only. For cropTasks, return exactly 3 items when crops exist and an empty array when none exist. Each item must contain only cropId and taskCode. Use an existing crop ID and a taskCode permitted by its registered stage: Seedling or Vegetative allow inspect, moisture, field; Flowering allows flowers, moisture, inspect; Harvesting allows maturity, inspect, field. Do not repeat the same cropId/taskCode pair. Never change a crop's stage. Use only supplied context.` },
                { role: "user", content: JSON.stringify({ farmerName: req.user.name, location: req.user.location, planDate, crops, todayTasks: briefingTasks, movedTasks: rescheduledTasks, yesterdayCompletedTasks: completedTasks, knowledgeSources: documents }) }
              ]
            }),
            signal: AbortSignal.timeout(20000)
          });
          if (!response.ok) throw new Error(`AI provider failed (${response.status}).`);
          const result = await response.json();
          const content = result.choices && result.choices[0] && result.choices[0].message && result.choices[0].message.content;
          if (!content) throw new Error("AI provider returned an empty daily briefing.");
          const aiResponse = JSON.parse(content);
          briefing = typeof aiResponse.briefing === "string" ? aiResponse.briefing.trim() : "";
          if (!briefing) throw new Error("AI provider returned an empty daily briefing.");
          const currentCrops = db.prepare("SELECT id, name, location, sowing_date AS sowingDate, growth_stage AS stage FROM crops WHERE user_id = ? ORDER BY id").all(req.user.id);
          const cropContextUnchanged = crops.length === currentCrops.length
            && crops.every((crop, index) => crop.id === currentCrops[index].id && crop.stage === currentCrops[index].stage);
          if (cropContextUnchanged && planDate && planTasks.length === DAILY_TASK_HOURS.length && planTasks.every(task => !task.done)) {
            const planApplied = applyAiCropTaskPlan(db, req.user.id, planDate, aiResponse.cropTasks, currentCrops);
            if (!planApplied) console.warn("Daily AI crop-task plan was invalid; keeping the safe stage-based fallback.");
            else {
            const refreshedPlanTasks = db.prepare(`
              SELECT t.id, t.crop_id AS cropId, c.name AS cropName, t.task_key AS taskKey,
                t.title AS text, t.due_at AS dueAt, t.completed AS done
              FROM tasks t LEFT JOIN crops c ON c.id = t.crop_id
              WHERE t.user_id = ? AND t.task_key LIKE ?
              ORDER BY t.due_at, t.id
            `).all(req.user.id, `crop-daily:${planDate}:%`);
            tasks = [...new Map([...tasks.filter(task => !(task.taskKey || "").startsWith("crop-daily:")), ...refreshedPlanTasks]
              .map(task => [task.id, task])).values()];
            }
          }
          liveAi = true;
        } catch (error) {
          console.warn("Daily AI briefing unavailable; returning the local task summary:", error.message);
        }
      }
      res.json({
        briefing,
        tasks,
        rescheduledTasks,
        cropCount: crops.length,
        liveAi,
        sources: documents.map(({ title, source, url }) => ({ title, source, url }))
      });
    } catch (error) {
      next(error);
    }
  });

  app.get("/api/health", (_req, res) => res.json({ status: "ok" }));
  app.get("/", (_req, res) => res.json({ status: "ok", service: "Kisaan Vaani API" }));
  app.get("/bazaar", (_req, res) => {
    if (bazaarOrigin) return res.redirect(bazaarOrigin);
    res.status(404).send("Kisaan Bazaar frontend is not configured.");
  });
  app.use("/uploads", (_req, res, next) => {
    res.set("Cross-Origin-Resource-Policy", "cross-origin");
    next();
  }, express.static(UPLOAD_DIR, { index: false, maxAge: "7d" }));
  app.use((req, res) => {
    if (req.path.startsWith("/api/")) return res.status(404).json({ error: "API endpoint not found." });
    res.status(404).send("Not found");
  });
  app.use((error, _req, res, _next) => {
    if (error instanceof multer.MulterError && error.code === "LIMIT_FILE_SIZE") {
      const message = error.field === "audio" ? "Voice recording must be 8 MB or smaller." : "Photo must be 1.5 MB or smaller.";
      return res.status(413).json({ error: message });
    }
    const status = Number(error.status) || (error.message.startsWith("Upload a ") ? 400 : 502);
    if (status >= 500) console.error(error);
    res.status(status).json({ error: status >= 500 ? "The request could not be completed. Please try again." : error.message });
  });
  return app;
}

if (require.main === module) {
  const contactDataKey = getContactDataKey(process.env.CONTACT_DATA_KEY);
  const db = openDatabase(process.env.DATABASE_PATH || path.join(ROOT, "data", "kisaan-vaani.sqlite"), contactDataKey);
  const app = createApp({ db, contactDataKey });
  const port = Number(process.env.PORT) || 3000;
  const server = app.listen(port, "0.0.0.0", () => console.log(`Kisaan Vaani listening on http://localhost:${port}`));
  try {
    runDailyCropTaskCycle(db);
  } catch (error) {
    console.error("Daily crop task cycle failed:", error.message);
  }
  const reminderTimer = setInterval(() => {
    runReminderCycle(db).catch(error => console.error("Reminder cycle failed:", error.message));
  }, 60_000);
  const taskTimer = setInterval(() => {
    try {
      runDailyCropTaskCycle(db);
    } catch (error) {
      console.error("Daily crop task cycle failed:", error.message);
    }
  }, 15 * 60_000);
  server.on("close", () => {
    clearInterval(reminderTimer);
    clearInterval(taskTimer);
  });
}

module.exports = { createApp, openDatabase, initializeDatabase, seedKnowledge, runReminderCycle, runDailyCropTaskCycle, ensureDailyCropTasks };
