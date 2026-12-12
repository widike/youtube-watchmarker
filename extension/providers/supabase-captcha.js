import { validateCaptchaConfiguration } from "../verification/protocol.js";

export async function loadCaptchaConfiguration(configuration) {
  const response = await fetch(
    `${configuration.supabaseUrl}/rest/v1/rpc/watchmarker_captcha_config`,
    {
      method: "POST",
      headers: {
        apikey: configuration.publishableKey,
        "Content-Type": "application/json",
      },
      body: "{}",
      signal: AbortSignal.timeout(10_000),
    },
  );
  if (!response.ok)
    throw new Error(
      "CAPTCHA setup is unavailable. Apply the current setup SQL in Supabase.",
    );
  return validateCaptchaConfiguration(await response.json());
}
