const assert = require("node:assert/strict");
const { test } = require("node:test");
const { sendMsg91Otp, verifyMsg91Otp } = require("../msg91");

const configNames = ["MSG91_AUTH_KEY", "MSG91_TEMPLATE_ID", "MSG91_OTP_LENGTH", "MSG91_OTP_EXPIRY_MINUTES"];

function saveConfig() {
  return Object.fromEntries(configNames.map(name => [name, process.env[name]]));
}

function restoreConfig(config) {
  configNames.forEach(name => {
    if (config[name] === undefined) delete process.env[name];
    else process.env[name] = config[name];
  });
}

test("sends OTP using the MSG91 v5 template API without exposing the auth key", async () => {
  const originalConfig = saveConfig();
  const originalFetch = global.fetch;
  const requests = [];
  process.env.MSG91_AUTH_KEY = "test-auth-key";
  process.env.MSG91_TEMPLATE_ID = "test-template";
  process.env.MSG91_OTP_LENGTH = "9";
  process.env.MSG91_OTP_EXPIRY_MINUTES = "20";
  global.fetch = async (url, options) => {
    requests.push({ url: new URL(url), options });
    return new Response(JSON.stringify({ type: "success" }), { status: 200 });
  };
  try {
    await sendMsg91Otp("+919876543210");
    assert.equal(requests.length, 1);
    assert.equal(requests[0].url.origin, "https://control.msg91.com");
    assert.equal(requests[0].url.pathname, "/api/v5/otp");
    assert.equal(requests[0].url.searchParams.get("template_id"), "test-template");
    assert.equal(requests[0].url.searchParams.get("mobile"), "919876543210");
    assert.equal(requests[0].url.searchParams.get("otp_length"), "8");
    assert.equal(requests[0].url.searchParams.get("otp_expiry"), "10");
    assert.equal(requests[0].options.method, "POST");
    assert.equal(requests[0].options.headers.authkey, "test-auth-key");
  } finally {
    global.fetch = originalFetch;
    restoreConfig(originalConfig);
  }
});

test("verifies OTP against MSG91 and reports provider rejection without its credentials", async () => {
  const originalConfig = saveConfig();
  const originalFetch = global.fetch;
  process.env.MSG91_AUTH_KEY = "test-auth-key";
  process.env.MSG91_TEMPLATE_ID = "test-template";
  global.fetch = async url => {
    const parsedUrl = new URL(url);
    assert.equal(parsedUrl.pathname, "/api/v5/otp/verify");
    assert.equal(parsedUrl.searchParams.get("mobile"), "919876543210");
    assert.equal(parsedUrl.searchParams.get("otp"), "123456");
    return new Response(JSON.stringify({ type: "error" }), { status: 200 });
  };
  try {
    await assert.rejects(verifyMsg91Otp("+919876543210", "123456"), error => {
      assert.equal(error.status, 401);
      assert.doesNotMatch(error.message, /test-auth-key/);
      return true;
    });
  } finally {
    global.fetch = originalFetch;
    restoreConfig(originalConfig);
  }
});
