import { credentialStorage } from "./credential-storage.js";
import { cloudSync } from "./cloud-sync-coordinator.js";
import { supabaseAuthClient } from "./supabase-auth-client.js";
import { supabaseDatabaseProvider } from "./supabase-database-provider.js";
import {
  decodeConnection,
  encodeConnection,
  connectionConfiguration,
  registerConnection,
} from "./device-link.js";

async function deviceSession(active, current, pending, token, captchaToken) {
  let session;
  if (current) {
    await supabaseAuthClient.getAccessToken();
    session = await credentialStorage.getSession();
  } else if (pending) {
    session = pending.session;
    if (session.expiresAt <= Date.now() + 60_000) {
      try {
        session = await supabaseAuthClient.refreshDeviceSession(
          active,
          session,
        );
      } catch (error) {
        if (error.status === 400 || error.status === 401)
          await credentialStorage.clearPendingPairing();
        throw error;
      }
      await credentialStorage.storePendingPairing(token, active, session);
    }
  } else {
    session = await supabaseAuthClient.createDeviceSession(
      active,
      captchaToken,
    );
    if (token)
      await credentialStorage.storePendingPairing(token, active, session);
  }

  return session;
}

export async function connectDevice(request) {
  const token = request.connectionCode
    ? decodeConnection(request.connectionCode)
    : null;
  const saved = await credentialStorage.getConfiguration();
  const pending = await credentialStorage.getPendingPairing(token);
  const active = pending
    ? credentialStorage.projectConfiguration(pending.configuration)
    : await connectionConfiguration({
        connectionCode: token,
        configuration: request.configuration || saved,
      });
  const current = await credentialStorage.getSession();
  if (!token && current)
    throw new Error(
      "Already connected. Use Create connection code to link another device.",
    );
  // Do not replace an established device identity with a new anonymous user.
  if (!token && !(await cloudSync.canCreateHistory()))
    throw new Error(
      "Link this history using a connection code from another connected device.",
    );

  const session = await deviceSession(
    active,
    saved?.projectId === active.projectId ? current : null,
    pending,
    token,
    request.captchaToken,
  );
  const recoveredOwner =
    pending?.session.userId === session.userId &&
    (await supabaseAuthClient.deviceRpc(
      active,
      session,
      "watchmarker_history_owner",
    ));
  session.historyOwnerId =
    recoveredOwner && recoveredOwner !== session.userId
      ? recoveredOwner
      : await supabaseAuthClient.deviceRpc(
          active,
          session,
          token ? "watchmarker_claim_link" : "watchmarker_history_owner",
          token ? { p_token: token } : {},
        );
  if (typeof session.historyOwnerId !== "string" || !session.historyOwnerId)
    throw new Error(
      "Code incorrect, expired or already used, or too many attempts. Check the code or try again in 10 minutes.",
    );
  await cloudSync.assertIdentity(active, session);
  await credentialStorage.storeAuthenticatedConfiguration(active, session);
  if (token) await credentialStorage.clearPendingPairing();
  await supabaseDatabaseProvider.close();
}

export const createConnectionCode = async () => {
  const configuration = await credentialStorage.getConfiguration();
  const session = await credentialStorage.getSession();
  if (!configuration || !session) throw new Error("Connect this device first");
  session.accessToken = await supabaseAuthClient.getAccessToken();
  for (let attempt = 0; attempt < 3; attempt++) {
    const invitation = await supabaseAuthClient.deviceRpc(
      configuration,
      session,
      "watchmarker_create_short_link",
    );
    if (await registerConnection(configuration, invitation))
      return encodeConnection(invitation.code);
  }
  throw new Error("Could not reserve a connection code. Try again shortly.");
};
