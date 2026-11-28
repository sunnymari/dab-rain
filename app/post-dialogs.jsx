"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowDownToLine, CalendarCheck, Check, Copy, FileUp, ImagePlus, Trash2, X } from "lucide-react";
import { importPosts } from "../lib/csv.js";
import { automationIssue, localDateKey, maxMediaSize, mediaTypes, modes, pillars, platforms, statusLabels, validateMedia } from "../lib/planner.js";

export function PlatformTag({ name }) {
  const platform = platforms[name];
  return <span className={`platform-tag ${platform.color}`}><span aria-hidden="true" />{platform.label}</span>;
}

function Modal({ title, close, children }) {
  const dialog = useRef(null);
  useEffect(() => {
    const element = dialog.current;
    element.showModal();
    return () => element.close();
  }, []);
  return <dialog ref={dialog} className="dialog" aria-label={title} onCancel={(event) => { event.preventDefault(); close(); }}>
    <div className="dialog-heading"><h2>{title}</h2><button className="icon-button" onClick={close} aria-label="Close dialog"><X size={18} /></button></div>
    {children}
  </dialog>;
}

const initialTime = (date) => date ? new Date(date).toTimeString().slice(0, 5) : "09:00";

export function Composer({ post, date, close, store, change, announce, cloud, connections }) {
  const [title, setTitle] = useState(post?.title ?? "");
  const [caption, setCaption] = useState(post?.caption ?? "");
  const [selected, setSelected] = useState(post?.platforms ?? ["linkedin"]);
  const [scheduledDay, setScheduledDay] = useState(post?.scheduledAt ? localDateKey(new Date(post.scheduledAt)) : date ?? "");
  const [scheduledTime, setScheduledTime] = useState(initialTime(post?.scheduledAt));
  const [mode, setMode] = useState(post?.mode ?? "manual");
  const [pillar, setPillar] = useState(post?.pillar ?? "Other");
  const [youtubeVisibility, setYoutubeVisibility] = useState(post?.youtubeVisibility ?? "private");
  const [file, setFile] = useState(null);
  const [previousMedia, setPreviousMedia] = useState(post?.media ?? null);
  const [uploaded, setUploaded] = useState(null);
  const [preview, setPreview] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const media = file ?? previousMedia;

  useEffect(() => {
    if (!file) { setPreview(null); return; }
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  function attach(event) {
    const value = event.target.files[0];
    event.target.value = "";
    if (!value) return;
    try {
      validateMedia({ name: value.name, type: value.type, size: value.size }, cloud ? maxMediaSize : Infinity);
      setFile(value);
      setUploaded(null);
      setError("");
    } catch (cause) { setError(cause.message); }
  }

  async function save(event) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const draft = event.nativeEvent.submitter?.value === "draft";
      if (!selected.length) throw new Error("Choose at least one platform.");
      if (!title.trim() && !caption.trim() && !media) throw new Error("Add a title, caption, or media.");
      if (!draft && (!scheduledDay || !scheduledTime)) throw new Error("Choose a date and time to schedule.");
      const date = draft ? null : new Date(`${scheduledDay}T${scheduledTime}`);
      if (date && (Number.isNaN(+date) || localDateKey(date) !== scheduledDay || initialTime(date) !== scheduledTime)) {
        throw new Error("Choose a valid time in your local time zone.");
      }
      const storedMedia = file ? uploaded ?? await store.upload(file) : previousMedia;
      if (file) setUploaded(storedMedia);
      await change({ type: "save", id: post?.id, post: {
        title, caption, platforms: selected, scheduledAt: date?.toISOString() ?? null, media: storedMedia,
        mode, pillar, youtubeVisibility, updatedAt: post?.updatedAt,
      } });
      close();
      announce(draft ? "Draft saved." : "Post added to your calendar.");
    } catch (cause) { setError(cause.message); }
    finally { setBusy(false); }
  }
  const canAuto = cloud && Object.values(connections).some(({ enabled }) => enabled);
  const autoIssues = mode === "automatic" ? selected.map((name) => [name, automationIssue(name, { title, caption, media }, connections)])
    .filter(([, issue]) => issue) : [];
  return <Modal title={post ? "Edit post" : "New post"} close={busy ? () => {} : close}>
    <form onSubmit={save} className="editor">
      <fieldset disabled={busy}>
        <legend>Platforms</legend>
        <div className="platform-picker">{Object.keys(platforms).map((name) => <label key={name}>
          <input type="checkbox" checked={selected.includes(name)} onChange={() => setSelected(selected.includes(name) ? selected.filter((item) => item !== name) : [...selected, name])} />
          <PlatformTag name={name} />
        </label>)}</div>
      </fieldset>
      <label>Title <small>Optional · useful for YouTube and Substack</small>
        <input maxLength={160} value={title} onChange={(event) => setTitle(event.target.value)} placeholder="Give this post a title" disabled={busy} />
      </label>
      <label>Caption or description<textarea rows={5} maxLength={12000} value={caption} disabled={busy}
        onChange={(event) => setCaption(event.target.value)} placeholder="Write your post here…" /></label>
      <div className="attachment-line">
        <label className="button secondary file-button"><ImagePlus size={17} />{media ? "Replace media" : "Attach media"}
          <input type="file" accept={mediaTypes.join(",")} onChange={attach} disabled={busy} /></label>
        {media && <><span>{media.name}</span><button type="button" className="icon-button" aria-label="Remove attachment" disabled={busy}
          onClick={() => { setFile(null); setUploaded(null); setPreviousMedia(null); }}><X size={15} /></button></>}
      </div>
      {preview && file && (file.type.startsWith("image/")
        ? <img className="media-preview" src={preview} alt="Selected attachment" />
        : <video className="media-preview" src={preview} controls preload="metadata" />)}
      <div className="form-grid">
        <label>Date<input type="date" value={scheduledDay} disabled={busy} onChange={(event) => setScheduledDay(event.target.value)} /></label>
        <label>Time<input type="time" value={scheduledTime} disabled={busy} onChange={(event) => setScheduledTime(event.target.value)} /></label>
        <label>Content pillar<select value={pillar} disabled={busy} onChange={(event) => setPillar(event.target.value)}>{pillars.map((name) => <option key={name}>{name}</option>)}</select></label>
        <label>Posting mode<select value={mode} disabled={busy} onChange={(event) => setMode(event.target.value)}>
          {Object.entries(modes).map(([key, label]) => <option key={key} value={key} disabled={key === "automatic" && !canAuto}>{label}</option>)}
        </select></label>
      </div>
      <p className="note">{Intl.DateTimeFormat().resolvedOptions().timeZone} · {mode === "manual"
        ? "Use the queue to copy your post and open the platform."
        : mode === "dry-run" ? "Check the schedule without sending anything."
        : "Connected destinations can publish at the scheduled time. Other destinations stay manual."}</p>
      {mode === "automatic" && selected.includes("youtube") && <label>YouTube visibility
        <select value={youtubeVisibility} onChange={(event) => setYoutubeVisibility(event.target.value)} disabled={busy}>
          <option value="private">Private</option><option value="unlisted">Unlisted</option><option value="public">Public</option>
        </select></label>}
      {autoIssues.length > 0 && <ul className="note issue-list">{autoIssues.map(([name, issue]) => <li key={name}>{platforms[name].label} · {issue}</li>)}</ul>}
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="dialog-actions">
        <button className="button secondary" value="draft" disabled={busy}>Save draft</button>
        <button className="button primary" value="schedule" disabled={busy}><CalendarCheck size={17} />{busy ? "Saving…" : "Schedule post"}</button>
      </div>
    </form>
  </Modal>;
}

