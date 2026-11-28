const TWILIO_API_BASE = "https://api.twilio.com/2010-04-01";

function getTwilioConfig() {
  const accountSid = String(process.env.TWILIO_ACCOUNT_SID || "").trim();
  const authToken = String(process.env.TWILIO_AUTH_TOKEN || "").trim();
  const fromNumber = String(process.env.TWILIO_FROM_NUMBER || "").trim();
  const messagingServiceSid = String(process.env.TWILIO_MESSAGING_SERVICE_SID || "").trim();
  if (!accountSid || !authToken || (!fromNumber && !messagingServiceSid)) return null;
  return { accountSid, authToken, fromNumber, messagingServiceSid };
}

async function sendTwilioOtp(phone, otp) {
  const config = getTwilioConfig();
  if (!config) {
    const error = new Error("Phone verification is not configured on this server.");
    error.status = 503;
    throw error;
  }

  const body = new URLSearchParams({ To: phone, Body: `Your Kisaan Vaani verification code is ${otp}. It expires in ${Math.max(1, Math.min(10, Number(process.env.OTP_EXPIRY_MINUTES) || 5))} minutes. Do not share it.` });
  if (config.messagingServiceSid) body.set("MessagingServiceSid", config.messagingServiceSid);
  else body.set("From", config.fromNumber);

  const response = await fetch(`${TWILIO_API_BASE}/Accounts/${encodeURIComponent(config.accountSid)}/Messages.json`, {
    method: "POST",
    headers: {
      authorization: `Basic ${Buffer.from(`${config.accountSid}:${config.authToken}`).toString("base64")}`,
      "content-type": "application/x-www-form-urlencoded"
    },
    body,
    signal: AbortSignal.timeout(10000)
  });
  if (!response.ok) {
    const error = new Error(`Twilio SMS request failed (${response.status}).`);
    error.status = 502;
    throw error;
  }
}

module.exports = { getTwilioConfig, sendTwilioOtp };
