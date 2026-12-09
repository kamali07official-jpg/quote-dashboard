"""Quote Hub - Random Quote Generator with History.

Flow:  Browser -> Flask -> external quote API -> save to SQLite -> show + history
"""
import os
import sqlite3
from datetime import datetime, timedelta

import requests
from flask import Flask, g, jsonify, render_template, request

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DB_PATH = os.path.join(BASE_DIR, "quotes.db")

app = Flask(__name__)

# Primary API first, backup second (ZenQuotes has a strict rate limit).
QUOTE_SOURCES = [
    {
        "name": "ZenQuotes",
        "url": "https://zenquotes.io/api/random",
        "parse": lambda d: (d[0]["q"], d[0]["a"]),
    },
    {
        "name": "DummyJSON",
        "url": "https://dummyjson.com/quotes/random",
        "parse": lambda d: (d["quote"], d["author"]),
    },
]


# ---------- database ----------
def get_db():
    if "db" not in g:
        g.db = sqlite3.connect(DB_PATH)
        g.db.row_factory = sqlite3.Row
    return g.db


@app.teardown_appcontext
def close_db(_exc):
    db = g.pop("db", None)
    if db is not None:
        db.close()


def init_db():
    with sqlite3.connect(DB_PATH) as db:
        db.execute(
            """CREATE TABLE IF NOT EXISTS recently_viewed (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                text TEXT NOT NULL,
                author TEXT NOT NULL,
                source TEXT NOT NULL,
                favorite INTEGER NOT NULL DEFAULT 0,
                created_at TEXT NOT NULL
            )"""
        )


def row_to_dict(row):
    return {
        "id": row["id"],
        "text": row["text"],
        "author": row["author"],
        "source": row["source"],
        "favorite": bool(row["favorite"]),
        "created_at": row["created_at"],
    }


# ---------- external API ----------
def fetch_random_quote():
    errors = []
    for src in QUOTE_SOURCES:
        try:
            resp = requests.get(src["url"], timeout=8)
            resp.raise_for_status()
            text, author = src["parse"](resp.json())
            if text and "Too many requests" not in text:
                return text.strip(), (author or "Unknown").strip(), src["name"]
            errors.append(f"{src['name']}: rate limited")
        except (requests.RequestException, KeyError, IndexError, ValueError) as exc:
            errors.append(f"{src['name']}: {exc}")
    raise RuntimeError("; ".join(errors))


# ---------- pages ----------
@app.route("/")
def index():
    return render_template("index.html")


# ---------- API ----------
@app.post("/api/quote")
def new_quote():
    try:
        text, author, source = fetch_random_quote()
    except RuntimeError as exc:
        return jsonify({"error": "Could not reach the quote service.", "detail": str(exc)}), 502

    db = get_db()
    cur = db.execute(
        "INSERT INTO recently_viewed (text, author, source, created_at) VALUES (?, ?, ?, ?)",
        (text, author, source, datetime.now().isoformat(timespec="seconds")),
    )
    db.commit()
    row = db.execute("SELECT * FROM recently_viewed WHERE id = ?", (cur.lastrowid,)).fetchone()
    return jsonify(row_to_dict(row)), 201


@app.post("/api/quotes/custom")
def add_custom_quote():
    data = request.get_json(silent=True) or {}
    text = (data.get("text") or "").strip()
    author = (data.get("author") or "").strip()
    if len(text) < 5:
        return jsonify({"error": "Write a quote of at least 5 characters."}), 400
    if len(text) > 400:
        return jsonify({"error": "Quote is too long (400 characters max)."}), 400
    if not author:
        return jsonify({"error": "Enter the author name."}), 400
    if len(author) > 60:
        return jsonify({"error": "Author name is too long (60 characters max)."}), 400

    db = get_db()
    cur = db.execute(
        "INSERT INTO recently_viewed (text, author, source, created_at) VALUES (?, ?, ?, ?)",
        (text, author, "You", datetime.now().isoformat(timespec="seconds")),
    )
    db.commit()
    row = db.execute("SELECT * FROM recently_viewed WHERE id = ?", (cur.lastrowid,)).fetchone()
    return jsonify(row_to_dict(row)), 201


