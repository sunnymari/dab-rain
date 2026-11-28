import assert from "node:assert/strict";
import { test } from "node:test";
import { sealTokens, startTikTok, tiktokConfig, unsealTokens, validTikTokState } from "../lib/tiktok.js";

const env = {
  TIKTOK_REDIRECT_URI: "https://example.com/api/tiktok/callback",
  TIKTOK_CONNECTION_KEY: Buffer.alloc(32, 42).toString("base64"),
  TIKTOK_CLIENT_KEY: "client",
  TIKTOK_CLIENT_SECRET: "example-secret",
};

test("requests basic profile access and binds the callback to a signed, expiring state", () => {
  const config = tiktokConfig(env);
  assert(config);
  const now = 1_800_000_000_000;
  const request = startTikTok(config, now);
  const url = new URL(request.url);
  assert.equal(url.hostname, "www.tiktok.com");
  assert.equal(url.searchParams.get("scope"), "user.info.basic");
  assert.equal(url.searchParams.get("redirect_uri"), env.TIKTOK_REDIRECT_URI);
  assert(!request.url.includes(env.TIKTOK_CLIENT_SECRET));
  assert.equal(request.cookie.httpOnly, true);
  assert.equal(request.cookie.secure, true);
  const state = url.searchParams.get("state");
  assert(validTikTokState(config, request.cookie.value, state, now));
  assert(!validTikTokState(config, request.cookie.value, "wrong", now));
  assert(!validTikTokState(config, request.cookie.value + "modified", state, now));
  assert(!validTikTokState(config, request.cookie.value, state, now + 601_000));
  assert.equal(tiktokConfig({ ...env, TIKTOK_REDIRECT_URI: "http://example.com/api/tiktok/callback" }), null);
});

test("encrypts TikTok tokens and isolates them to the workspace owner", () => {
  const config = tiktokConfig(env);
  const tokens = { accessToken: "example-access-token", refreshToken: "example-refresh-token" };
  const sealed = sealTokens(config, "owner", tokens);
  assert(!sealed.includes(tokens.accessToken));
  assert.deepEqual(unsealTokens(config, "owner", sealed), tokens);
  assert.throws(() => unsealTokens(config, "different-owner", sealed));
});
