import { createClient } from "@supabase/supabase-js";
import { applyMutation, maxMediaSize, validateMedia } from "./planner.js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
export const cloudAuth = url && key ? createClient(url, key) : null;
let opening;

function database() {
  opening ??= new Promise((resolve, reject) => {
    const request = indexedDB.open("dab-rain", 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore("workspace");
      request.result.createObjectStore("files");
    };
    request.onerror = () => { opening = null; reject(request.error); };
    request.onsuccess = () => resolve(request.result);
  });
  return opening;
}

const resultOf = (request) => new Promise((resolve, reject) => {
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error);
});
const finished = (transaction) => new Promise((resolve, reject) => {
  transaction.oncomplete = resolve;
  transaction.onabort = () => reject(transaction.error ?? new Error("Your changes could not be saved."));
  transaction.onerror = () => reject(transaction.error);
});

async function localChange(action) {
  const db = await database();
  const tx = db.transaction(["workspace", "files"], "readwrite");
  const store = tx.objectStore("workspace");
  let posts;
  let validationError;
  const request = store.get("posts");
  request.onsuccess = () => {
    try {
      const previous = request.result ?? [];
      posts = applyMutation(previous, action);
      const retained = new Set(posts.map(({ media }) => media?.key).filter(Boolean));
      for (const { media } of previous) {
        if (media && !retained.has(media.key)) tx.objectStore("files").delete(media.key);
      }
      store.put(posts, "posts");
    } catch (error) {
      validationError = error;
      tx.abort();
    }
  };
  try { await finished(tx); } catch (error) { throw validationError ?? error; }
  return { posts, connections: {} };
}

async function api(path, token, input) {
  const response = await fetch(path, {
    method: input ? "POST" : "GET",
    headers: { Authorization: `Bearer ${token}`, ...(input && { "Content-Type": "application/json" }) },
    ...(input && { body: JSON.stringify(input) }),
    cache: "no-store",
  });
  const body = await response.json();
  if (!response.ok) throw new Error(body.error ?? "The workspace is unavailable.");
  return body;
}

export function workspace(token) {
  return {
    async load() {
      if (token) return api("/api/workspace", token);
      const db = await database();
      const posts = await resultOf(db.transaction("workspace").objectStore("workspace").get("posts"));
      return { posts: posts ?? [], connections: {} };
    },
    change: (action) => token ? api("/api/workspace", token, action) : localChange(action),
    tiktokProfile: () => api("/api/tiktok", token),
    tiktokAction: (action) => api("/api/tiktok", token, { action }),
    async upload(file) {
      const media = validateMedia({ name: file.name, type: file.type, size: file.size }, token ? maxMediaSize : Infinity);
      if (token) {
        const { path, signature } = await api("/api/media", token, { action: "upload", media });
        const { error } = await cloudAuth.storage.from("social-butterfly-media").uploadToSignedUrl(path, signature, file, {
          contentType: media.type,
        });
        if (error) throw new Error("Upload failed. Check the file and try again.");
        return { ...media, key: path };
      }
      const db = await database();
      const tx = db.transaction("files", "readwrite");
      const fileKey = crypto.randomUUID();
      tx.objectStore("files").put(file, fileKey);
      await finished(tx);
      return { ...media, key: fileKey };
    },
    async mediaUrl(media) {
      if (token) return api("/api/media", token, { action: "download", key: media.key });
      const db = await database();
      const file = await resultOf(db.transaction("files").objectStore("files").get(media.key));
      if (!file) throw new Error("This attachment is unavailable.");
      return { url: URL.createObjectURL(file) };
    },
  };
}
