import { automationIssue } from "./planner.js";

const lease = 180_000;
const maxWait = 24 * 60 * 60 * 1000;
const iso = (date, delay = 0) => new Date(Number(date) + delay).toISOString();

export function discordWebhookUrl(value) {
  const url = value?.trim();
  return /^https:\/\/discord\.com\/api\/(?:v10\/)?webhooks\/\d+\/[\w-]+$/.test(url ?? "")
    ? new URL(url)
    : null;
}

function replaceDelivery(posts, postId, platform, update, now) {
  return posts.map((post) => post.id === postId
    ? { ...post, updatedAt: iso(now), deliveries: { ...post.deliveries, [platform]: update } }
    : post);
}

export function claimNext(posts, now = new Date()) {
  let next = posts;
  for (const post of posts) {
    for (const [platform, delivery] of Object.entries(post.deliveries)) {
      if (delivery.status === "sending" && now - new Date(delivery.claimedAt) >= lease) {
        next = replaceDelivery(next, post.id, platform, {
          status: "review", attempts: delivery.attempts,
          message: "This attempt stopped before it was confirmed. Check the platform before posting again.",
        }, now);
      }
    }
  }
  const due = next.filter((post) => post.scheduledAt && new Date(post.scheduledAt) <= now)
    .sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt));
  for (const post of due) {
    for (const [platform, delivery] of Object.entries(post.deliveries)) {
      if (!["queued", "retry", "processing"].includes(delivery.status) ||
          (delivery.nextAt && new Date(delivery.nextAt) > now)) continue;
      const claim = {
        ...delivery, status: "sending", attemptId: crypto.randomUUID(),
        claimedAt: iso(now), attempts: (delivery.attempts ?? 0) + 1,
      };
      return { posts: replaceDelivery(next, post.id, platform, claim, now), job: { post, platform, claim } };
    }
  }
  return { posts: next, job: null };
}

export function finishJob(posts, job, result, now = new Date()) {
  const post = posts.find(({ id }) => id === job.post.id);
  if (post?.deliveries[job.platform]?.attemptId !== job.claim.attemptId) return { posts };
  const { attemptId, claimedAt, nextAt, message, ...prior } = job.claim;
  const delivery = { ...prior, ...result };
  return { posts: replaceDelivery(posts, post.id, job.platform, delivery, now) };
}

class ProviderError extends Error {
  constructor(status, retryAfter, uncertain) {
    super("The platform request failed.");
    this.status = status;
    this.retryAfter = retryAfter;
    this.uncertain = uncertain;
  }
}

async function providerRequest(url, options, { publishing = false, fetcher, timeout = 9_000 }) {
  let response;
  try {
    response = await fetcher(url, { ...options, signal: AbortSignal.timeout(timeout) });
  } catch {
    throw new ProviderError(0, 0, publishing);
  }
  if (!response.ok) {
    const retryAfter = response.headers.get("retry-after");
    const delay = retryAfter ? (/^\d+$/.test(retryAfter) ? Number(retryAfter) * 1000 : Date.parse(retryAfter) - Date.now()) : 0;
    const confirmedRejection = [400, 401, 402, 403, 404, 422, 429].includes(response.status);
    throw new ProviderError(response.status, delay, publishing && !confirmedRejection);
  }
  const payload = await response.json().catch(() => ({}));
  return { payload, headers: response.headers };
}

