import { createCipheriv, createDecipheriv, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { HttpError } from "./server.js";

export const tiktokCookie = "__Host-social-butterfly-tiktok";
export const tiktokTable = "social_butterfly_tiktok";
const scope = "user.info.basic";
const oauth = "https://open.tiktokapis.com/v2/oauth/";
const duration = 600;

export function tiktokConfig(env = process.env) {
  try {
    const redirect = new URL(env.TIKTOK_REDIRECT_URI);
    const key = Buffer.from(env.TIKTOK_CONNECTION_KEY ?? "", "base64");
    if (redirect.protocol !== "https:" || redirect.pathname !== "/api/tiktok/callback" ||
        redirect.search || redirect.hash || redirect.username || redirect.password ||
        !env.TIKTOK_CLIENT_KEY || !env.TIKTOK_CLIENT_SECRET || key.length !== 32) return null;
    return { redirect, key, clientKey: env.TIKTOK_CLIENT_KEY, clientSecret: env.TIKTOK_CLIENT_SECRET };
  } catch { return null; }
}

const signature = (config, value) => createHmac("sha256", config.key).update("tiktok-oauth:" + value).digest("base64url");
const cookieOptions = { path: "/", secure: true, httpOnly: true, sameSite: "lax" };

export function startTikTok(config, now = Date.now()) {
  const nonce = randomBytes(32).toString("base64url");
  const expires = Math.floor(now / 1000) + duration;
  const payload = `${nonce}.${expires}`;
  const url = new URL("https://www.tiktok.com/v2/auth/authorize/");
  url.search = new URLSearchParams({
    client_key: config.clientKey, scope, redirect_uri: config.redirect.toString(),
    state: nonce, response_type: "code", disable_auto_auth: "1",
  });
  return {
    url: url.href,
    cookie: { name: tiktokCookie, value: `${payload}.${signature(config, payload)}`, ...cookieOptions, maxAge: duration },
  };
}

export function validTikTokState(config, cookie, state, now = Date.now()) {
  const [nonce, expires, mac, extra] = (cookie ?? "").split(".");
  if (!nonce || extra !== undefined || nonce !== state || !/^\d+$/.test(expires) || !mac) return false;
  const time = Math.floor(now / 1000);
  if (Number(expires) <= time || Number(expires) > time + duration) return false;
  const supplied = Buffer.from(mac);
  const expected = Buffer.from(signature(config, `${nonce}.${expires}`));
  return supplied.length === expected.length && timingSafeEqual(supplied, expected);
}

export const clearTikTokCookie = { name: tiktokCookie, value: "", ...cookieOptions, maxAge: 0 };

export function sealTokens(config, owner, tokens) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", config.key, iv);
  cipher.setAAD(Buffer.from(owner));
  const encrypted = Buffer.concat([cipher.update(JSON.stringify(tokens), "utf8"), cipher.final()]);
  return [iv, cipher.getAuthTag(), encrypted].map((part) => part.toString("base64url")).join(".");
}

export function unsealTokens(config, owner, sealed) {
  const [iv, tag, body] = sealed.split(".").map((part) => Buffer.from(part, "base64url"));
  const decipher = createDecipheriv("aes-256-gcm", config.key, iv);
  decipher.setAAD(Buffer.from(owner));
  decipher.setAuthTag(tag);
  return JSON.parse(Buffer.concat([decipher.update(body), decipher.final()]).toString("utf8"));
}

async function tokenRequest(config, endpoint, fields) {
  const response = await fetch(oauth + endpoint + "/", {
    method: "POST",
    body: new URLSearchParams({ client_key: config.clientKey, client_secret: config.clientSecret, ...fields }),
    signal: AbortSignal.timeout(9_000),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data.error) throw new HttpError("TikTok declined the connection request.", 502);
  return data;
}

const pack = (data) => ({
  accessToken: data.access_token, refreshToken: data.refresh_token, openId: data.open_id,
  scope: data.scope, expiresAt: Date.now() + Number(data.expires_in) * 1000,
});

export async function tiktokProfile(config, code) {
  const data = await tokenRequest(config, "token", { code, grant_type: "authorization_code", redirect_uri: config.redirect.toString() });
  if (!data.access_token || !data.refresh_token || !data.scope?.split(",").includes(scope)) {
    throw new HttpError("TikTok profile permission was not granted.", 403);
  }
  const response = await fetch("https://open.tiktokapis.com/v2/user/info/?fields=open_id,display_name", {
    headers: { Authorization: `Bearer ${data.access_token}` }, signal: AbortSignal.timeout(9_000),
  });
  const profile = (await response.json())?.data?.user;
  if (!response.ok || !profile?.open_id || profile.open_id !== data.open_id) {
    throw new HttpError("TikTok could not verify the profile.", 502);
  }
  return { name: String(profile.display_name || "TikTok account").slice(0, 200), tokens: pack(data) };
}

export async function revokeTikTok(config, tokens, onRefresh) {
  let accessToken = tokens.accessToken;
  if (!(tokens.expiresAt > Date.now())) {
    const fresh = pack(await tokenRequest(config, "token", { grant_type: "refresh_token", refresh_token: tokens.refreshToken }));
    if (!fresh.accessToken || !fresh.refreshToken || fresh.openId !== tokens.openId) {
      throw new HttpError("TikTok could not verify the connected account.", 502);
    }
    await onRefresh(fresh);
    accessToken = fresh.accessToken;
  }
  await tokenRequest(config, "revoke", { token: accessToken });
}
