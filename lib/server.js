import { timingSafeEqual } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { uuid } from "./planner.js";
import { discordWebhookUrl } from "./publishing.js";

export const bucket = "social-butterfly-media";
const table = "social_butterfly_workspaces";
export class HttpError extends Error {
  constructor(message, status) { super(message); this.status = status; }
}

export function backend() {
  const owner = process.env.SOCIAL_BUTTERFLY_OWNER_ID;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const secret = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!uuid.test(owner ?? "") || !url || !secret) throw new HttpError("Cloud storage is not configured.", 503);
  const db = createClient(url, secret, { auth: { persistSession: false, autoRefreshToken: false } });
  return { db, owner };
}

export async function authorized(request) {
  const context = backend();
  const token = request.headers.get("authorization")?.match(/^Bearer ([^ ]+)$/)?.[1];
  if (!token) throw new HttpError("Sign in to your workspace.", 401);
  const { data, error } = await context.db.auth.getUser(token);
  if (error || data?.user?.id !== context.owner) throw new HttpError("This workspace is for its owner.", 403);
  return context;
}

export function cronAuthorized(request) {
  const secret = process.env.SOCIAL_BUTTERFLY_CRON_SECRET ?? "";
  const actual = Buffer.from(request.headers.get("authorization") ?? "");
  const expected = Buffer.from(`Bearer ${secret}`);
  return secret.length >= 32 && actual.length === expected.length && timingSafeEqual(actual, expected);
}

export function connections() {
  const enabled = process.env.SOCIAL_BUTTERFLY_ENABLE_AUTO_POST === "true";
  return {
    instagram: { enabled: Boolean(enabled && process.env.INSTAGRAM_ACCESS_TOKEN &&
      /^\d+$/.test(process.env.INSTAGRAM_ACCOUNT_ID ?? "") && /^v\d+\.0$/.test(process.env.INSTAGRAM_API_VERSION ?? "")) },
    threads: { enabled: Boolean(enabled && process.env.THREADS_ACCESS_TOKEN) },
    discord: { enabled: Boolean(enabled && discordWebhookUrl(process.env.DISCORD_WEBHOOK_URL)) },
    linkedin: { enabled: Boolean(enabled && process.env.LINKEDIN_ACCESS_TOKEN &&
      /^urn:li:person:[\w-]+$/.test(process.env.LINKEDIN_AUTHOR_URN ?? "") && /^\d{6}$/.test(process.env.LINKEDIN_API_VERSION ?? "")) },
    x: { enabled: Boolean(enabled && process.env.SOCIAL_BUTTERFLY_ALLOW_PAID_X === "true" && process.env.X_ACCESS_TOKEN) },
    tiktok: { enabled: false },
    substack: { enabled: false },
    youtube: { enabled: Boolean(enabled && process.env.YOUTUBE_CLIENT_ID &&
      process.env.YOUTUBE_CLIENT_SECRET && process.env.YOUTUBE_REFRESH_TOKEN) },
  };
}

export async function load({ db, owner }) {
  const { data, error } = await db.from(table).select("posts,revision").eq("owner", owner).maybeSingle();
  if (error) throw new HttpError("The workspace could not be loaded. Check the database setup.", 503);
  return data ?? { posts: [], revision: null };
}

export async function commit({ db, owner }, revision, posts) {
  const update = revision === null
    ? db.from(table).insert({ owner, revision: 1, posts })
    : db.from(table).update({ revision: revision + 1, posts }).eq("owner", owner).eq("revision", revision);
  const { data, error } = await update.select("revision").maybeSingle();
  if (error?.code === "23505") return false;
  if (error) throw new HttpError("The workspace could not be saved.", 503);
  return Boolean(data);
}

export async function change(context, transform) {
  for (let attempt = 0; attempt < 6; attempt++) {
    const state = await load(context);
    const result = transform(state.posts);
    if (result.posts === state.posts || await commit(context, state.revision, result.posts)) return result;
  }
  throw new HttpError("The queue changed while saving. Try again.", 409);
}

export function responds(handler) {
  return async (request) => {
    try {
      const result = await handler(request);
      return result instanceof Response ? result : Response.json(result, { headers: { "Cache-Control": "no-store" } });
    } catch (error) {
      const status = error instanceof HttpError ? error.status : 500;
      return Response.json({ error: status === 500 ? "The workspace request failed." : error.message }, { status });
    }
  };
}

export function ownsMedia(owner, key) {
  return typeof key === "string" && key.startsWith(owner + "/") && uuid.test(key.slice(owner.length + 1));
}

export async function jsonBody(request) {
  const text = await request.text();
  if (text.length > 1_250_000) throw new HttpError("This request is too large.", 413);
  try {
    const value = JSON.parse(text);
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid body");
    return value;
  } catch {
    throw new HttpError("Send a valid JSON request.", 400);
  }
}
