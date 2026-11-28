"use client";

import { useEffect, useMemo, useState } from "react";
import {
  ArrowDownToLine, CalendarDays, ChevronLeft, ChevronRight, CircleCheck, Clock3,
  FileText, Inbox, LayoutDashboard, ListTodo, Plus, Settings, Upload, RefreshCw,
} from "lucide-react";
import { cloudAuth, workspace } from "../lib/client.js";
import { addDays, localDateKey, platforms, statusLabels, summarize, weekOf } from "../lib/planner.js";
import { exampleCsv, exportPosts } from "../lib/csv.js";
import { Composer, ImportDialog, PlatformTag, PostDialog } from "./post-dialogs.jsx";

const nav = [
  { label: "Overview", icon: LayoutDashboard },
  { label: "Calendar", icon: CalendarDays },
  { label: "Queue", icon: ListTodo },
  { label: "Accounts", icon: Settings },
];
const day = (date) => new Date(date).toLocaleDateString(undefined, { weekday: "short" });
const monthDay = (date) => new Date(date).toLocaleDateString(undefined, { month: "short", day: "numeric" });
const time = (date) => new Date(date).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
const postName = (post) => post.title || post.caption.split("\n")[0] || post.media?.name || "Post";
const bySchedule = (a, b) => (a.scheduledAt ?? "\uffff").localeCompare(b.scheduledAt ?? "\uffff") || b.createdAt.localeCompare(a.createdAt);

