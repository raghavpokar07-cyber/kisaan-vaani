const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const Database = require("better-sqlite3");
const { createApp } = require("../server");

const db = new Database(":memory:");
const bazaarOrigin = "https://kisaan-bazaar.onrender.com";
const app = createApp({ db, jwtSecret: "test-secret-with-sufficient-length", bazaarOrigin });
let server;
let baseUrl;
let cookie = "";

before(async () => {
  server = app.listen(0);
  await new Promise(resolve => server.once("listening", resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  await new Promise(resolve => server.close(resolve));
  db.close();
});

async function request(path, options = {}) {
  const response = await fetch(`${baseUrl}${path}`, {
    ...options,
    headers: {
      ...(options.body instanceof FormData ? {} : { "content-type": "application/json" }),
      ...(cookie ? { cookie } : {}),
      ...options.headers
    }
  });
  return response;
}

test("requires authentication for a farmer's private crops", async () => {
  const response = await request("/api/crops");
  assert.equal(response.status, 401);
  const listings = await request("/api/market/mine");
  assert.equal(listings.status, 401);
});

test("allows public market reads only from the configured Bazaar origin", async () => {
  const allowed = await request("/api/market", { headers: { origin: bazaarOrigin } });
  assert.equal(allowed.headers.get("access-control-allow-origin"), bazaarOrigin);

  const denied = await request("/api/market", { headers: { origin: "https://untrusted.example.test" } });
  assert.equal(denied.headers.get("access-control-allow-origin"), null);

  const preflight = await fetch(`${baseUrl}/api/market`, {
    method: "OPTIONS",
    headers: {
      origin: bazaarOrigin,
      "access-control-request-method": "GET",
      "access-control-request-headers": "accept"
    }
  });
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get("access-control-allow-origin"), bazaarOrigin);
  assert.equal(preflight.headers.get("access-control-allow-methods"), "GET, OPTIONS");
});

test("serves public listing photos with a cross-origin resource policy", async () => {
  const response = await request("/uploads/missing-test-photo.jpg");
  assert.equal(response.headers.get("cross-origin-resource-policy"), "cross-origin");
});

test("generates crop-linked daily tasks only after crops are registered", async () => {
  const response = await request("/api/auth/register", {
    method: "POST",
    body: JSON.stringify({
      name: "Test Farmer",
      farmName: "Test Farms",
      phone: "+919876543210",
      email: "farmer@example.test",
      password: "farmer-pass-2026",
      location: "Anand",
      language: "en"
    })
  });
  assert.equal(response.status, 201);
  cookie = response.headers.get("set-cookie").split(";")[0];
  const user = (await response.json()).user;
  assert.equal(user.name, "Test Farmer");
  assert.equal(user.farmName, "Test Farms");
  assert.equal(user.email, "farmer@example.test");

  const tasksResponse = await request("/api/tasks");
  assert.deepEqual((await tasksResponse.json()).tasks, []);

  const cropResponse = await request("/api/crops", {
    method: "POST",
    body: JSON.stringify({ name: "Cotton", location: "Anand", stage: "Seedling" })
  });
  assert.equal(cropResponse.status, 201);
  const crop = (await cropResponse.json()).crop;
  assert.equal(crop.name, "Cotton");
  const generatedTasks = (await (await request("/api/tasks")).json()).tasks;
  assert.equal(generatedTasks.length, 3);
  assert.ok(generatedTasks.every(task => task.cropId === crop.id));
  assert.ok(generatedTasks.every(task => task.taskKey.startsWith("crop-daily:")));
  assert.deepEqual(new Set(generatedTasks.map(task => task.taskKey.split(":").slice(-1)[0])), new Set(["inspect", "moisture", "field"]));
  assert.equal(generatedTasks[0].done, false);

  const repeatedTasks = (await (await request("/api/tasks")).json()).tasks;
  assert.deepEqual(repeatedTasks.map(task => task.id), generatedTasks.map(task => task.id));

  const updatedProfile = await request("/api/profile", {
    method: "PATCH",
    body: JSON.stringify({ name: "Test Farmer", farmName: "Updated Test Farm", location: "Anand", language: "en" })
  });
  assert.equal((await updatedProfile.json()).user.farmName, "Updated Test Farm");

  for (const language of ["ja", "ml", "raj", "bih", "bgc", "de", "fr", "es", "zh-CN", "ko", "en-GB", "pt-BR", "ne", "hne", "kn", "ms-MY", "af", "as", "bn", "brx", "doi", "ks", "kok", "mai", "mni", "or", "sa", "sat", "sd", "ur"]) {
    const languageResponse = await request("/api/profile", {
      method: "PATCH",
      body: JSON.stringify({ name: "Test Farmer", location: "Anand", language })
    });
    assert.equal(languageResponse.status, 200);
    assert.equal((await languageResponse.json()).user.language, language);
  }
  await request("/api/profile", {
    method: "PATCH",
    body: JSON.stringify({ name: "Test Farmer", farmName: "Test Farms", location: "Anand", language: "en" })
  });
});

test("lets a signed-in farmer change language repeatedly, persists it, and resets to English on logout", async () => {
  for (const language of ["hi", "gu", "ta"]) {
    const update = await request("/api/profile/language", {
      method: "PATCH",
      body: JSON.stringify({ language })
    });
    assert.equal(update.status, 200);
    assert.equal((await update.json()).user.language, language);
  }

  const persistedSession = await request("/api/auth/me");
  assert.equal((await persistedSession.json()).user.language, "ta");

  const logout = await request("/api/auth/logout", { method: "POST" });
  assert.equal(logout.status, 204);
  cookie = "";

  const login = await request("/api/auth/login", {
    method: "POST",
    body: JSON.stringify({ identifier: "farmer@example.test", password: "farmer-pass-2026" })
  });
  assert.equal(login.status, 200);
  cookie = login.headers.get("set-cookie").split(";")[0];
  assert.equal((await login.json()).user.language, "en");
});

test("supports email sign-in and shares farm listings with Kisaan Bazaar", async () => {
  const login = await request("/api/auth/login", {
    method: "POST",
    body: JSON.stringify({ identifier: "farmer@example.test", password: "farmer-pass-2026" })
  });
  assert.equal(login.status, 200);
  cookie = login.headers.get("set-cookie").split(";")[0];

  const listingForm = new FormData();
  listingForm.set("name", "Tomatoes");
  listingForm.set("quantity", "150");
  listingForm.set("price", "24");
  listingForm.set("factoryName", "Test Farms");
  listingForm.set("location", "Anand");
  const createListing = await request("/api/market", { method: "POST", body: listingForm });
  assert.equal(createListing.status, 201);
  const createdListing = await createListing.json();
  assert.equal(createdListing.listing.quantityKg, 150);
  assert.equal(createdListing.listing.totalQuantityKg, 150);
  const updateStock = await request(`/api/market/${createdListing.listing.id}/quantity`, {
    method: "PATCH",
    body: JSON.stringify({ quantityKg: 95 })
  });
  assert.equal(updateStock.status, 200);
  const overstock = await request(`/api/market/${createdListing.listing.id}/quantity`, {
    method: "PATCH",
    body: JSON.stringify({ quantityKg: 151 })
  });
  assert.equal(overstock.status, 400);
  const setListingLocation = await request(`/api/market/${createdListing.listing.id}/location`, {
    method: "PATCH",
    body: JSON.stringify({ latitude: 22.5645, longitude: 72.9289 })
  });
  assert.equal(setListingLocation.status, 200);

  const distantForm = new FormData();
  distantForm.set("name", "Potatoes");
  distantForm.set("quantity", "50");
  distantForm.set("price", "18");
  distantForm.set("factoryName", "Ahmedabad Farm");
  distantForm.set("location", "Ahmedabad");
  distantForm.set("latitude", "23.0225");
  distantForm.set("longitude", "72.5714");
  assert.equal((await request("/api/market", { method: "POST", body: distantForm })).status, 201);

  const listings = await (await request("/api/market?location=Anand")).json();
  assert.equal(listings.listings.length, 1);
  assert.equal(listings.listings[0].name, "Tomatoes");
  assert.equal(listings.listings[0].factoryName, "Test Farms");
  assert.equal(listings.listings[0].farmName, "Test Farms");
  assert.equal(listings.listings[0].farmerName, undefined);
  assert.equal(listings.listings[0].contactPhone, "+919876543210");
  assert.equal(listings.listings[0].quantityKg, 95);
  assert.equal(listings.listings[0].totalQuantityKg, 150);
  const nearbyListings = await (await request("/api/market?latitude=22.5645&longitude=72.9289&radiusKm=10")).json();
  assert.equal(nearbyListings.listings.length, 1);
  assert.equal(nearbyListings.listings[0].distanceKm, 0);
  assert.equal(nearbyListings.listings[0].latitude, undefined);
  const publicNearby = await fetch(`${baseUrl}/api/market?latitude=22.5645&longitude=72.9289&radiusKm=10`);
  assert.equal(publicNearby.status, 200);
  const outsideRadius = await request("/api/market?latitude=22.5645&longitude=72.9289&radiusKm=20.1");
  assert.equal(outsideRadius.status, 400);
  const missingLongitude = await request("/api/market?latitude=22.5645&radiusKm=10");
  assert.equal(missingLongitude.status, 400);
  const invalidWeatherCoordinates = await request("/api/weather?latitude=91&longitude=72");
  assert.equal(invalidWeatherCoordinates.status, 400);
  const owned = await (await request("/api/market/mine")).json();
  assert.equal(owned.listings.length, 2);
  const tomatoesListing = owned.listings.find(item => item.name === "Tomatoes");
  assert.equal(tomatoesListing.status, "available");
  assert.equal(tomatoesListing.hasLocationCoordinates, true);
  assert.equal(tomatoesListing.quantityKg, 95);
  assert.equal(tomatoesListing.totalQuantityKg, 150);

  const markSold = await request(`/api/market/${tomatoesListing.id}`, {
    method: "PATCH",
    body: JSON.stringify({ status: "sold" })
  });
  assert.equal(markSold.status, 200);
  assert.equal((await (await request("/api/market?location=Anand")).json()).listings.length, 0);
  const markAvailable = await request(`/api/market/${tomatoesListing.id}`, {
    method: "PATCH",
    body: JSON.stringify({ status: "available" })
  });
  assert.equal(markAvailable.status, 200);

  const bazaarPage = await fetch(`${baseUrl}/bazaar`, { redirect: "manual" });
  assert.equal(bazaarPage.status, 302);
  assert.equal(bazaarPage.headers.get("location"), bazaarOrigin);
});

test("returns a cached MET Norway forecast when Open-Meteo is unavailable", async () => {
  const originalFetch = global.fetch;
  let providerRequests = 0;
  global.fetch = async (url, options) => {
    const target = String(url);
    if (target.startsWith(baseUrl)) return originalFetch(url, options);
    providerRequests += 1;
    assert.match(options.headers["user-agent"], /KisaanVaani/);
    if (target.startsWith("https://nominatim.openstreetmap.org/")) {
      return new Response(JSON.stringify([{
        name: "Anand",
        lat: "22.5645",
        lon: "72.9289",
        address: { state: "Gujarat", country: "India" }
      }]), { status: 200, headers: { "content-type": "application/json" } });
    }
    if (target.startsWith("https://api.met.no/")) {
      return new Response(JSON.stringify({
        properties: {
          timeseries: [
            { time: "2026-11-24T20:00:00Z", data: { instant: { details: { air_temperature: 24, relative_humidity: 55, wind_speed: 9 } }, next_1_hours: { summary: { symbol_code: "partlycloudy_day" }, details: { precipitation_amount: 0 } } } },
            { time: "2026-11-25T20:00:00Z", data: { instant: { details: { air_temperature: 27, relative_humidity: 48, wind_speed: 11 } }, next_6_hours: { summary: { symbol_code: "lightrain" }, details: { precipitation_amount: 1 } } } }
          ]
        }
      }), { status: 200, headers: { "content-type": "application/json" } });
    }
    throw new Error(`Unexpected weather request: ${target}`);
  };
  try {
    const weather = await request("/api/weather?location=Anand");
    assert.equal(weather.status, 200);
    const forecast = await weather.json();
    assert.equal(forecast.source, "MET Norway");
    assert.equal(forecast.location.name, "Anand");
    assert.ok([24, 27].includes(forecast.current.temperature_2m));
    assert.deepEqual(forecast.daily.weather_code, [2, 61]);

    const cached = await request("/api/weather?location=Anand");
    assert.equal(cached.status, 200);
    assert.equal(providerRequests, 2);
  } finally {
    global.fetch = originalFetch;
  }
});

test("links a signed-in Kisaan Vaani account to Kisaan Bazaar with a short-lived handoff", async () => {
  const start = await fetch(`${baseUrl}/api/auth/bazaar/start?returnTo=${encodeURIComponent(`${bazaarOrigin}/`)}`, {
    redirect: "manual",
    headers: { cookie }
  });
  assert.equal(start.status, 302);
  const destination = new URL(start.headers.get("location"));
  assert.equal(destination.origin, bazaarOrigin);
  const handoff = new URLSearchParams(destination.hash.slice(1)).get("kv_handoff");
  assert.ok(handoff);

  const exchange = await fetch(`${baseUrl}/api/auth/bazaar/exchange`, {
    method: "POST",
    headers: { origin: bazaarOrigin, "content-type": "application/json" },
    body: JSON.stringify({ token: handoff })
  });
  assert.equal(exchange.status, 200);
  assert.equal(exchange.headers.get("access-control-allow-origin"), bazaarOrigin);
  const linked = await exchange.json();
  assert.equal(linked.user.email, "farmer@example.test");
  assert.ok(linked.accessToken);

  const reused = await fetch(`${baseUrl}/api/auth/bazaar/exchange`, {
    method: "POST",
    headers: { origin: bazaarOrigin, "content-type": "application/json" },
    body: JSON.stringify({ token: handoff })
  });
  assert.equal(reused.status, 401);

  const profile = await fetch(`${baseUrl}/api/auth/bazaar/me`, {
    headers: { origin: bazaarOrigin, authorization: `Bearer ${linked.accessToken}` }
  });
  assert.equal(profile.status, 200);
  assert.equal((await profile.json()).user.farmName, "Test Farms");

  const languageUpdate = await fetch(`${baseUrl}/api/auth/bazaar/me`, {
    method: "PATCH",
    headers: { origin: bazaarOrigin, authorization: `Bearer ${linked.accessToken}`, "content-type": "application/json" },
    body: JSON.stringify({ language: "hi" })
  });
  assert.equal(languageUpdate.status, 200);
  assert.equal((await languageUpdate.json()).user.language, "hi");
  await request("/api/profile", { method: "PATCH", body: JSON.stringify({ name: "Test Farmer", farmName: "Test Farms", location: "Anand", language: "en" }) });

  const preflight = await fetch(`${baseUrl}/api/auth/bazaar/me`, {
    method: "OPTIONS",
    headers: {
      origin: bazaarOrigin,
      "access-control-request-method": "PATCH",
      "access-control-request-headers": "authorization, content-type"
    }
  });
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get("access-control-allow-origin"), bazaarOrigin);
  assert.equal(preflight.headers.get("access-control-allow-methods"), "GET, PATCH, OPTIONS");

  const rejectedReturn = await fetch(`${baseUrl}/api/auth/bazaar/start?returnTo=${encodeURIComponent("https://untrusted.example.test/")}`, {
    redirect: "manual",
    headers: { cookie }
  });
  assert.equal(rejectedReturn.status, 400);
});

