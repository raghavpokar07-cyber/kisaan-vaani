const assert = require("node:assert/strict");
const { test } = require("node:test");
const { getTwilioConfig, sendTwilioOtp } = require("../twilio");

const configNames = [
  "TWILIO_ACCOUNT_SID",
  "TWILIO_AUTH_TOKEN",
  "TWILIO_FROM_NUMBER",
  "TWILIO_MESSAGING_SERVICE_SID",
  "OTP_EXPIRY_MINUTES"
];

function saveConfig() {
  return Object.fromEntries(configNames.map(name => [name, process.env[name]]));
}

function restoreConfig(config) {
  configNames.forEach(name => {
    if (config[name] === undefined) delete process.env[name];
    else process.env[name] = config[name];
  });
}

test("sends the locally generated OTP through Twilio without exposing credentials", async () => {
  const originalConfig = saveConfig();
  const originalFetch = global.fetch;
  const requests = [];
  process.env.TWILIO_ACCOUNT_SID = "ACtest";
  process.env.TWILIO_AUTH_TOKEN = "test-token";
  process.env.TWILIO_FROM_NUMBER = "+15005550006";
  process.env.TWILIO_MESSAGING_SERVICE_SID = "";
  process.env.OTP_EXPIRY_MINUTES = "5";
  global.fetch = async (url, options) => {
    requests.push({ url, options });
    return new Response(JSON.stringify({ sid: "SMtest" }), { status: 201 });
  };
  try {
    await sendTwilioOtp("+919876543210", "123456");
    assert.equal(requests.length, 1);
    assert.equal(requests[0].url, "https://api.twilio.com/2010-04-01/Accounts/ACtest/Messages.json");
    assert.equal(requests[0].options.method, "POST");
    assert.equal(requests[0].options.headers.authorization, `Basic ${Buffer.from("ACtest:test-token").toString("base64")}`);
    const body = new URLSearchParams(requests[0].options.body);
    assert.equal(body.get("To"), "+919876543210");
    assert.equal(body.get("From"), "+15005550006");
    assert.match(body.get("Body"), /123456/);
    assert.match(body.get("Body"), /5 minutes/);
    assert.equal(body.has("MessagingServiceSid"), false);
  } finally {
    global.fetch = originalFetch;
    restoreConfig(originalConfig);
  }
});

test("supports a Twilio Messaging Service and reports incomplete configuration", async () => {
  const originalConfig = saveConfig();
  const originalFetch = global.fetch;
  const requests = [];
  process.env.TWILIO_ACCOUNT_SID = "ACtest";
  process.env.TWILIO_AUTH_TOKEN = "test-token";
  process.env.TWILIO_FROM_NUMBER = "";
  process.env.TWILIO_MESSAGING_SERVICE_SID = "MGtest";
  global.fetch = async (_url, options) => {
    requests.push(options);
    return new Response("{}", { status: 201 });
  };
  try {
    assert.equal(getTwilioConfig().messagingServiceSid, "MGtest");
    await sendTwilioOtp("+919876543210", "123456");
    assert.equal(new URLSearchParams(requests[0].body).get("MessagingServiceSid"), "MGtest");

    process.env.TWILIO_AUTH_TOKEN = "";
    assert.equal(getTwilioConfig(), null);
    await assert.rejects(sendTwilioOtp("+919876543210", "123456"), error => {
      assert.equal(error.status, 503);
      assert.doesNotMatch(error.message, /test-token/);
      return true;
    });
  } finally {
    global.fetch = originalFetch;
    restoreConfig(originalConfig);
  }
});