@app.get("/api/authors")
def authors():
    rows = get_db().execute(
        "SELECT author, COUNT(*) c FROM recently_viewed GROUP BY author ORDER BY c DESC, author"
    ).fetchall()
    return jsonify([{"author": r["author"], "count": r["c"]} for r in rows])


@app.get("/api/history")
def history():
    search = request.args.get("search", "").strip()
    only_fav = request.args.get("favorites") == "1"
    author = request.args.get("author", "").strip()
    page = max(int(request.args.get("page", 1)), 1)
    per_page = 8

    where, params = [], []
    if search:
        where.append("(text LIKE ? OR author LIKE ?)")
        params += [f"%{search}%", f"%{search}%"]
    if only_fav:
        where.append("favorite = 1")
    if author:
        where.append("author LIKE ?")
        params.append(f"%{author}%")
    clause = ("WHERE " + " AND ".join(where)) if where else ""

    db = get_db()
    total = db.execute(f"SELECT COUNT(*) FROM recently_viewed {clause}", params).fetchone()[0]
    rows = db.execute(
        f"SELECT * FROM recently_viewed {clause} ORDER BY id DESC LIMIT ? OFFSET ?",
        params + [per_page, (page - 1) * per_page],
    ).fetchall()
    return jsonify(
        {
            "items": [row_to_dict(r) for r in rows],
            "total": total,
            "page": page,
            "pages": max((total + per_page - 1) // per_page, 1),
        }
    )


@app.post("/api/history/<int:qid>/favorite")
def toggle_favorite(qid):
    db = get_db()
    db.execute("UPDATE recently_viewed SET favorite = 1 - favorite WHERE id = ?", (qid,))
    db.commit()
    row = db.execute("SELECT * FROM recently_viewed WHERE id = ?", (qid,)).fetchone()
    if row is None:
        return jsonify({"error": "Quote not found."}), 404
    return jsonify(row_to_dict(row))


@app.delete("/api/history/<int:qid>")
def delete_one(qid):
    db = get_db()
    db.execute("DELETE FROM recently_viewed WHERE id = ?", (qid,))
    db.commit()
    return jsonify({"ok": True})


@app.delete("/api/history")
def clear_all():
    db = get_db()
    db.execute("DELETE FROM recently_viewed")
    db.commit()
    return jsonify({"ok": True})


@app.get("/api/stats")
def stats():
    db = get_db()
    total = db.execute("SELECT COUNT(*) FROM recently_viewed").fetchone()[0]
    authors = db.execute("SELECT COUNT(DISTINCT author) FROM recently_viewed").fetchone()[0]
    favs = db.execute("SELECT COUNT(*) FROM recently_viewed WHERE favorite = 1").fetchone()[0]
    top = db.execute(
        "SELECT author, COUNT(*) c FROM recently_viewed GROUP BY author ORDER BY c DESC, author LIMIT 1"
    ).fetchone()

    today = datetime.now().date()
    days = []
    for i in range(6, -1, -1):
        d = today - timedelta(days=i)
        n = db.execute(
            "SELECT COUNT(*) FROM recently_viewed WHERE substr(created_at,1,10) = ?",
            (d.isoformat(),),
        ).fetchone()[0]
        days.append({"label": d.strftime("%a"), "count": n, "today": i == 0})

    return jsonify(
        {
            "total": total,
            "authors": authors,
            "favorites": favs,
            "top_author": top["author"] if top else None,
            "top_author_count": top["c"] if top else 0,
            "week": days,
        }
    )


init_db()

if __name__ == "__main__":
    app.run(debug=True, port=5000)
