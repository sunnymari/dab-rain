export const platforms = {
  substack: { label: "Substack", url: "https://substack.com/publish", color: "orange" },
  linkedin: { label: "LinkedIn", url: "https://www.linkedin.com/feed/", color: "blue" },
  youtube: { label: "YouTube", url: "https://studio.youtube.com/", color: "red" },
  "youtube-community": {
    label: "YouTube Community", url: "https://www.youtube.com/", color: "red",
    manualHint: "In YouTube, select Create, then Create post. Use the menu beside Post to schedule it.",
  },
  instagram: { label: "Instagram", url: "https://www.instagram.com/", color: "pink" },
  threads: { label: "Threads", url: "https://www.threads.com/", color: "gray" },
  discord: { label: "Discord", url: "https://discord.com/channels/@me", color: "violet" },
  tiktok: { label: "TikTok", url: "https://www.tiktok.com/tiktokstudio/upload", color: "violet" },
  x: { label: "X", url: "https://x.com/compose/post", color: "gray" },
};

export const modes = { manual: "Manual", "dry-run": "Dry run", automatic: "Auto-publish" };
export const statusLabels = {
  draft: "Draft", manual: "Manual", queued: "Scheduled", sending: "Sending",
  processing: "Processing", external: "Scheduled on platform", posted: "Posted", retry: "Retry scheduled",
  failed: "Failed", review: "Needs review", simulated: "Dry run complete",
};

export const mediaTypes = ["image/jpeg", "image/png", "image/webp", "video/mp4", "video/quicktime"];
export const maxMediaSize = 50 * 1024 * 1024;
export const pillars = ["Robotics", "Build in public", "Career", "Personal", "Other"];
export const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const immutable = new Set(["sending", "processing", "external", "posted", "review"]);
const validPlatform = (value) => typeof value === "string" && Object.hasOwn(platforms, value);
const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });
const utf8 = new TextEncoder();

function threadsCaptionLength(text) {
  let length = 0;
  for (const { segment } of graphemes.segment(text)) {
    length += /[\p{Emoji_Presentation}\uFE0F\u20E3]/u.test(segment) ? utf8.encode(segment).byteLength : 1;
  }
  return length;
}

const cleanDate = (value) => {
  if (!value) return null;
  if (typeof value !== "string" || !Number.isFinite(Date.parse(value))) {
    throw new Error("Enter a valid date and time.");
  }
  return new Date(value).toISOString();
};

export function validateMedia(media, limit = Infinity) {
  if (!media) return null;
  if (!mediaTypes.includes(media.type) || !Number.isInteger(media.size) ||
      media.size < 1 || media.size > limit) {
    throw new Error(limit === maxMediaSize
      ? "Choose a JPEG, PNG, WebP, MP4, or MOV file up to 50 MB."
      : "Choose a nonempty JPEG, PNG, WebP, MP4, or MOV file.");
  }
  if (typeof media.name !== "string" || !media.name.trim()) throw new Error("The media needs a filename.");
  return { name: media.name.trim().slice(0, 160), type: media.type, size: media.size, key: media.key };
}

export function automationIssue(platform, post, connections) {
  if (platform === "tiktok") return "Publish from TikTok Studio.";
  if (platform === "substack") return "Publish or schedule this post from your Substack dashboard.";
  if (platform === "youtube-community") return platforms[platform].manualHint;
  if (platform === "discord" && !connections.discord?.enabled) return "Connect a Discord channel webhook to auto-publish.";
  if (!connections[platform]?.enabled) return "This account is available for manual posting.";
  if (platform === "discord" && (post.media || !post.caption.trim() || post.caption.length > 2000)) {
    return "Discord auto-publishing needs a text caption up to 2,000 characters.";
  }
  if (platform === "youtube" && (!post.title || post.title.length > 100 ||
      !["video/mp4", "video/quicktime"].includes(post.media?.type) || post.media.size > 25 * 1024 * 1024 ||
      [...post.caption].length > 5000)) {
    return "YouTube auto-publishing needs a title up to 100 characters, a description up to 5,000 characters, and an MP4 or MOV up to 25 MB.";
  }
  if (platform === "instagram" && !["image/jpeg", "video/mp4"].includes(post.media?.type)) {
    return "Instagram auto-publishing needs a JPEG or MP4.";
  }
  if (platform === "threads" && (post.media || !post.caption.trim() || threadsCaptionLength(post.caption) > 500)) {
    return "Threads auto-publishing needs a text caption up to 500 characters.";
  }
  if (platform === "x" && (post.media || !post.caption.trim() || [...post.caption].length > 280)) {
    return "X auto-publishing needs a text caption up to 280 characters.";
  }
  if (platform === "linkedin" && (post.media || !post.caption.trim() || [...post.caption].length > 3000)) {
    return "LinkedIn auto-publishing needs a text caption up to 3,000 characters.";
  }
  return null;
}

