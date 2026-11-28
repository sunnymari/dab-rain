import { platforms } from "./planner.js";

export function parseCsv(source) {
  const rows = [];
  let row = [], field = "", quoted = false, closed = false;
  const addField = () => { row.push(field); field = ""; closed = false; };
  const addRow = () => {
    addField();
    if (row.some((value) => value.trim())) rows.push(row);
    row = [];
  };
  for (let i = 0; i < source.length; i++) {
    const char = source[i];
    if (quoted) {
      if (char === '"' && source[i + 1] === '"') { field += '"'; i++; }
      else if (char === '"') { quoted = false; closed = true; }
      else field += char;
    } else if (char === "," ) addField();
    else if (char === "\n" || char === "\r") {
      if (char === "\r" && source[i + 1] === "\n") i++;
      addRow();
    } else if (char === '"') {
      if (field || closed) throw new Error("A CSV quote must enclose the entire field.");
      quoted = true;
    } else {
      if (closed) throw new Error("Use a comma or newline after a quoted field.");
      field += char;
    }
  }
  if (quoted) throw new Error("A quoted CSV field is incomplete.");
  addRow();
  return rows;
}

export function importPosts(text) {
  const [header, ...rows] = parseCsv(text.replace(/^\uFEFF/, ""));
  const columns = header?.map((column) => column.trim().toLowerCase());
  if (!columns?.includes("caption") || !columns.includes("platforms")) {
    throw new Error("The CSV needs caption and platforms columns.");
  }
  if (!rows.length || rows.length > 100) throw new Error("Import between 1 and 100 rows at a time.");
  return rows.map((row, index) => {
    const field = (key) => row[columns.indexOf(key)]?.trim() ?? "";
    const title = field("title");
    const caption = field("caption");
    const destinations = field("platforms").toLowerCase().split(/[|;,]/)
      .map((name) => name.trim().replace(/\s+/g, "-")).filter(Boolean);
    const rawDate = field("scheduled_at");
    const date = rawDate ? new Date(rawDate) : null;
    if (row.length !== columns.length || (!caption && !title) || caption.length > 12000 ||
        !destinations.length || destinations.some((name) => !Object.hasOwn(platforms, name)) ||
        (date && (!/^\d{4}-\d\d-\d\dT\d\d:\d\d/.test(rawDate) || Number.isNaN(+date)))) {
      throw new Error(`Row ${index + 2} needs a title or caption, valid platforms, and an optional ISO date and time.`);
    }
    return { title, caption, platforms: destinations, scheduledAt: date?.toISOString() ?? null, pillar: field("pillar") };
  });
}

const quote = (value) => {
  const text = String(value ?? "");
  const safe = /^[\s]*[=+@-]/.test(text) ? "'" + text : text;
  return '"' + safe.replaceAll('"', '""') + '"';
};
export function exportPosts(posts) {
  return ["title,caption,platforms,scheduled_at,pillar", ...posts.map((post) =>
    [post.title, post.caption, post.platforms.join("|"), post.scheduledAt, post.pillar].map(quote).join(","),
  )].join("\r\n") + "\r\n";
}

export const exampleCsv = 'title,caption,platforms,scheduled_at,pillar\r\n"Robot build recap","Share what I learned from testing my robot.","substack|linkedin|youtube","","Robotics"\r\n"Workshop update","Here is what I made in the workshop this week.","instagram|threads","","Build in public"\r\n"Community update","What should I build next?","discord|youtube-community","","Robotics"\r\n';