export function ImportDialog({ close, change, announce, template }) {
  const [posts, setPosts] = useState([]);
  const [filename, setFilename] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function select(file) {
    if (!file || busy) return;
    setError("");
    setPosts([]);
    setFilename("");
    try {
      if (file.size > 1_000_000) throw new Error("Choose a CSV smaller than 1 MB.");
      setPosts(importPosts(await file.text()));
      setFilename(file.name);
    } catch (cause) { setError(cause.message); }
  }
  async function confirm() {
    setBusy(true);
    setError("");
    try {
      await change({ type: "import", posts });
      close();
      announce(`${posts.length} ${posts.length === 1 ? "post" : "posts"} imported.`);
    } catch (cause) { setError(cause.message); }
    finally { setBusy(false); }
  }
  return <Modal title="Import CSV" close={busy ? () => {} : close}>
    <div className="editor">
      <label className="dropzone file-button" onDragOver={(event) => event.preventDefault()} onDrop={(event) => {
        event.preventDefault(); select(event.dataTransfer.files[0]);
      }}><FileUp size={26} /><strong>Drop a CSV here or choose a file</strong>
        <input type="file" accept=".csv,text/csv" onChange={(event) => { select(event.target.files[0]); event.target.value = ""; }} disabled={busy} />
      </label>
      <p className="note">Use one row per post. Separate multiple platforms with a vertical bar, such as substack|linkedin|youtube. Dates are optional.</p>
      <button type="button" className="button secondary" onClick={template}><ArrowDownToLine size={16} /> Download template</button>
      {posts.length > 0 && <div className="import-preview">
        <strong>{filename} · {posts.length} posts ready</strong>
        <ul>{posts.slice(0, 4).map((post, index) => <li key={index}>{post.title || post.caption}</li>)}</ul>
      </div>}
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="dialog-actions"><button className="button primary" disabled={!posts.length || busy} onClick={confirm}>{busy ? "Importing…" : "Import posts"}</button></div>
    </div>
  </Modal>;
}