test("keeps separate Bazaar account tokens and Bazaar login separate from Vaani sessions", async () => {
  const secondRegister = await request("/api/auth/register", {
    method: "POST",
    body: JSON.stringify({
      name: "Second Farmer",
      farmName: "Second Farms",
      phone: "+919876543299",
      email: "second-farmer@example.test",
      password: "second-pass-2026",
      location: "Ahmedabad",
      language: "gu"
    })
  });
  assert.equal(secondRegister.status, 201);

  const secondLogin = await fetch(`${baseUrl}/api/auth/bazaar/login`, {
    method: "POST",
    headers: { origin: bazaarOrigin, "content-type": "application/json" },
    body: JSON.stringify({ identifier: "second-farmer@example.test", password: "second-pass-2026" })
  });
  assert.equal(secondLogin.status, 200);
  assert.doesNotMatch(secondLogin.headers.get("set-cookie") || "", /kv_session=/);
  const second = await secondLogin.json();

  const secondProfile = await fetch(`${baseUrl}/api/auth/bazaar/me`, {
    headers: { origin: bazaarOrigin, authorization: `Bearer ${second.accessToken}` }
  });
  assert.equal(secondProfile.status, 200);
  assert.equal((await secondProfile.json()).user.email, "second-farmer@example.test");

  const firstProfile = await fetch(`${baseUrl}/api/auth/bazaar/me`, {
    headers: { origin: bazaarOrigin, authorization: `Bearer ${second.accessToken}mismatch` }
  });
  assert.equal(firstProfile.status, 401);
});

