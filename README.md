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

OpenAI and Google OAuth credentials are optional and must be added as Render environment secrets, not committed to either repository. To enable Google sign-in, set its callback to `https://<Vaani-service>.onrender.com/api/auth/google/callback` and add that exact URL in Google Cloud Console.

When both apps are served by Vaani locally, they use the same Express API, SQLite database, and sign-in cookie. The separately hosted Bazaar site reads public listings from that API; farmers sign in to Vaani to manage their profiles and listings. Farmers can use their phone number or linked email to sign in; adding an email address is optional during account creation. Registration asks for the farmer's personal name and a farm/factory display name; personal names stay on the private account while buyers see the farm/factory name.

The language menu includes Japanese, Malayalam, Rajasthani, Bihari, Haryanvi, German, French, Spanish, Simplified Chinese, Korean, British English, Brazilian Portuguese, Nepali, Chhattisgarhi, Kannada, Malay (Malaysia), Afrikaans, Assamese, Bengali, Bodo, Dogri, Kashmiri, Konkani, Maithili, Manipuri (Meitei), Odia, Sanskrit, Santali, Sindhi, and Urdu alongside the existing languages. Assistant prompts, spoken greetings, and TTS use the selected language. Voice input uses speech auto-detection for languages without a supported transcription code. UI labels without a reviewed translation fall back to English.

## Optional services

- Weather forecasts use Open-Meteo and require an internet connection.
- Agricultural answers and personalized spoken greetings use OpenAI when `OPENAI_API_KEY` is set and the account has API quota. Automatic welcomes and spoken assistant replies use the selected language with the same OpenAI TTS Nova voice. If the provider or selected device voice is unavailable, the app tries a compatible or default device voice and warns that pronunciation may differ. Restore OpenAI API quota for the hosted Nova voice. Voice questions submit automatically; answers appear in text and speech, with a Stop speaking control.
- Crop tasks start only after a farmer registers crops. A server-side daily planner creates up to three stage-linked observation tasks, and the daily briefing can choose among those safe task types using the saved stage and recent completed-task history. Farmers can update a crop's stage from its crop card; pending crop tasks are adjusted to the confirmed stage. The model is instructed not to advance crop stages or infer harvest from planting dates; if OpenAI is unavailable, the local stage-based plan remains available. Completed work is stored; deleting a task does not recreate it that day. Daily task creation itself uses no external API, while the AI briefing/task selection uses the billed chat API when the dashboard requests it.
- Web push reminders require VAPID public and private keys in `.env`. Without them, the app does not request push permission or register a service worker; in-app reminders still work while the farmer app is open.
- Google OAuth is implemented but remains disabled until `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, and `GOOGLE_REDIRECT_URI` are configured. In Google Cloud Console, create a Web application OAuth client and add `http://localhost:3000/api/auth/google/callback` as an authorized redirect URI. New Google accounts must provide a farm/factory display name, phone number, and village before account creation.

Do not paste OAuth client secrets into chat or frontend code; configure them only in the local `.env` file.

## API costs and scaling

- OpenAI chat, text-to-speech, and transcription are usage-billed and subject to account quotas and model rate limits; none is unlimited. This app can call chat for daily briefings/task selection and spoken questions, speech for hosted audio replies, and transcription when browser recognition needs its server fallback. The scheduled checklist does not call OpenAI in the background. Check the current [OpenAI API pricing](https://developers.openai.com/api/docs/pricing) before launch. The configured `gpt-4o-mini-tts` model is scheduled for shutdown on January 6, 2027; see the [TTS migration notice](https://developers.openai.com/api/docs/guides/text-to-speech).
- Open-Meteo's free endpoint is for non-commercial use and is limited to 10,000 requests per day, with no uptime guarantee. A commercial marketplace needs an appropriate paid plan and attribution; see [Open-Meteo pricing and terms](https://open-meteo.com/en/pricing). Weather responses are not currently cached.
- Google OAuth has no per-login API charge in this app, but Google policies, consent-screen requirements, and project quotas still apply; see [Google OAuth policies](https://developers.google.com/identity/protocols/oauth2/policies).
- Device speech synthesis has no direct API charge to this app, but depends on installed device voices and browser support. Browser speech recognition availability and limits are controlled by the browser.
- Authenticated assistant endpoints are limited to 60 combined requests per farmer per 15 minutes to protect provider quota. SQLite data, uploaded photos, and the in-memory rate limiter currently assume a single server instance; high-availability multi-instance deployment needs managed database/object storage and a shared rate-limit store.

### Google OAuth setup

1. In Google Cloud Console, create a project and configure the OAuth consent screen.
2. Create an OAuth client ID for a **Web application**.
3. Add `http://localhost:3000/api/auth/google/callback` as an authorized redirect URI. For deployment, use the app's HTTPS callback URL instead.
4. Put the client ID, client secret, and matching redirect URI in the three `GOOGLE_*` entries in `.env`.
5. Restart the server. The Google button becomes available when the server confirms the configuration.

User records, crops, tasks, produce listings, and uploaded listing photos are stored locally under `data/`.
