const $ = (id) => document.getElementById(id);
const state = { view: "all", page: 1, search: "", author: "", current: null };

async function api(url, opts = {}) {
  const res = await fetch(url, opts);
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || "Something went wrong.");
  return data;
}

function toast(msg, error = false) {
  const t = $("toast");
  t.textContent = msg;
  t.className = "toast show" + (error ? " error" : "");
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => (t.className = "toast"), 2800);
}

const initial = (name) => (name || "?").trim().charAt(0).toUpperCase();
const fmtDate = (iso) =>
  new Date(iso).toLocaleString([], { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

/* ---------- hero quote ---------- */
function showQuote(q) {
  state.current = q;
  const el = $("quoteText");
  el.classList.remove("placeholder", "swap");
  void el.offsetWidth;
  el.classList.add("swap");
  el.textContent = q.text;
  $("quoteAuthor").textContent = q.author;
  $("quoteSource").textContent = "via " + q.source + " · saved to history";
  $("avatar").textContent = initial(q.author);
  $("copyBtn").disabled = false;
  $("favBtn").disabled = false;
  syncFavButton();
}

function syncFavButton() {
  const on = state.current && state.current.favorite;
  $("favBtn").textContent = on ? "Saved" : "Save favorite";
  $("favBtn").classList.toggle("on", !!on);
}

async function generate() {
  const btn = $("generateBtn");
  btn.disabled = true;
  btn.querySelector(".spin").hidden = false;
  btn.querySelector(".label").textContent = "Fetching quote";
  try {
    const q = await api("/api/quote", { method: "POST" });
    showQuote(q);
    state.page = 1;
    await Promise.all([loadHistory(), loadStats()]);
  } catch (e) {
    toast(e.message, true);
  } finally {
    btn.disabled = false;
    btn.querySelector(".spin").hidden = true;
    btn.querySelector(".label").textContent = "Generate new quote";
  }
}

/* ---------- stats ---------- */
async function loadStats() {
  const s = await api("/api/stats");
  $("sTotal").textContent = s.total;
  $("sAuthors").textContent = s.authors;
  $("sFavs").textContent = s.favorites;
  $("navAll").textContent = s.total;
  $("navFav").textContent = s.favorites;
  $("sTop").textContent = s.top_author ? `${s.top_author} (${s.top_author_count}x)` : "None yet";
  if (s.total) {
    $("greeting").textContent = `You have viewed ${s.total} quote${s.total === 1 ? "" : "s"} so far.`;
  }
  loadAuthors();
  const max = Math.max(...s.week.map((d) => d.count), 1);
  $("bars").innerHTML = s.week
    .map(
      (d) => `<div class="bar ${d.today ? "today" : ""}">
        <em>${d.count}</em><i style="height:${(d.count / max) * 100}px"></i><small>${d.label}</small></div>`
    )
    .join("");
}

/* ---------- authors ---------- */
async function loadAuthors() {
  const list = await api("/api/authors");
  $("authorChips").innerHTML = list.length
    ? list
        .map((a) => `<button class="chip ${state.author.toLowerCase() === a.author.toLowerCase() ? "active" : ""}" data-author="${escapeHtml(a.author)}">${escapeHtml(a.author)}<b>${a.count}</b></button>`)
        .join("")
    : `<span class="muted">Authors will show up here after your first quote.</span>`;
}

function setAuthor(name) {
  state.author = name;
  state.page = 1;
  $("authorInput").value = name;
  loadHistory();
  loadAuthors();
  if (name) $("history").scrollIntoView({ behavior: "smooth", block: "center" });
}

/* ---------- history ---------- */
async function loadHistory() {
  const params = new URLSearchParams({ page: state.page, search: state.search, author: state.author });
  if (state.view === "fav") params.set("favorites", "1");
  const h = await api("/api/history?" + params);
  state.page = h.page;

  $("historyTitle").innerHTML =
    (state.view === "fav" ? "Saved favorites" : "Recently viewed") +
    (state.author ? `<span class="filter-note">Author: ${escapeHtml(state.author)}</span>` : "");
  $("history").innerHTML = h.items.length
    ? h.items
        .map(
          (q) => `<li class="item" data-id="${q.id}">
            <span class="avatar">${initial(q.author)}</span>
            <div><p>${escapeHtml(q.text)}</p><small>${escapeHtml(q.author)} · ${fmtDate(q.created_at)} · ${q.source}</small></div>
            <div class="acts">
              <button class="icon-btn fav ${q.favorite ? "on" : ""}" title="Toggle favorite" aria-label="Toggle favorite">${q.favorite ? "★" : "☆"}</button>
              <button class="icon-btn del" title="Delete" aria-label="Delete quote">✕</button>
            </div></li>`
        )
        .join("")
    : `<li class="empty">${state.search || state.view === "fav" ? "No quotes match this view." : "No quotes yet. Generate your first one."}</li>`;

  $("pageInfo").textContent = `Page ${h.page} of ${h.pages}`;
  $("prev").disabled = h.page <= 1;
  $("next").disabled = h.page >= h.pages;
}

function escapeHtml(s) {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

/* ---------- events ---------- */
$("generateBtn").addEventListener("click", generate);

$("copyBtn").addEventListener("click", async () => {
  if (!state.current) return;
  try {
    await navigator.clipboard.writeText(`"${state.current.text}" - ${state.current.author}`);
    toast("Quote copied");
  } catch {
    toast("Copy is blocked by the browser", true);
  }
});

$("favBtn").addEventListener("click", async () => {
  if (!state.current) return;
  state.current = await api(`/api/history/${state.current.id}/favorite`, { method: "POST" });
  syncFavButton();
  toast(state.current.favorite ? "Saved to favorites" : "Removed from favorites");
  loadHistory();
  loadStats();
});

$("history").addEventListener("click", async (e) => {
  const item = e.target.closest(".item");
  if (!item) return;
  const id = item.dataset.id;
  if (e.target.closest(".fav")) {
    const q = await api(`/api/history/${id}/favorite`, { method: "POST" });
    if (state.current && state.current.id === q.id) { state.current = q; syncFavButton(); }
  } else if (e.target.closest(".del")) {
    await api(`/api/history/${id}`, { method: "DELETE" });
    toast("Quote deleted");
  } else return;
  loadHistory();
  loadStats();
});

$("clearBtn").addEventListener("click", async () => {
  if (!confirm("Delete all quotes from your history?")) return;
  await api("/api/history", { method: "DELETE" });
  toast("History cleared");
  state.page = 1;
  loadHistory();
  loadStats();
});

let searchTimer;
$("search").addEventListener("input", (e) => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => { state.search = e.target.value.trim(); state.page = 1; loadHistory(); }, 250);
});

$("prev").addEventListener("click", () => { state.page--; loadHistory(); });
$("next").addEventListener("click", () => { state.page++; loadHistory(); });

document.querySelectorAll(".nav-item").forEach((b) =>
  b.addEventListener("click", () => {
    document.querySelectorAll(".nav-item").forEach((x) => x.classList.remove("active"));
    b.classList.add("active");
    state.view = b.dataset.view;
    state.page = 1;
    loadHistory();
  })
);

/* author filter + custom quote */
$("authorChips").addEventListener("click", (e) => {
  const b = e.target.closest("[data-author]");
  if (b) setAuthor(state.author.toLowerCase() === b.dataset.author.toLowerCase() ? "" : b.dataset.author);
});
$("authorClear").addEventListener("click", () => setAuthor(""));
let authorTimer;
$("authorInput").addEventListener("input", (e) => {
  clearTimeout(authorTimer);
  authorTimer = setTimeout(() => { state.author = e.target.value.trim(); state.page = 1; loadHistory(); loadAuthors(); }, 250);
});

$("cText").addEventListener("input", (e) => ($("cCount").textContent = `${e.target.value.length} / 400`));
$("customForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  try {
    const q = await api("/api/quotes/custom", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: $("cText").value, author: $("cAuthor").value }),
    });
    showQuote(q);
    $("quoteSource").textContent = "added by you · saved to history";
    $("cText").value = "";
    $("cAuthor").value = "";
    $("cCount").textContent = "0 / 400";
    state.page = 1;
    toast("Your quote was added");
    await Promise.all([loadHistory(), loadStats()]);
  } catch (err) {
    toast(err.message, true);
  }
});

loadHistory();
loadStats();