test("rejects duplicate phone numbers and invalid task input", async () => {
  const duplicate = await request("/api/auth/register", {
    method: "POST",
    body: JSON.stringify({
      name: "Another Farmer",
      farmName: "Another Farm",
      phone: "+919876543210",
      password: "farmer-pass-2026",
      location: "Anand",
      language: "en"
    })
  });
  assert.equal(duplicate.status, 409);

  const duplicateEmail = await request("/api/auth/register", {
    method: "POST",
    body: JSON.stringify({
      name: "Another Farmer",
      farmName: "Another Farm",
      phone: "+919876543211",
      email: "farmer@example.test",
      password: "farmer-pass-2026",
      location: "Anand",
      language: "en"
    })
  });
  assert.equal(duplicateEmail.status, 409);

  const invalidTask = await request("/api/tasks", {
    method: "POST",
    body: JSON.stringify({ title: "x" })
  });
  assert.equal(invalidTask.status, 400);
});

test("generates a personalized welcome and pronunciation-aware speech through OpenAI", async () => {
  const originalFetch = global.fetch;
  const originalApiKey = process.env.OPENAI_API_KEY;
  const providerCalls = [];
  const speechInstructions = [];
  const transcriptionLanguages = [];
  process.env.OPENAI_API_KEY = "test-openai-key";
  global.fetch = async (url, options) => {
    if (!String(url).startsWith("https://api.openai.com/")) return originalFetch(url, options);
    if (url.endsWith("/v1/audio/transcriptions")) {
      assert.equal(options.body.get("model"), "gpt-4o-mini-transcribe");
      transcriptionLanguages.push(options.body.get("language"));
      assert.equal(options.body.get("file").type, "audio/webm");
      providerCalls.push({ url });
      return new Response(JSON.stringify({ text: "Should I water the tomato plants?" }), {
        status: 200,
        headers: { "content-type": "application/json" }
      });
    }
    const body = JSON.parse(options.body);
    providerCalls.push({ url, body });
    if (url.endsWith("/v1/chat/completions")) {
      assert.match(body.messages[0].content, /greeting/i);
      assert.match(body.messages[0].content, /Kisaan Vaani/);
      const context = JSON.parse(body.messages[1].content);
      assert.equal(context.farmerName, "Test Farmer");
      assert.equal(context.crops[0].stage, "Seedling");
      assert.ok(Array.isArray(context.yesterdayCompletedTasks));
      return new Response(JSON.stringify({
        choices: [{ message: { content: JSON.stringify({
          briefing: "Hello Test, welcome to Kisaan Vaani. Check the soil before watering.",
          cropTasks: context.crops.length ? [
            { cropId: context.crops[0].id, taskCode: "inspect" },
            { cropId: context.crops[0].id, taskCode: "moisture" },
            { cropId: context.crops[0].id, taskCode: "field" }
          ] : []
        }) } }]
      }), { status: 200, headers: { "content-type": "application/json" } });
    }
    assert.ok(url.endsWith("/v1/audio/speech"));
    assert.equal(body.voice, "nova");
    speechInstructions.push(body.instructions);
    assert.match(body.instructions, /kee-saan vaa-nee/);
    return new Response(Buffer.from("mock-audio"), { status: 200, headers: { "content-type": "audio/mpeg" } });
  };
  try {
    const briefingResponse = await request("/api/assistant/daily-briefing");
    assert.equal(briefingResponse.status, 200);
    const briefing = await briefingResponse.json();
    assert.equal(briefing.liveAi, true);
    assert.match(briefing.briefing, /welcome to Kisaan Vaani/);
    assert.equal(briefing.tasks.filter(task => task.taskKey.startsWith("crop-daily:")).length, 3);
    assert.ok(briefing.tasks.filter(task => task.taskKey.startsWith("crop-daily:")).every(task => task.taskKey.endsWith(":ai")));

    const speechResponse = await request("/api/assistant/speech", {
      method: "POST",
      body: JSON.stringify({ text: briefing.briefing, language: "en" })
    });
    assert.equal(speechResponse.status, 200);
    assert.match(speechResponse.headers.get("content-type"), /audio\/mpeg/);
    assert.equal(await speechResponse.text(), "mock-audio");

    await request("/api/profile", {
      method: "PATCH",
      body: JSON.stringify({ name: "Test Farmer", location: "Anand", language: "ja" })
    });
    const japaneseSpeech = await request("/api/assistant/speech", {
      method: "POST",
      body: JSON.stringify({ text: "こんにちは", language: "ja" })
    });
    assert.equal(japaneseSpeech.status, 200);
    assert.match(speechInstructions[0], /English/);
    assert.match(speechInstructions[1], /Japanese/);
    const sanskritSpeech = await request("/api/assistant/speech", {
      method: "POST",
      body: JSON.stringify({ text: "सुप्रभातम्", language: "sa" })
    });
    assert.equal(sanskritSpeech.status, 200);
    assert.match(speechInstructions[2], /Sanskrit/);

    await request("/api/profile", {
      method: "PATCH",
      body: JSON.stringify({ name: "Test Farmer", location: "Anand", language: "en" })
    });
    const audio = new FormData();
    audio.append("audio", new Blob(["sample"], { type: "audio/webm" }), "voice.webm");
    const transcriptionResponse = await request("/api/assistant/transcribe", { method: "POST", body: audio });
    assert.equal(transcriptionResponse.status, 200);
    assert.equal((await transcriptionResponse.json()).text, "Should I water the tomato plants?");

    await request("/api/profile", {
      method: "PATCH",
      body: JSON.stringify({ name: "Test Farmer", location: "Anand", language: "ja" })
    });
    const japaneseAudio = new FormData();
    japaneseAudio.append("audio", new Blob(["sample"], { type: "audio/webm" }), "farmer-question.webm");
    const japaneseTranscription = await request("/api/assistant/transcribe", { method: "POST", body: japaneseAudio });
    assert.equal(japaneseTranscription.status, 200);

    await request("/api/profile", {
      method: "PATCH",
      body: JSON.stringify({ name: "Test Farmer", location: "Anand", language: "raj" })
    });
    const dialectAudio = new FormData();
    dialectAudio.append("audio", new Blob(["sample"], { type: "audio/webm" }), "farmer-question.webm");
    const dialectTranscription = await request("/api/assistant/transcribe", { method: "POST", body: dialectAudio });
    assert.equal(dialectTranscription.status, 200);
    assert.deepEqual(transcriptionLanguages, ["en", "ja", null]);

    await request("/api/profile", {
      method: "PATCH",
      body: JSON.stringify({ name: "Test Farmer", location: "Anand", language: "en" })
    });

    const invalidAudio = new FormData();
    invalidAudio.append("audio", new Blob(["not audio"], { type: "text/plain" }), "voice.txt");
    const invalidTranscription = await request("/api/assistant/transcribe", { method: "POST", body: invalidAudio });
    assert.equal(invalidTranscription.status, 400);
    assert.equal(providerCalls.length, 7);
  } finally {
    global.fetch = originalFetch;
    if (originalApiKey === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = originalApiKey;
  }
});

test("returns a local daily plan when the AI provider is unavailable", async () => {
  const originalFetch = global.fetch;
  const originalApiKey = process.env.OPENAI_API_KEY;
  const originalWarn = console.warn;
  let warning = "";
  process.env.OPENAI_API_KEY = "test-openai-key";
  console.warn = message => { warning = message; };
  global.fetch = async (url, options) => {
    if (String(url).startsWith("https://api.openai.com/")) {
      return new Response(JSON.stringify({ error: { code: "insufficient_quota" } }), {
        status: 429,
        headers: { "content-type": "application/json" }
      });

    }
    return originalFetch(url, options);
  };
  try {
    const response = await request("/api/assistant/daily-briefing");
    assert.equal(response.status, 200);
    const result = await response.json();
    assert.equal(result.liveAi, false);
    assert.equal(result.briefing, null);
    assert.ok(Array.isArray(result.tasks));
    assert.match(warning, /Daily AI briefing unavailable/);
  } finally {
    global.fetch = originalFetch;
    console.warn = originalWarn;
    if (originalApiKey === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = originalApiKey;
  }
});

test("completes tasks once and does not recreate a deleted task", async () => {
  const tasks = (await (await request("/api/tasks")).json()).tasks;
  assert.equal(tasks.length, 3);
  const completedResponse = await request(`/api/tasks/${tasks[0].id}`, {
    method: "PATCH",
    body: JSON.stringify({ done: true })
  });
  assert.equal(completedResponse.status, 200);
  const afterComplete = (await (await request("/api/tasks")).json()).tasks;
  const completedTask = afterComplete.find(task => task.id === tasks[0].id);
  assert.equal(completedTask.done, true);
  assert.ok(completedTask.completedAt);
  assert.equal((await request(`/api/tasks/${tasks[0].id}`, {
    method: "PATCH",
    body: JSON.stringify({ done: false })
  })).status, 400);

  assert.equal((await request(`/api/tasks/${tasks[1].id}`, { method: "DELETE" })).status, 204);
  const remainingTasks = (await (await request("/api/tasks")).json()).tasks;
  assert.equal(remainingTasks.length, 2);
  assert.ok(remainingTasks.every(task => task.id !== tasks[1].id));

  const crop = (await (await request("/api/crops")).json()).crops[0];
  assert.equal((await request(`/api/crops/${crop.id}`, {
    method: "PATCH",
    body: JSON.stringify({ stage: "Flowering" })
  })).status, 200);
  const updatedCropTasks = (await (await request("/api/tasks")).json()).tasks;
  const pendingCropTask = updatedCropTasks.find(task => !task.done);
  assert.ok(pendingCropTask.taskKey.endsWith(":inspect:ai"));
});

test("returns clearly labeled safe guidance when an assistant answer cannot use AI", async () => {
  const originalFetch = global.fetch;
  const originalApiKey = process.env.OPENAI_API_KEY;
  const originalWarn = console.warn;
  let warning = "";
  process.env.OPENAI_API_KEY = "test-openai-key";
  console.warn = message => { warning = message; };
  global.fetch = async (url, options) => {
    if (String(url).startsWith("https://api.openai.com/")) {
      return new Response(JSON.stringify({ error: { code: "insufficient_quota" } }), {
        status: 429,
        headers: { "content-type": "application/json" }
      });
    }
    return originalFetch(url, options);
  };
  try {
    const response = await request("/api/assistant/ask", {
      method: "POST",
      body: JSON.stringify({ question: "Why are my cotton leaves yellow?" })
    });
    assert.equal(response.status, 200);
    const result = await response.json();
    assert.equal(result.liveAi, false);
    assert.match(result.answer, /safe crop guidance/i);
    assert.ok(result.sources.length > 0);
    assert.match(warning, /AI answer unavailable/);

    const hindiHelp = await request("/api/assistant/ask", {
      method: "POST",
      body: JSON.stringify({ question: "मैं सहायक की आवाज़ कैसे रोकूँ?", language: "hi" })
    });
    assert.equal(hindiHelp.status, 200);
    assert.match((await hindiHelp.json()).answer, /जवाब के नीचे/);
  } finally {
    global.fetch = originalFetch;
    console.warn = originalWarn;
    if (originalApiKey === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = originalApiKey;
  }
});

test("uses the requested language and supplies app controls to the assistant", async () => {
  const originalFetch = global.fetch;
  const originalApiKey = process.env.OPENAI_API_KEY;
  let prompt = "";
  let appGuide = "";
  let recentFarmTasks = null;
  process.env.OPENAI_API_KEY = "test-openai-key";
  global.fetch = async (url, options) => {
    if (!String(url).startsWith("https://api.openai.com/")) return originalFetch(url, options);
    const requestBody = JSON.parse(options.body);
    prompt = requestBody.messages[0].content;
    const userContext = JSON.parse(requestBody.messages[1].content);
    appGuide = userContext.appGuide;
    recentFarmTasks = userContext.recentFarmTasks;
    return new Response(JSON.stringify({ choices: [{ message: { content: "માઇક દબાવો અને તમારો પ્રશ્ન બોલો." } }] }), {
      status: 200,
      headers: { "content-type": "application/json" }
    });
  };
  try {
    const response = await request("/api/assistant/ask", {
      method: "POST",
      body: JSON.stringify({ question: "મારો અવાજ કેવી રીતે બંધ કરું?", language: "gu" })
    });
    assert.equal(response.status, 200);
    assert.equal((await response.json()).liveAi, true);
    assert.match(prompt, /Gujarati/);
    assert.match(appGuide, /Stop speaking button/);
    assert.ok(Array.isArray(recentFarmTasks));
    assert.ok(recentFarmTasks.some(task => task.completed === 1));
  } finally {
    global.fetch = originalFetch;
    if (originalApiKey === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = originalApiKey;
  }
});

test("returns an explicit device-voice fallback when hosted speech is unavailable", async () => {
  const originalFetch = global.fetch;
  const originalApiKey = process.env.OPENAI_API_KEY;
  const originalWarn = console.warn;
  const warnings = [];
  process.env.OPENAI_API_KEY = "test-openai-key";
  console.warn = (...args) => warnings.push(args);
  global.fetch = async (url, options) => {
    if (String(url).startsWith("https://api.openai.com/")) {
      return new Response(JSON.stringify({ error: { code: "insufficient_quota" } }), {
        status: 429,
        headers: { "content-type": "application/json" }
      });
    }
    return originalFetch(url, options);
  };
  try {
    const speechResponse = await request("/api/assistant/speech", {
      method: "POST",
      body: JSON.stringify({ text: "Welcome to Kisaan Vaani." })
    });
    assert.equal(speechResponse.status, 200);
    assert.equal(speechResponse.headers.get("cache-control"), "no-store");
    assert.deepEqual(await speechResponse.json(), { fallback: "device-voice" });
    assert.equal(warnings.length, 1);

    delete process.env.OPENAI_API_KEY;
    const unconfiguredResponse = await request("/api/assistant/speech", {
      method: "POST",
      body: JSON.stringify({ text: "Welcome to Kisaan Vaani." })
    });
    assert.equal(unconfiguredResponse.status, 200);
    assert.deepEqual(await unconfiguredResponse.json(), { fallback: "device-voice" });
  } finally {
    global.fetch = originalFetch;
    console.warn = originalWarn;
    if (originalApiKey === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = originalApiKey;
  }
});

test("reports push setup without exposing VAPID keys", async () => {
  const originalPublicKey = process.env.VAPID_PUBLIC_KEY;
  const originalPrivateKey = process.env.VAPID_PRIVATE_KEY;
  delete process.env.VAPID_PUBLIC_KEY;
  delete process.env.VAPID_PRIVATE_KEY;
  try {
    const response = await request("/api/push/status");
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { configured: false });
  } finally {
    if (originalPublicKey === undefined) delete process.env.VAPID_PUBLIC_KEY;
    else process.env.VAPID_PUBLIC_KEY = originalPublicKey;
    if (originalPrivateKey === undefined) delete process.env.VAPID_PRIVATE_KEY;
    else process.env.VAPID_PRIVATE_KEY = originalPrivateKey;
  }
});

test("keeps Google sign-in disabled until its client is configured", async () => {
  const originalClientId = process.env.GOOGLE_CLIENT_ID;
  const originalClientSecret = process.env.GOOGLE_CLIENT_SECRET;
  const originalRedirectUri = process.env.GOOGLE_REDIRECT_URI;
  delete process.env.GOOGLE_CLIENT_ID;
  delete process.env.GOOGLE_CLIENT_SECRET;
  delete process.env.GOOGLE_REDIRECT_URI;
  try {
    const configResponse = await request("/api/auth/google/config");
    assert.deepEqual(await configResponse.json(), { configured: false });
    const startResponse = await request("/api/auth/google/start", { redirect: "manual" });
    assert.equal(startResponse.status, 302);
    assert.equal(startResponse.headers.get("location"), "/?google=unavailable");
  } finally {
    if (originalClientId === undefined) delete process.env.GOOGLE_CLIENT_ID;
    else process.env.GOOGLE_CLIENT_ID = originalClientId;
    if (originalClientSecret === undefined) delete process.env.GOOGLE_CLIENT_SECRET;
    else process.env.GOOGLE_CLIENT_SECRET = originalClientSecret;
    if (originalRedirectUri === undefined) delete process.env.GOOGLE_REDIRECT_URI;
    else process.env.GOOGLE_REDIRECT_URI = originalRedirectUri;
  }
});

test("completes Google OAuth with state validation and required farmer details", async () => {
  const originalFetch = global.fetch;
  const originalClientId = process.env.GOOGLE_CLIENT_ID;
  const originalClientSecret = process.env.GOOGLE_CLIENT_SECRET;
  const originalRedirectUri = process.env.GOOGLE_REDIRECT_URI;
  const upstreamCalls = [];
  process.env.GOOGLE_CLIENT_ID = "test-google-client-id";
  process.env.GOOGLE_CLIENT_SECRET = "test-google-client-secret";
  process.env.GOOGLE_REDIRECT_URI = "http://localhost:3000/api/auth/google/callback";
  global.fetch = async (url, options) => {
    if (String(url).startsWith("https://oauth2.googleapis.com/")) {
      upstreamCalls.push("token");
      const body = new URLSearchParams(options.body);
      assert.equal(body.get("client_id"), "test-google-client-id");
      assert.equal(body.get("client_secret"), "test-google-client-secret");
      assert.equal(body.get("code"), "mock-google-code");
      return new Response(JSON.stringify({ access_token: "mock-google-access-token" }), {
        status: 200,
        headers: { "content-type": "application/json" }
      });
    }
    if (String(url).startsWith("https://openidconnect.googleapis.com/")) {
      upstreamCalls.push("profile");
      assert.equal(options.headers.authorization, "Bearer mock-google-access-token");
      return new Response(JSON.stringify({
        sub: "mock-google-subject",
        email: "new-google-farmer@example.test",
        email_verified: true,
        name: "Google Farmer"
      }), { status: 200, headers: { "content-type": "application/json" } });
    }
    return originalFetch(url, options);
  };
  try {
    const rejectedStart = await request("/api/auth/google/start", { redirect: "manual" });
    const rejectedCookie = rejectedStart.headers.get("set-cookie").match(/kv_google_state=([^;]+)/)[1];
    const rejectedState = new URL(rejectedStart.headers.get("location")).searchParams.get("state");
    const rejectedCallback = await request(`/api/auth/google/callback?code=mock-google-code&state=${rejectedState}mismatch`, {
      redirect: "manual",
      headers: { cookie: `kv_google_state=${rejectedCookie}` }
    });
    assert.equal(rejectedCallback.headers.get("location"), "/?google=failed");
    assert.deepEqual(upstreamCalls, []);

    const startResponse = await request("/api/auth/google/start", { redirect: "manual" });
    const stateCookie = startResponse.headers.get("set-cookie").match(/kv_google_state=([^;]+)/)[1];
    const state = new URL(startResponse.headers.get("location")).searchParams.get("state");
    const callbackResponse = await request(`/api/auth/google/callback?code=mock-google-code&state=${state}`, {
      redirect: "manual",
      headers: { cookie: `kv_google_state=${stateCookie}` }
    });
    assert.equal(callbackResponse.status, 302);
    assert.equal(callbackResponse.headers.get("location"), "/?google=complete-profile");
    const pendingCookie = callbackResponse.headers.get("set-cookie").match(/kv_google_pending=([^;]+)/)[1];
    const pendingHeader = `kv_google_pending=${pendingCookie}`;

    const pendingResponse = await request("/api/auth/google/pending", { headers: { cookie: pendingHeader } });
    assert.deepEqual(await pendingResponse.json(), {
      profile: { email: "new-google-farmer@example.test", name: "Google Farmer" }
    });
    const invalidDetails = await request("/api/auth/google/complete", {
      method: "POST",
      headers: { cookie: pendingHeader },
      body: JSON.stringify({ phone: "12", location: "Anand", language: "en" })
    });
    assert.equal(invalidDetails.status, 400);

    const completeResponse = await request("/api/auth/google/complete", {
      method: "POST",
      headers: { cookie: pendingHeader },
      body: JSON.stringify({ name: "Google Farmer", farmName: "Google Farm", phone: "+919876543211", location: "Anand", language: "en" })
    });
    assert.equal(completeResponse.status, 201);
    const account = (await completeResponse.json()).user;
    assert.equal(account.email, "new-google-farmer@example.test");
    assert.equal(account.farmName, "Google Farm");
    assert.equal(account.phone, "+919876543211");
    assert.equal(account.location, "Anand");
    assert.match(completeResponse.headers.get("set-cookie"), /kv_session=[^;]+/);
    assert.deepEqual(upstreamCalls, ["token", "profile"]);
  } finally {
    global.fetch = originalFetch;
    if (originalClientId === undefined) delete process.env.GOOGLE_CLIENT_ID;
    else process.env.GOOGLE_CLIENT_ID = originalClientId;
    if (originalClientSecret === undefined) delete process.env.GOOGLE_CLIENT_SECRET;
    else process.env.GOOGLE_CLIENT_SECRET = originalClientSecret;
    if (originalRedirectUri === undefined) delete process.env.GOOGLE_REDIRECT_URI;
    else process.env.GOOGLE_REDIRECT_URI = originalRedirectUri;
  }
});
