import { applyMutation } from "../../../lib/planner.js";
import { authorized, bucket, change, connections, HttpError, jsonBody, load, ownsMedia, responds } from "../../../lib/server.js";

export const GET = responds(async (request) => {
  const { posts } = await load(await authorized(request));
  return { posts, connections: connections() };
});

export const POST = responds(async (request) => {
  const context = await authorized(request);
  const action = await jsonBody(request);
  const media = action.type === "save" ? action.post?.media : null;
  if (media && !ownsMedia(context.owner, media.key)) throw new HttpError("Invalid workspace attachment.", 400);
  const settings = { connections: connections(), cloud: true };
  const result = await change(context, (previous) => {
    try {
      const posts = applyMutation(previous, action, settings);
      const retained = new Set(posts.map((post) => post.media?.key));
      const removed = previous.map((post) => post.media?.key).filter((key) => key && !retained.has(key));
      return { posts, removed };
    } catch (error) {
      throw new HttpError(error.message, 400);
    }
  });
  if (result.removed.length) await context.db.storage.from(bucket).remove(result.removed);
  return { posts: result.posts, connections: settings.connections };
});
