# Kisaan Vaani and Kisaan Bazaar

## Repository layout

- **Kisaan Vaani** contains the farmer app and shared Express API, including marketplace endpoints. It retains an integrated storefront copy served at `/bazaar` for the current combined deployment.
- **Kisaan Bazaar** ([repository](https://github.com/raghavpokar07-cyber/kisaan-bazaar)) separately tracks the buyer-facing storefront source. Its Render build points the public marketplace read requests and listing photos to the Vaani API; farmer sign-in and listing management remain in Vaani.

## Run locally

1. Install Node.js 20 or newer.
2. Install dependencies with `npm install`.
3. Copy `.env.example` to `.env` and configure the values you need. Keep `.env` private.
4. Start the server with `npm start`.
5. Open `http://localhost:3000` for Kisaan Vaani or `http://localhost:3000/bazaar` for Kisaan Bazaar.

## Render deployment

The Vaani repository's `render.yaml` provisions a Node web service and a 1 GB persistent disk for the SQLite database and uploaded listing photos. The service runs on a paid Starter plan; Render Free filesystems are ephemeral and are not safe for farmer accounts, listings, or photos.

The Bazaar repository has its own Render static-site blueprint. It reads public listings and their photos from the Vaani API, while farmers continue to sign in and manage listings in Vaani. Keep the Bazaar service name and the `BAZAAR_ORIGIN` value in the Vaani blueprint aligned if either Render URL changes.

Phone verification generates a cryptographically random OTP on the server and sends it through Twilio SMS. Set `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, and either `TWILIO_FROM_NUMBER` or `TWILIO_MESSAGING_SERVICE_SID` in the local `.env` and Render environment; never commit credentials. `OTP_LENGTH` and `OTP_EXPIRY_MINUTES` are optional and default to 6 digits and 5 minutes. SMS delivery requires a configured Twilio sender and may incur charges.

Farmers sign in and create accounts with phone OTP. New accounts select a language after phone verification, then add a name, farm name, a bundled farm photo, location, and optional crops. The farm-photo gallery and crop choices use local image assets; the selected photo path is stored on the farmer account. Location coordinates are only saved when the farmer explicitly grants browser location permission. Existing accounts keep their phone numbers, profile data, crops, tasks, and listings during the database migration; obsolete email and password-hash columns are removed. A farmer's selected language is stored on the account and restored after logout and the next OTP sign-in.

The language selector retains all currently supported languages. The interface's existing reviewed translations cover English, Gujarati, Hindi, Marathi, Punjabi, Tamil, and Telugu; remaining interface labels still fall back to English. Assistant prompts, spoken greetings, and TTS use the selected language. Voice input uses speech auto-detection for languages without a supported transcription code.

## Optional services

- Weather forecasts use Open-Meteo and require an internet connection.
- Agricultural answers and personalized spoken greetings use OpenAI when `OPENAI_API_KEY` is set and the account has API quota. Automatic welcomes and spoken assistant replies use the selected language with the same OpenAI TTS Nova voice. If the provider or selected device voice is unavailable, the app tries a compatible or default device voice and warns that pronunciation may differ. Restore OpenAI API quota for the hosted Nova voice. Voice questions submit automatically; answers appear in text and speech, with a Stop speaking control.
- Crop tasks start only after a farmer registers crops. A server-side daily planner creates up to three stage-linked observation tasks, and the daily briefing can choose among those safe task types using the saved stage and recent completed-task history. Farmers can update a crop's stage from its crop card; pending crop tasks are adjusted to the confirmed stage. The model is instructed not to advance crop stages or infer harvest from planting dates; if OpenAI is unavailable, the local stage-based plan remains available. Completed work is stored; deleting a task does not recreate it that day. Daily task creation itself uses no external API, while the AI briefing/task selection uses the billed chat API when the dashboard requests it.
- Web push reminders require VAPID public and private keys in `.env`. Without them, the app does not request push permission or register a service worker; in-app reminders still work while the farmer app is open.
- Phone OTP requests are rate limited by phone number and IP. Verification challenges store only a keyed OTP hash, expire, allow a limited number of attempts, and can be used only once. Twilio credentials and a sender must be configured before production signup is available.

## API costs and scaling

- OpenAI chat, text-to-speech, and transcription are usage-billed and subject to account quotas and model rate limits; none is unlimited. This app can call chat for daily briefings/task selection and spoken questions, speech for hosted audio replies, and transcription when browser recognition needs its server fallback. The scheduled checklist does not call OpenAI in the background. Check the current [OpenAI API pricing](https://developers.openai.com/api/docs/pricing) before launch. The configured `gpt-4o-mini-tts` model is scheduled for shutdown on January 6, 2027; see the [TTS migration notice](https://developers.openai.com/api/docs/guides/text-to-speech).
- Open-Meteo's free endpoint is for non-commercial use and is limited to 10,000 requests per day, with no uptime guarantee. A commercial marketplace needs an appropriate paid plan and attribution; see [Open-Meteo pricing and terms](https://open-meteo.com/en/pricing). Weather responses are not currently cached.
- MSG91 SMS is subject to your provider plan, template approval, and regional delivery rules; verify current charges and policy requirements in your MSG91 account.
- Device speech synthesis has no direct API charge to this app, but depends on installed device voices and browser support. Browser speech recognition availability and limits are controlled by the browser.
- Authenticated assistant endpoints are limited to 60 combined requests per farmer per 15 minutes to protect provider quota. SQLite data, uploaded photos, and the in-memory rate limiter currently assume a single server instance; high-availability multi-instance deployment needs managed database/object storage and a shared rate-limit store.

User records, crops, tasks, produce listings, and uploaded listing photos are stored locally under `data/`.

### Crop photo credits

The bundled crop-selection photos are CC0 1.0 public-domain images indexed by [Openverse](https://openverse.org/):

- `rice-field.jpg` — “Rice Fields” by [romainguy](https://www.flickr.com/photos/24046097@N00/289882539)
- `wheat-field.jpg` — “Wheat fields. New Zealand.” by [Bernard Spragg](https://www.flickr.com/photos/88123769@N02/24607172362)
- `cotton-field.jpg` — “Irrigation in Cotton Field” by [Alabama Extension](https://www.flickr.com/photos/184594136@N08/52304114461)
- `maize-field.jpg` — “Maize in soybean field, Monroe Township cropped” by [Nyttend](https://commons.wikimedia.org/w/index.php?curid=121353925)
- `vegetables.jpg` — “Mature Tomato Plants and Young Cucumber Plants in Dutch Buckets” by [Alabama Extension](https://www.flickr.com/photos/184594136@N08/51859296315)
- `groundnut-field.jpg` — “Peanut Plants” by [Alabama Extension](https://www.flickr.com/photos/184594136@N08/52303500397)

Each image is marked with the [CC0 1.0 license](https://creativecommons.org/publicdomain/zero/1.0/).
