import { NextResponse } from "next/server";
import { authorized, HttpError, jsonBody, responds } from "../../../lib/server.js";
import { revokeTikTok, sealTokens, startTikTok, tiktokConfig, tiktokTable, unsealTokens } from "../../../lib/tiktok.js";

export const GET = responds(async (request) => {
  const { db, owner } = await authorized(request);
  const enabled = Boolean(tiktokConfig());
  if (!enabled) return { enabled };
  const { data, error } = await db.from(tiktokTable).select("display_name").eq("owner", owner).maybeSingle();
  if (error) throw new HttpError("TikTok profile storage is unavailable.", 503);
  return { enabled, name: data?.display_name ?? null };
});

export const POST = responds(async (request) => {
  const context = await authorized(request);
  const config = tiktokConfig();
  if (!config) throw new HttpError("TikTok Login Kit is not configured.", 503);
  const { action } = await jsonBody(request);
  const { db, owner } = context;
  const { data, error } = await db.from(tiktokTable).select("tokens").eq("owner", owner).maybeSingle();
  if (error) throw new HttpError("TikTok profile storage is unavailable.", 503);
  if (action === "connect") {
    if (new URL(request.url).origin !== config.redirect.origin) throw new HttpError("Open your registered TikTok app URL.", 409);
    if (data) throw new HttpError("Disconnect the current TikTok profile first.", 409);
    const { url, cookie } = startTikTok(config);
    const response = NextResponse.json({ url }, { headers: { "Cache-Control": "no-store" } });
    response.cookies.set(cookie);
    return response;
  }
  if (action === "disconnect") {
    if (!data) return { enabled: true, name: null };
    try {
      await revokeTikTok(config, unsealTokens(config, owner, data.tokens), async (tokens) => {
        const { error: updateError } = await db.from(tiktokTable).update({ tokens: sealTokens(config, owner, tokens) }).eq("owner", owner);
        if (updateError) throw updateError;
      });
    } catch {
      throw new HttpError("TikTok could not revoke access. Try again or remove access in TikTok settings.", 502);
    }
    const { error: removalError } = await db.from(tiktokTable).delete().eq("owner", owner);
    if (removalError) throw new HttpError("TikTok access was revoked, but clearing the saved profile failed.", 503);
    return { enabled: true, name: null };
  }
  throw new HttpError("Choose a valid TikTok action.", 400);
});