function downloadText(value, filename) {
  const url = URL.createObjectURL(new Blob([value], { type: "text/csv;charset=utf-8;" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function Calendar({ week, setWeek, posts, today, openPost, compose }) {
  return <section className="panel calendar-panel" aria-label="Weekly calendar">
    <div className="panel-heading">
      <div>
        <h2>Content calendar</h2>
        <p>{monthDay(week)} – {monthDay(addDays(week, 6))}, {addDays(week, 6).getFullYear()}</p>
      </div>
      <div className="calendar-controls">
        <button className="icon-button" aria-label="Previous week" onClick={() => setWeek(addDays(week, -7))}><ChevronLeft size={17} /></button>
        <button className="button small secondary" onClick={() => setWeek(weekOf(today))}>Today</button>
        <button className="icon-button" aria-label="Next week" onClick={() => setWeek(addDays(week, 7))}><ChevronRight size={17} /></button>
      </div>
    </div>
    <div className="calendar-scroll">
      <div className="calendar-grid">
        {Array.from({ length: 7 }, (_, index) => {
          const date = addDays(week, index);
          const key = localDateKey(date);
          const scheduled = posts.filter((post) => post.scheduledAt && localDateKey(new Date(post.scheduledAt)) === key);
          const current = key === localDateKey(today);
          return <div className={`calendar-day ${current ? "current-day" : ""}`} key={key}>
            <div className="day-heading"><span>{day(date)}</span><strong>{date.getDate()}</strong></div>
            <div className="day-posts">
              {scheduled.map((post) => <button key={post.id} className="calendar-post" onClick={() => openPost(post.id)}>
                <small>{time(post.scheduledAt)}</small><span>{postName(post)}</span>
              </button>)}
              <button className="day-add" aria-label={`Add post for ${monthDay(date)}`} onClick={() => compose(key)}><Plus size={16} /></button>
            </div>
          </div>;
        })}
      </div>
    </div>
  </section>;
}

function Queue({ posts, title = "Post queue", openPost, compose, listAll }) {
  return <section className="panel queue-panel">
    <div className="panel-heading"><div><h2>{title}</h2><p>{posts.length} {posts.length === 1 ? "post" : "posts"}</p></div>
      {listAll && <button className="button small secondary" onClick={listAll}>View queue</button>}
    </div>
    {posts.length ? <ul className="queue-list">{posts.map((post) => {
      const status = summarize(post);
      return <li key={post.id}>
        <button className="queue-row" onClick={() => openPost(post.id)}>
          <span className="row-icon"><FileText size={18} /></span>
          <span className="row-detail"><strong>{postName(post)}</strong><span className="row-platforms">
            {post.platforms.map((name) => <PlatformTag key={name} name={name} />)}
          </span></span>
          <span className="row-date">{post.scheduledAt ? `${monthDay(post.scheduledAt)} · ${time(post.scheduledAt)}` : "Unscheduled"}</span>
          <span className={`status ${status}`}>{statusLabels[status]}</span>
        </button>
      </li>;
    })}</ul> : <div className="empty">
      <span className="empty-icon"><Inbox size={22} /></span>
      <strong>No posts in this view</strong>
      <button className="button small secondary" onClick={() => compose()}>Create a post</button>
    </div>}
  </section>;
}

function Accounts({ connections, token, announce, store }) {
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [tiktok, setTikTok] = useState(null);
  const [tiktokBusy, setTikTokBusy] = useState(false);
  const [tiktokError, setTikTokError] = useState("");
  useEffect(() => {
    setTikTok(null);
    setTikTokError("");
    if (!token) return;
    let active = true;
    store.tiktokProfile().then((profile) => { if (active) setTikTok(profile); })
      .catch((error) => { if (active) setTikTokError(error.message); });
    return () => { active = false; };
  }, [token, store]);

  async function tiktokAction(action) {
    setTikTokBusy(true);
    setTikTokError("");
    try {
      const result = await store.tiktokAction(action);
      if (action === "connect") window.location.assign(result.url);
      else { setTikTok(result); announce("TikTok profile disconnected."); }
    } catch (error) { setTikTokError(error.message); }
    finally { setTikTokBusy(false); }
  }
  async function login(event) {
    event.preventDefault();
    setBusy(true);
    try {
      const { error } = sent
        ? await cloudAuth.auth.verifyOtp({ email, token: code.trim(), type: "email" })
        : await cloudAuth.auth.signInWithOtp({
          email, options: { shouldCreateUser: false, emailRedirectTo: window.location.origin },
        });
      if (error) throw error;
      if (!sent) {
        setSent(true);
        announce("Check your email for the sign-in link or code.");
      }
    } catch (error) { announce(error.message, "error"); }
    finally { setBusy(false); }
  }
  return <div className="account-layout">
    <section className="panel account-panel">
      <h2>Workspace storage</h2>
      <p>{token ? "Your posts and attachments sync to your private Supabase workspace." : "Your posts and attachments are saved in this browser."}</p>
      {cloudAuth ? (token
        ? <button className="button secondary" onClick={async () => {
          const { error } = await cloudAuth.auth.signOut();
          if (error) announce(error.message, "error");
        }}>Sign out</button>
        : <form className="login-form" onSubmit={login}>
          <label>Workspace email<input required type="email" value={email} readOnly={sent} onChange={(event) => setEmail(event.target.value)} /></label>
          {sent && <label>Email code<input inputMode="numeric" autoComplete="one-time-code" value={code} required onChange={(event) => setCode(event.target.value)} /></label>}
          <button className="button primary" disabled={busy}>{sent ? "Verify code" : "Send sign-in email"}</button>
        </form>)
        : <p className="note">Cloud sync can be enabled with your own Supabase project.</p>}
    </section>
    <section className="panel account-panel">
      <h2>Posting destinations</h2>
      <ul className="account-list">{Object.entries(platforms).map(([name, platform]) => <li key={name}>
        <PlatformTag name={name} />
        <span className={`status ${connections[name]?.enabled ? "posted" : "manual"}`}>{connections[name]?.enabled ? "Auto-publish enabled" : "Manual"}</span>
        <a href={platform.url} target="_blank" rel="noopener noreferrer">Open {platform.label}</a>
      </li>)}</ul>
    </section>
    <section className="panel account-panel">
      <h2>TikTok connection</h2>
      <p>Link your profile with TikTok Login Kit. Post or schedule videos in TikTok Studio.</p>
      {tiktok?.enabled ? (
        tiktok.name
          ? <><p><strong>{tiktok.name}</strong> · Profile connected</p><button className="button secondary" disabled={tiktokBusy} onClick={() => tiktokAction("disconnect")}>Disconnect TikTok</button></>
          : <button className="button primary" disabled={tiktokBusy} onClick={() => tiktokAction("connect")}>Connect TikTok</button>
      ) : <p className="note">{!token
        ? "Sign in to a configured cloud workspace to connect TikTok."
        : tiktok ? "Add your TikTok developer app credentials to enable sign-in." : "Checking TikTok setup…"}</p>}
      {tiktokError && <p className="form-error" role="alert">{tiktokError}</p>}
    </section>
  </div>;
}

export default function Home() {
  const [view, setView] = useState("Overview");
  const [today, setToday] = useState(null);
  const [week, setWeek] = useState(null);
  const [token, setToken] = useState(null);
  const [authReady, setAuthReady] = useState(!cloudAuth);
  const [data, setData] = useState({ posts: [], connections: {} });
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState(null);
  const [filter, setFilter] = useState("all");
  const [query, setQuery] = useState("");
  const [modal, setModal] = useState(null);
  const store = useMemo(() => workspace(token), [token]);
  const announce = (message, type = "success") => setNotice({ message, type });

  useEffect(() => {
    const now = new Date();
    setToday(now);
    setWeek(weekOf(now));
    const url = new URL(window.location.href);
    const tiktok = url.searchParams.get("tiktok");
    if (tiktok === "connected" || tiktok === "failed") {
      setView("Accounts");
      announce(tiktok === "connected" ? "TikTok profile connected." : "TikTok couldn’t connect. Check the setup and try again.", tiktok === "connected" ? "success" : "error");
      url.searchParams.delete("tiktok");
      window.history.replaceState(window.history.state, "", url);
    }
    const clock = setInterval(() => setToday(new Date()), 30_000);
    if (!cloudAuth) return () => clearInterval(clock);
    const { data: { subscription } } = cloudAuth.auth.onAuthStateChange((_, session) => {
      setToken(session?.access_token ?? null);
      setAuthReady(true);
    });
    return () => { clearInterval(clock); subscription.unsubscribe(); };
  }, []);

  useEffect(() => {
    if (!authReady) return;
    let active = true;
    setLoading(true);
    setData({ posts: [], connections: {} });
    store.load().then((response) => { if (active) setData(response); })
      .catch((error) => { if (active) announce(error.message, "error"); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [authReady, store]);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), 4800);
    return () => clearTimeout(timer);
  }, [notice]);

  const posts = [...data.posts].sort(bySchedule);
  const draftCount = posts.filter((post) => !post.scheduledAt && summarize(post) === "draft").length;
  const openDeliveries = (post) => !["posted", "simulated"].includes(summarize(post));
  const scheduled = posts.filter((post) => post.scheduledAt && openDeliveries(post));
  const ready = scheduled.filter((post) => new Date(post.scheduledAt) <= today &&
    Object.values(post.deliveries).some(({ status }) => ["manual", "review", "failed"].includes(status)));
  const posted = posts.filter((post) => summarize(post) === "posted").length;
  const currentPost = modal?.id ? data.posts.find((post) => post.id === modal.id) : null;
  const compose = (date) => setModal({ kind: "compose", date });
  const openPost = (id) => setModal({ kind: "post", id });
  const close = () => setModal(null);
  const visiblePosts = posts.filter((post) =>
    (!query || `${post.title} ${post.caption} ${post.platforms.join(" ")} ${post.pillar}`.toLowerCase().includes(query.toLowerCase())) &&
    (filter === "all" || (filter === "scheduled" && post.scheduledAt && openDeliveries(post)) ||
      (filter === "ready" && ready.includes(post)) || summarize(post) === filter));
  const change = async (action) => {
    const response = await store.change(action);
    setData(response);
    return response;
  };
  const refresh = async () => {
    try { setData(await store.load()); announce("Queue refreshed."); }
    catch (error) { announce(error.message, "error"); }
  };
  const statCards = [
    ["Scheduled", scheduled.length, Clock3, "pink", "scheduled"],
    ["Drafts", draftCount, FileText, "violet", "draft"],
    ["Ready to post", ready.length, CalendarDays, "orange", "ready"],
    ["Posted", posted, CircleCheck, "green", "posted"],
  ];

  return <div className="app-shell">
    <aside className="sidebar">
      <button className="brand" onClick={() => setView("Overview")}><span className="brand-icon" aria-hidden="true">🦋</span><span>Social Butterfly<small>Social planner</small></span></button>
      <nav aria-label="Workspace">{nav.map(({ label, icon: Icon }) => <button
        key={label} onClick={() => { setView(label); if (label === "Queue") setFilter("all"); }}
        aria-current={view === label ? "page" : undefined}
      ><Icon size={18} />{label}</button>)}</nav>
      <div className="sidebar-bottom"><span className="storage-dot" />{token ? "Cloud workspace" : "Local workspace"}</div>
    </aside>
    <main className="app-main">
      <header className="topbar">
        <span>{view}</span>
        <div className="top-actions">
          <button className="button secondary" disabled={loading} onClick={() => setModal({ kind: "import" })}><Upload size={16} /> Import CSV</button>
          <button className="button primary" disabled={loading} onClick={() => compose()}><Plus size={18} /> New post</button>
        </div>
      </header>
      <div className="workspace">
        <header className="page-heading">
          <div>
            <h1>{view === "Overview" ? "Content planner" : view === "Queue" ? "Post queue" : view}</h1>
            <p>{view === "Overview" ? "Draft, schedule, and batch your posts." :
              view === "Calendar" ? "Plan your week across platforms." :
              view === "Queue" ? "Manage drafts and check delivery status." : "Manage storage and publishing destinations."}</p>
          </div>
          {today && <span className="today-label"><CalendarDays size={15} />{day(today)}, {monthDay(today)}</span>}
        </header>

        {view === "Overview" && <>
          <div className="stats">{statCards.map(([label, count, Icon, color, status]) =>
            <button className="stat" key={label} onClick={() => { setFilter(status); setView("Queue"); }}>
              <span className={`stat-icon ${color}`}><Icon size={20} /></span>
              <span><small>{label}</small><strong>{count}</strong></span>
            </button>)}</div>
          <div className="overview-grid">
            {week && <Calendar {...{ week, setWeek, posts, today, openPost, compose }} />}
            <section className="panel next-panel"><div className="panel-heading"><div><h2>Next up</h2><p>Upcoming scheduled posts</p></div></div>
              {scheduled.length ? <ul className="next-list">{scheduled.slice(0, 4).map((post) => <li key={post.id}>
                <button onClick={() => openPost(post.id)}><small>{monthDay(post.scheduledAt)} · {time(post.scheduledAt)}</small><strong>{postName(post)}</strong><span>{post.platforms.map((name) => <PlatformTag key={name} name={name} />)}</span></button>
              </li>)}</ul> : <div className="empty next-empty"><span className="empty-icon"><CalendarDays size={21} /></span>
                <strong>Nothing scheduled yet</strong><button className="button small secondary" onClick={() => compose()}>Schedule a post</button>
              </div>}
            </section>
          </div>
          <Queue posts={posts.slice(0, 4)} title="Recent posts" openPost={openPost} compose={compose} listAll={() => { setFilter("all"); setView("Queue"); }} />
        </>}
        {view === "Calendar" && week && <Calendar {...{ week, setWeek, posts, today, openPost, compose }} />}
        {view === "Queue" && <>
          <div className="queue-tools">
            <input aria-label="Search posts" placeholder="Search posts" value={query} onChange={(event) => setQuery(event.target.value)} />
            <select aria-label="Filter by status" value={filter} onChange={(event) => setFilter(event.target.value)}>
              <option value="all">All statuses</option><option value="draft">Drafts</option><option value="scheduled">Scheduled</option>
              <option value="ready">Ready to post</option><option value="manual">Manual</option>
              <option value="external">Scheduled on platform</option><option value="posted">Posted</option><option value="failed">Failed</option>
              <option value="review">Needs review</option><option value="simulated">Dry run complete</option>
            </select>
            <button className="button secondary" onClick={refresh}><RefreshCw size={15} /> Refresh</button>
            <button className="button secondary" onClick={() => downloadText(exportPosts(visiblePosts), "social-butterfly-posts.csv")}><ArrowDownToLine size={16} /> Export CSV</button>
          </div>
          <Queue posts={visiblePosts} {...{ openPost, compose }} />
        </>}
        {view === "Accounts" && <Accounts {...{ connections: data.connections, token, announce, store }} />}
      </div>
    </main>
    {notice && <div className={`toast ${notice.type}`} role="status">{notice.message}</div>}
    {modal?.kind === "compose" && <Composer key={modal.id || "new"} {...{ close, store, change, announce }}
      post={currentPost} date={modal.date} connections={data.connections} cloud={Boolean(token)} />}
    {modal?.kind === "import" && <ImportDialog {...{ close, change, announce }} template={() => downloadText(exampleCsv, "social-butterfly-template.csv")} />}
    {modal?.kind === "post" && currentPost && <PostDialog post={currentPost} {...{ close, change, announce, store }}
      cloud={Boolean(token)} edit={() => setModal({ kind: "compose", id: currentPost.id })} />}
  </div>;
}