export function applyMutation(posts, action, { connections = {}, cloud = false, now = new Date() } = {}) {
  const timestamp = now.toISOString();
  function save(input, existing) {
    if (!input || typeof input.caption !== "string" || input.caption.length > 12000) {
      throw new Error("Enter a caption up to 12,000 characters.");
    }
    const caption = input.caption.trim();
    const title = typeof input.title === "string" ? input.title.trim().slice(0, 160) : "";
    const destinations = Array.isArray(input.platforms) ? [...new Set(input.platforms)] : [];
    if (!destinations.length || !destinations.every(validPlatform)) throw new Error("Choose at least one platform.");
    const media = validateMedia(input.media, cloud ? maxMediaSize : Infinity);
    if (!caption && !title && !media) throw new Error("Add a title, caption, or media.");
    const scheduledAt = cleanDate(input.scheduledAt);
    const mode = (input.mode === "dry-run" || input.mode === "automatic") ? input.mode : "manual";
    if (mode === "automatic" && !cloud) throw new Error("Auto-publishing needs a connected workspace.");
    if (existing && (existing.updatedAt !== input.updatedAt ||
        Object.values(existing.deliveries).some(({ status }) => immutable.has(status)))) {
      throw new Error("This post changed or has a delivery in progress. Reload the queue before editing.");
    }
    const post = {
      id: existing?.id ?? globalThis.crypto.randomUUID(),
      title, caption, platforms: destinations, scheduledAt, mode, media,
      youtubeVisibility: ["public", "unlisted", "private"].includes(input.youtubeVisibility) ? input.youtubeVisibility : "private",
      pillar: pillars.includes(input.pillar) ? input.pillar : "Other",
      createdAt: existing?.createdAt ?? timestamp, updatedAt: timestamp,
    };
    post.deliveries = Object.fromEntries(destinations.map((platform) => {
      const issue = mode === "automatic" ? automationIssue(platform, post, connections) : null;
      const status = !scheduledAt ? "draft" : mode === "manual" || issue ? "manual" : "queued";
      return [platform, { status, attempts: 0, ...(issue && { message: issue }) }];
    }));
    return post;
  }
  if (action.type === "import") {
    if (!Array.isArray(action.posts) || action.posts.length < 1 || action.posts.length > 100) {
      throw new Error("Import between 1 and 100 rows at a time.");
    }
    return [...action.posts.map((input) => save({ ...input, id: null, media: null, mode: "manual" })), ...posts];
  }
  const existing = action.id ? posts.find(({ id }) => id === action.id) : undefined;
  if (action.id && !existing) throw new Error("This post is no longer in your queue.");
  if (action.type === "save") {
    const post = save(action.post, existing);
    return [post, ...posts.filter(({ id }) => id !== post.id)];
  }
  if (!existing) throw new Error("Choose a post first.");
  if (action.type === "remove") {
    if (Object.values(existing.deliveries).some(({ status }) => status === "sending" || status === "processing")) {
      throw new Error("Wait for this delivery to finish before removing the post.");
    }
    return posts.filter(({ id }) => id !== existing.id);
  }
  const delivery = validPlatform(action.platform) && existing.deliveries[action.platform];
  if (!delivery) throw new Error("Choose a platform used by this post.");
  let update;
  if (action.type === "mark" && ["manual", "draft", "external", "failed", "review"].includes(delivery.status)) {
    update = { status: "posted", attempts: delivery.attempts, postedAt: timestamp };
  } else if (action.type === "external" && ["manual", "draft"].includes(delivery.status)) {
    update = { status: "external", attempts: delivery.attempts };
  } else if (action.type === "simulate" && !cloud && existing.mode === "dry-run" && delivery.status === "queued") {
    update = { status: "simulated", attempts: 0, message: "Dry run finished. No post was sent." };
  } else if (action.type === "retry" && delivery.status === "failed" && existing.mode === "automatic" &&
             !automationIssue(action.platform, existing, connections)) {
    update = { status: "queued", attempts: 0 };
  } else {
    throw new Error("That action is unavailable for this delivery.");
  }
  return posts.map((post) => post.id === existing.id
    ? { ...post, updatedAt: timestamp, deliveries: { ...post.deliveries, [action.platform]: update } }
    : post);
}

export function localDateKey(date = new Date()) {
  return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, "0"), String(date.getDate()).padStart(2, "0")].join("-");
}

export function addDays(date, count) {
  const next = new Date(date);
  next.setDate(next.getDate() + count);
  return next;
}

export function weekOf(date) {
  return addDays(date, -((date.getDay() + 6) % 7));
}

export function summarize(post) {
  const statuses = Object.values(post.deliveries).map(({ status }) => status);
  if (statuses.every((status) => status === "posted")) return "posted";
  if (statuses.every((status) => status === "simulated")) return "simulated";
  return ["review", "failed", "sending", "processing", "retry", "queued", "manual", "external", "draft"].find((status) => statuses.includes(status)) ?? "draft";
}
