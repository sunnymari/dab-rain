import { NextResponse } from "next/server";
import { backend } from "../../../../lib/server.js";
import { clearTikTokCookie, sealTokens, tiktokConfig, tiktokCookie, tiktokProfile, tiktokTable, validTikTokState } from "../../../../lib/tiktok.js";

export async function GET(request) {
  const config = tiktokConfig();
  if (!config) return new Response("TikTok Login Kit is not configured.", { status: 503 });
  const params = new URL(request.url).searchParams;
  const state = request.cookies.get(tiktokCookie)?.value;
  const target = new URL("/", config.redirect.origin);
  let result = "failed";
  if (validTikTokState(config, state, params.get("state")) && !params.has("error") && params.get("code")) {
    try {
      const { db, owner } = backend();
      const { name, tokens } = await tiktokProfile(config, params.get("code"));
      const { error } = await db.from(tiktokTable).insert({ owner, display_name: name, tokens: sealTokens(config, owner, tokens) });
      if (!error) result = "connected";
    } catch { /* Keep provider details and secrets off the redirect URL. */ }
  }
  target.searchParams.set("tiktok", result);
  const response = NextResponse.redirect(target, { status: 303, headers: {
    "Cache-Control": "no-store", "Referrer-Policy": "no-referrer",
  } });
  response.cookies.set(clearTikTokCookie);
  return response;
}