export function PostDialog({ post, close, edit, store, change, announce, cloud }) {
  const [busy, setBusy] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [error, setError] = useState("");
  const actions = Object.values(post.deliveries).map(({ status }) => status);
  const canEdit = !actions.some((status) => ["sending", "processing", "external", "posted", "review"].includes(status));
  const canRemove = !actions.some((status) => ["sending", "processing"].includes(status));
  async function apply(type, platform) {
    setBusy(true);
    setError("");
    try {
      await change({ type, id: post.id, platform });
      if (type === "remove") close();
      announce(type === "remove" ? "Post removed from the queue." : "Delivery updated.");
    } catch (cause) { setError(cause.message); }
    finally { setBusy(false); }
  }
  async function copy(value, success) {
    try { await navigator.clipboard.writeText(value); announce(success); }
    catch { setError("Couldn’t copy automatically. Select and copy the text from the card."); }
  }
  async function download() {
    try {
      const { url } = await store.mediaUrl(post.media);
      const link = document.createElement("a");
      link.href = url;
      link.download = post.media.name;
      link.click();
      if (url.startsWith("blob:")) setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (cause) { setError(cause.message); }
  }
  return <Modal title="Post details" close={busy ? () => {} : close}>
    <div className="editor">
      <div className="post-content">
        {post.title && <h3>{post.title}</h3>}
        {post.caption && <p>{post.caption}</p>}
        <small>{post.pillar} · {post.scheduledAt ? new Date(post.scheduledAt).toLocaleString() : "Unscheduled"}</small>
      </div>
      <div className="detail-actions">
        {post.title && <button className="button secondary small" onClick={() => copy(post.title, "Title copied.")}><Copy size={15} /> Copy title</button>}
        {post.caption && <button className="button secondary small" onClick={() => copy(post.caption, "Caption copied.")}><Copy size={15} /> Copy caption</button>}
        {post.media && <button className="button secondary small" onClick={download}><ArrowDownToLine size={15} /> Download media</button>}
      </div>
      <ul className="deliveries">{post.platforms.map((name) => {
        const delivery = post.deliveries[name];
        const manual = ["manual", "draft", "external", "failed", "review"].includes(delivery.status);
        const message = delivery.message ?? (manual && platforms[name].manualHint);
        return <li key={name}>
          <div className="delivery-heading"><PlatformTag name={name} /><span className={`status ${delivery.status}`}>{statusLabels[delivery.status]}</span></div>
          {message && <p className="note">{message}</p>}
          <div className="detail-actions">
            {manual && <a className="button secondary small" href={platforms[name].url} target="_blank" rel="noopener noreferrer">Open {platforms[name].label}</a>}
            {manual && <button className="button secondary small" disabled={busy} onClick={() => apply("mark", name)}><Check size={15} /> Mark posted</button>}
            {["manual", "draft"].includes(delivery.status) && <button className="button secondary small" disabled={busy} onClick={() => apply("external", name)}>Mark scheduled on platform</button>}
            {delivery.status === "failed" && post.mode === "automatic" && <button className="button secondary small" disabled={busy} onClick={() => apply("retry", name)}>Retry</button>}
            {!cloud && delivery.status === "queued" && post.mode === "dry-run" &&
              <button className="button secondary small" disabled={busy} onClick={() => apply("simulate", name)}>Run dry run</button>}
          </div>
        </li>;
      })}</ul>
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="dialog-actions">
        {canRemove && <button className="button danger" disabled={busy} onClick={() => confirmRemove ? apply("remove") : setConfirmRemove(true)}><Trash2 size={16} />{confirmRemove ? "Confirm removal" : "Remove"}</button>}
        {canEdit && <button className="button primary" disabled={busy} onClick={edit}>Edit post</button>}
      </div>
    </div>
  </Modal>;
}
