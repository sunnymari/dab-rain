import { claimNext, finishJob, publishJob } from "../../../lib/publishing.js";
import { backend, bucket, change, connections, cronAuthorized, HttpError, ownsMedia, responds } from "../../../lib/server.js";

export const maxDuration = 60;

export const POST = responds(async (request) => {
  if (!cronAuthorized(request)) throw new HttpError("Unauthorized.", 401);
  const context = backend();
  const enabled = connections();
  const started = Date.now();
  let processed = 0;
  for (; processed < 4 && Date.now() - started < 12_000; processed++) {
    const { job } = await change(context, (posts) => claimNext(posts));
    if (!job) break;
    const signMedia = async (media) => {
      if (!ownsMedia(context.owner, media?.key)) throw new Error("Invalid media path.");
      const { data, error } = await context.db.storage.from(bucket).createSignedUrl(media.key, 3600);
      if (error) throw new Error("Media unavailable.");
      return data.signedUrl;
    };
    const result = await publishJob(job, { env: process.env, enabled, signMedia });
    await change(context, (posts) => finishJob(posts, job, result));
    if (job.platform === "youtube" && job.post.mode === "automatic") return { processed: processed + 1 };
  }
  return { processed };
});
