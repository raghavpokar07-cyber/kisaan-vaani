const MSG91_API_BASE = "https://control.msg91.com/api/v5/otp";

function getMsg91Config() {
  const authKey = String(process.env.MSG91_AUTH_KEY || "").trim();
  const templateId = String(process.env.MSG91_TEMPLATE_ID || "").trim();
  if (!authKey || !templateId) return null;
  const configuredLength = Number(process.env.MSG91_OTP_LENGTH) || 6;
  const configuredExpiry = Number(process.env.MSG91_OTP_EXPIRY_MINUTES) || 5;
  return {
    authKey,
    templateId,
    otpLength: Math.min(8, Math.max(4, configuredLength)),
    otpExpiryMinutes: Math.min(10, Math.max(1, configuredExpiry))
  };
}

async function requestMsg91(path, config, params, method = "GET", failureStatus = 502) {
  const url = new URL(`${MSG91_API_BASE}${path}`);
  Object.entries(params).forEach(([key, value]) => url.searchParams.set(key, String(value)));
  const response = await fetch(url, {
    method,
    headers: { authkey: config.authKey, "content-type": "application/json" },
    signal: AbortSignal.timeout(10000)
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok || String(result.type || "").toLowerCase() !== "success") {
    const error = new Error(response.ok ? "The OTP is invalid or expired." : `MSG91 OTP request failed (${response.status}).`);
    error.status = failureStatus;
    throw error;
  }
  return result;
}

async function sendMsg91Otp(phone) {
  const config = getMsg91Config();
  if (!config) {
    const error = new Error("Phone verification is not configured on this server.");
    error.status = 503;
    throw error;
  }
  await requestMsg91("", config, {
    template_id: config.templateId,
    mobile: phone.replace(/\D/g, ""),
    otp_length: config.otpLength,
    otp_expiry: config.otpExpiryMinutes
  }, "POST");
}

async function verifyMsg91Otp(phone, otp) {
  const config = getMsg91Config();
  if (!config) {
    const error = new Error("Phone verification is not configured on this server.");
    error.status = 503;
    throw error;
  }
  await requestMsg91("/verify", config, {
    mobile: phone.replace(/\D/g, ""),
    otp
  }, "GET", 401);
}

module.exports = { getMsg91Config, sendMsg91Otp, verifyMsg91Otp };
