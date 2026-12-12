import { credentialStorage } from "../providers/credential-storage.js";
import { cloudSync } from "../providers/cloud-sync-coordinator.js";
import {
  connectDevice,
  createConnectionCode,
} from "../providers/device-connection.js";
import {
  decodeConnection,
  connectionConfiguration,
} from "../providers/device-link.js";
import { loadCaptchaConfiguration } from "../providers/supabase-captcha.js";

let connecting = false;

export const handleSupabaseCaptchaConfiguration = async (request) => {
  const code =
    request.connectionCode && decodeConnection(request.connectionCode);
  const pending = await credentialStorage.getPendingPairing(code);
  return {
    captcha: pending
      ? null
      : await loadCaptchaConfiguration(await connectionConfiguration(request)),
  };
};

export const handleProviderStatus = async () => ({
  status: await cloudSync.getProviderStatus(),
});

export const handleSupabaseConnect = async (request) => {
  if (connecting) throw new Error("A device connection is already in progress");
  connecting = true;
  try {
    if (cloudSync.running)
      throw new Error(
        "Sync is running. Wait for it to finish before changing the connection.",
      );
    await connectDevice(request);
    // Local recording stays available while the initial cloud restore runs.
    void cloudSync.performDeltaSync({ forceDownload: true }).catch(() => {});
    return { auth: { authenticated: true } };
  } finally {
    connecting = false;
  }
};

export const handleSupabaseCreateLink = async () => ({
  connectionCode: await createConnectionCode(),
});

export const handleSyncNow = ({ forceDownload }) =>
  cloudSync.performDeltaSync({ forceDownload: forceDownload !== false });
