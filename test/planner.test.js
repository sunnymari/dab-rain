import assert from "node:assert/strict";
import { test } from "node:test";
import { exportPosts, importPosts } from "../lib/csv.js";
import { applyMutation } from "../lib/planner.js";
import { claimNext, finishJob, publishJob } from "../lib/publishing.js";
import { cronAuthorized } from "../lib/server.js";

const now = new Date("2026-11-28T00:00:00Z");
const due = "2026-11-27T23:00:00.000Z";
const connections = {
  linkedin: { enabled: true }, youtube: { enabled: true }, threads: { enabled: true }, discord: { enabled: true },
};
const cloud = { now, connections, cloud: true };
const schedule = (post, options = cloud) => applyMutation([], {
  type: "save", post: { title: "Build diary", caption: "My update", scheduledAt: due, ...post },
}, options);

test("imports multi-platform drafts, quotes, multiline captions, and exact dates", () => {
  const [post] = importPosts('title,caption,platforms,scheduled_at,pillar\r\n"First","Hi, ""there""\r\nAgain",substack|linkedin|youtube|Instagram|Threads,2026-12-01T09:00:00-08:00,Robotics\r\n');
  assert.equal(post.caption, 'Hi, "there"\r\nAgain');
  assert.equal(post.scheduledAt, "2026-12-01T17:00:00.000Z");
  assert.deepEqual(post.platforms, ["substack", "linkedin", "youtube", "instagram", "threads"]);
  assert.deepEqual(importPosts(exportPosts([post])), [post]);
  assert.throws(() => importPosts('caption,platforms\n"unfinished,linkedin'), /incomplete/);
  assert.throws(() => importPosts("caption,platforms\nHello,unknown"), /Row 2/);
});

test("keeps CSV imports manual and tracks native scheduling separately", () => {
  const [draft] = importPosts("caption,platforms\nNew video update,Discord|YouTube Community");
  assert.deepEqual(draft.platforms, ["discord", "youtube-community"]);
  const [post] = applyMutation([], {
    type: "import", posts: [{ ...draft, mode: "automatic" }],
  }, cloud);
  assert.equal(post.mode, "manual");
  const delivery = { id: post.id, platform: "youtube-community" };
  const updated = applyMutation([post], { ...delivery, type: "external" }, cloud);
  assert.equal(updated[0].deliveries["youtube-community"].status, "external");
  assert.equal(applyMutation(updated, { ...delivery, type: "mark" }, cloud)[0].deliveries["youtube-community"].status, "posted");
});

test("claims only eligible due targets and never claims an in-flight delivery twice", () => {
  const posts = schedule({ platforms: ["substack", "linkedin", "tiktok"], mode: "automatic" });
  assert.equal(posts[0].deliveries.substack.status, "manual");
  assert.equal(posts[0].deliveries.tiktok.status, "manual");
  const first = claimNext(posts, now);
  assert.equal(first.job.platform, "linkedin");
  assert.equal(claimNext(first.posts, now).job, null);
  const expired = claimNext(first.posts, new Date(+now + 181_000));
  assert.equal(expired.job, null);
  assert.equal(expired.posts[0].deliveries.linkedin.status, "review");
  assert.deepEqual(finishJob(expired.posts, first.job, { status: "posted" }, now).posts, expired.posts);
});

test("dry runs and future posts do not make a publishing request", async () => {
  const later = schedule({ scheduledAt: "2026-11-30T00:00:00Z", platforms: ["linkedin"], mode: "dry-run" });
  assert.equal(claimNext(later, now).job, null);
  const { job } = claimNext(schedule({ platforms: ["youtube"], mode: "dry-run" }), now);
  const result = await publishJob(job, {
    enabled: connections, env: {}, now, fetcher: () => { throw new Error("Unexpected network request"); },
  });
  assert.equal(result.status, "simulated");
});

test("retries confirmed rate limits and requires review after an ambiguous publishing timeout", async () => {
  const { job } = claimNext(schedule({ platforms: ["linkedin"], mode: "automatic" }), now);
  const config = { env: { LINKEDIN_AUTHOR_URN: "urn:li:person:test" }, enabled: connections, now };
  const limited = await publishJob(job, {
    ...config, fetcher: async () => new Response("", { status: 429, headers: { "Retry-After": "300" } }),
  });
  assert.equal(limited.status, "retry");
  assert.equal(limited.nextAt, "2026-11-28T00:05:00.000Z");
  const uncertain = await publishJob(job, { ...config, fetcher: async () => { throw new Error("Timeout"); } });
  assert.equal(uncertain.status, "review");
});

