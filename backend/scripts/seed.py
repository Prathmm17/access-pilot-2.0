"""CLI wrapper for seeding Nexora Technologies synthetic SQLite data."""

from pathlib import Path
import sys

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.db.seed import main

if __name__ == "__main__":
    main()
