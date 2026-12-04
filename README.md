# Quote Hub - Random Quote Generator with History

Fetches random quotes from an external API (ZenQuotes, with DummyJSON as backup),
shows them on a dashboard, and saves every quote to a local SQLite table
(`recently_viewed`).

## Run

```bash
python -m venv venv
venv\Scripts\activate        # Windows
# source venv/bin/activate   # Mac / Linux
pip install -r requirements.txt
python app.py
```

Open http://127.0.0.1:5000

## Features
- Generate new quote button (live API call)
- Every quote saved in SQLite history
- Dashboard stats: total, unique authors, favorites, most seen author
- 7-day activity chart
- Search, favorites filter, pagination, delete one / clear all
- Copy quote to clipboard

## Structure
- app.py - Flask backend + API routes + database
- templates/index.html - dashboard page
- static/style.css, static/app.js - styling and frontend logic
- quotes.db - created automatically on first run