export async function publishJob(job, { env, enabled, signMedia, now = new Date(), fetcher = fetch }) {
  const { post, platform, claim } = job;
  if (post.mode === "dry-run") {
    return { status: "simulated", message: "Dry run finished. No post was sent." };
  }
  if (post.mode !== "automatic") return { status: "manual" };
  const issue = automationIssue(platform, post, enabled);
  if (issue) return { status: "manual", message: issue };
  const request = (url, options, publishing = false) => providerRequest(url, options, { fetcher, publishing });
  const sendJson = (token, body, headers = {}) => ({
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
  const accepted = (providerId) => providerId
    ? { status: "posted", postedAt: iso(now), providerId }
    : { status: "review", message: "The platform accepted the request without a post ID. Check before retrying." };
  try {
    if (platform === "x") {
      const { payload } = await request("https://api.x.com/2/tweets", sendJson(env.X_ACCESS_TOKEN, { text: post.caption }), true);
      return accepted(payload.data?.id);
    }
    if (platform === "linkedin") {
      const { headers } = await request("https://api.linkedin.com/rest/posts", sendJson(env.LINKEDIN_ACCESS_TOKEN, {
        author: env.LINKEDIN_AUTHOR_URN,
        commentary: post.caption,
        visibility: "PUBLIC",
        distribution: { feedDistribution: "MAIN_FEED", targetEntities: [], thirdPartyDistributionChannels: [] },
        lifecycleState: "PUBLISHED",
        isReshareDisabledByAuthor: false,
      }, { "Linkedin-Version": env.LINKEDIN_API_VERSION, "X-Restli-Protocol-Version": "2.0.0" }), true);
      return accepted(headers.get("x-restli-id"));
    }
    if (platform === "threads") {
      const { payload } = await request("https://graph.threads.com/v1.0/me/threads", {
        method: "POST",
        headers: { Authorization: `Bearer ${env.THREADS_ACCESS_TOKEN}` },
        body: new URLSearchParams({ media_type: "TEXT", text: post.caption, auto_publish_text: "true" }),
      }, true);
      return accepted(payload.id);
    }
    if (platform === "discord") {
      const url = discordWebhookUrl(env.DISCORD_WEBHOOK_URL);
      if (!url) return { status: "manual", message: "Connect a valid Discord channel webhook to auto-publish." };
      url.searchParams.set("wait", "true");
      const { payload } = await request(url.href, {
        method: "POST",
        redirect: "error",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ content: post.caption, allowed_mentions: { parse: [] } }),
      }, true);
      return accepted(payload.id);
    }
    if (platform === "youtube") {
      const { payload: auth } = await request("https://oauth2.googleapis.com/token", {
        method: "POST",
        body: new URLSearchParams({
          client_id: env.YOUTUBE_CLIENT_ID, client_secret: env.YOUTUBE_CLIENT_SECRET,
          refresh_token: env.YOUTUBE_REFRESH_TOKEN, grant_type: "refresh_token",
        }),
      });
      if (!auth.access_token) return { status: "failed", message: "YouTube authorization needs attention." };
      const mediaUrl = await signMedia(post.media);
      let response;
      try { response = await fetcher(mediaUrl, { signal: AbortSignal.timeout(10_000) }); }
      catch { throw new ProviderError(0, 0, false); }
      if (!response.ok) throw new ProviderError(response.status, 0, false);
      const media = await response.blob();
      if (media.size !== post.media.size) return { status: "failed", message: "The stored video does not match the original file." };
      const boundary = "social-butterfly-" + crypto.randomUUID();
      const metadata = JSON.stringify({
        snippet: { title: post.title, description: post.caption, categoryId: "22" },
        status: { privacyStatus: post.youtubeVisibility ?? "private" },
      });
      const body = new Blob([
        `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadata}\r\n`,
        `--${boundary}\r\nContent-Type: ${post.media.type}\r\n\r\n`,
        media, `\r\n--${boundary}--\r\n`,
      ]);
      const { payload } = await providerRequest(
        "https://www.googleapis.com/upload/youtube/v3/videos?uploadType=multipart&part=snippet,status",
        { method: "POST", headers: {
          Authorization: `Bearer ${auth.access_token}`, "Content-Type": `multipart/related; boundary=${boundary}`,
        }, body },
        { publishing: true, fetcher, timeout: 25_000 },
      );
      return accepted(payload.id);
    }
    if (platform === "instagram") {
      const graph = `https://graph.instagram.com/${env.INSTAGRAM_API_VERSION}`;
      const base = `${graph}/${env.INSTAGRAM_ACCOUNT_ID}`;
      const headers = { Authorization: `Bearer ${env.INSTAGRAM_ACCESS_TOKEN}` };
      const postForm = (data) => ({ method: "POST", headers, body: new URLSearchParams(data) });
      if (!claim.containerId) {
        const mediaUrl = await signMedia(post.media);
        const media = post.media.type === "video/mp4" ? { media_type: "REELS", video_url: mediaUrl } : { image_url: mediaUrl };
        const { payload } = await request(base + "/media", postForm({ caption: post.caption, ...media }));
        if (!/^\d+$/.test(payload.id ?? "")) return { status: "failed", message: "Instagram did not return a media container." };
        return { status: "processing", errors: 0, containerId: payload.id, checks: 0, nextAt: iso(now, 60_000) };
      }
      const { payload } = await request(`${graph}/${claim.containerId}?fields=status_code`, { headers });
      if (payload.status_code === "FINISHED") {
        const { payload: published } = await request(base + "/media_publish", postForm({ creation_id: claim.containerId }), true);
        return accepted(published.id);
      }
      if (payload.status_code === "IN_PROGRESS" && (claim.checks ?? 0) < 30) {
        return { status: "processing", errors: 0, checks: (claim.checks ?? 0) + 1, nextAt: iso(now, 60_000) };
      }
      if (payload.status_code === "PUBLISHED") return { status: "review", message: "Instagram reports this container is published. Check your profile." };
      return { status: "failed", message: "Instagram could not process the media. Check the file or publish manually." };
    }
    return { status: "manual" };
  } catch (error) {
    if (error.uncertain) {
      return { status: "review", message: "The platform did not confirm the result. Check your profile before posting again." };
    }
    const errors = (claim.errors ?? 0) + 1;
    if ((error.status === 429 || error.status >= 500 || error.status === 0) && errors <= 4) {
      const delay = Number.isFinite(error.retryAfter) ? Math.max(0, error.retryAfter) : 0;
      return { status: "retry", errors, nextAt: iso(now, Math.min(maxWait, Math.max(delay, 60_000 * 2 ** errors))), message: "The platform is temporarily unavailable." };
    }
    const message = [401, 403].includes(error.status)
      ? "The platform denied access. Check your app permission and access token."
      : "The delivery could not complete. Check the account and content or publish manually.";
    return { status: "failed", errors, message };
  }
}