test("YouTube sends explicit visibility with validated video metadata", async () => {
  const posts = schedule({
    platforms: ["youtube"], mode: "automatic", youtubeVisibility: "unlisted",
    media: { name: "video.mp4", type: "video/mp4", size: 3, key: "asset" },
  });
  const { job } = claimNext(posts, now);
  const result = await publishJob(job, {
    enabled: connections, env: { YOUTUBE_REFRESH_TOKEN: "example" }, now, signMedia: async () => "https://example.com/file",
    fetcher: async (url, options) => {
      if (url.includes("oauth2.googleapis.com")) return Response.json({ access_token: "example" });
      if (url.includes("example.com")) return new Response("abc");
      assert.equal(new URL(url).host, "www.googleapis.com");
      assert.match(await options.body.text(), /"privacyStatus":"unlisted"/);
      return Response.json({ id: "new-video" }, { status: 200 });
    },
  });
  assert.equal(result.providerId, "new-video");
});

test("publishes eligible Threads text and sends media and long captions to manual posting", async () => {
  const destination = { platforms: ["threads"], mode: "automatic" };
  const { job } = claimNext(schedule({ ...destination, caption: "Tea & robots 🤖" }), now);
  const [withMedia] = schedule({ ...destination, media: { name: "photo.jpg", type: "image/jpeg", size: 1 } });
  const [tooLong] = schedule({ ...destination, caption: "a".repeat(497) + "🤖" });
  assert.equal(withMedia.deliveries.threads.status, "manual");
  assert.equal(tooLong.deliveries.threads.status, "manual");

  const result = await publishJob(job, {
    enabled: connections, env: { THREADS_ACCESS_TOKEN: "example" }, now,
    fetcher: async (url, options) => {
      assert.equal(url, "https://graph.threads.com/v1.0/me/threads");
      assert.equal(options.body.get("text"), "Tea & robots 🤖");
      assert.equal(options.body.get("media_type"), "TEXT");
      assert.equal(options.body.get("auto_publish_text"), "true");
      assert.equal(options.method, "POST");
      assert.equal(options.headers.Authorization, "Bearer example");
      return Response.json({ id: "new-thread" });
    },
  });
  assert.equal(result.status, "posted");
  assert.equal(result.providerId, "new-thread");
});

test("sends scheduled Discord messages to the configured webhook without mention pings", async () => {
  const caption = "New video! @everyone https://example.com/video";
  const platforms = ["youtube-community", "discord"];
  const posts = schedule({ platforms, caption, mode: "automatic" });
  assert.equal(posts[0].deliveries["youtube-community"].status, "manual");
  const { job } = claimNext(posts, now);
  assert.equal(job.platform, "discord");
  const result = await publishJob(job, {
    enabled: connections, env: { DISCORD_WEBHOOK_URL: "https://discord.com/api/webhooks/123/test-token" }, now,
    fetcher: async (url, options) => {
      assert.equal(url, "https://discord.com/api/webhooks/123/test-token?wait=true");
      assert.equal(options.method, "POST");
      assert.equal(options.redirect, "error");
      assert.deepEqual(JSON.parse(options.body), { content: caption, allowed_mentions: { parse: [] } });
      return Response.json({ id: "456" });
    },
  });
  assert.equal(result.status, "posted");
  assert.equal(result.providerId, "456");

  let sent = false;
  const invalid = await publishJob(job, {
    enabled: connections, env: { DISCORD_WEBHOOK_URL: "https://discord.com.example.com/api/webhooks/123/test-token" },
    fetcher: async () => { sent = true; },
  });
  assert.equal(sent, false);
  assert.equal(invalid.status, "manual");

  const [overLimit] = schedule({ platforms, caption: "a".repeat(2001), mode: "automatic" });
  assert.equal(overLimit.deliveries.discord.status, "manual");
});

test("cron requests need a configured secret and a matching bearer token", () => {
  const old = process.env.SOCIAL_BUTTERFLY_CRON_SECRET;
  const request = (secret) => new Request("https://example.com/api/cron", {
    headers: { Authorization: "Bearer " + secret },
  });
  try {
    process.env.SOCIAL_BUTTERFLY_CRON_SECRET = "a".repeat(32);
    assert.equal(cronAuthorized(request("a".repeat(32))), true);
    assert.equal(cronAuthorized(request("b".repeat(32))), false);
    delete process.env.SOCIAL_BUTTERFLY_CRON_SECRET;
    assert.equal(cronAuthorized(request("")), false);
  } finally {
    if (old === undefined) delete process.env.SOCIAL_BUTTERFLY_CRON_SECRET;
    else process.env.SOCIAL_BUTTERFLY_CRON_SECRET = old;
  }
});
