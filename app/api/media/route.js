import { maxMediaSize, validateMedia } from "../../../lib/planner.js";
import { authorized, bucket, HttpError, jsonBody, ownsMedia, responds } from "../../../lib/server.js";

export const POST = responds(async (request) => {
  const { db, owner } = await authorized(request);
  const input = await jsonBody(request);
  const storage = db.storage.from(bucket);
  if (input.action === "upload") {
    try {
      if (!validateMedia(input.media, maxMediaSize)) throw new Error("Attach a file first.");
    } catch (error) {
      throw new HttpError(error.message, 400);
    }
    const path = owner + "/" + crypto.randomUUID();
    const { data, error } = await storage.createSignedUploadUrl(path);
    if (error) throw new HttpError("The upload could not start. Check the storage setup.", 503);
    return { path, signature: data.token };
  }
  if (input.action === "download" && ownsMedia(owner, input.key)) {
    const { data, error } = await storage.createSignedUrl(input.key, 60, { download: true });
    if (error) throw new HttpError("The attachment is unavailable.", 404);
    return { url: data.signedUrl };
  }
  throw new HttpError("Invalid media request.", 400);
});
