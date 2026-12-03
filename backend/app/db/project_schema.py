from __future__ import annotations

import sqlite3
from collections.abc import Iterator
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path


def utc_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


PROJECT_MIGRATIONS: list[tuple[int, str]] = [
    (
        1,
        """
        CREATE TABLE IF NOT EXISTS documents (
            id TEXT PRIMARY KEY,
            title TEXT NOT NULL DEFAULT '',
            format TEXT NOT NULL DEFAULT 'tiptap',
            schema_version INTEGER NOT NULL DEFAULT 1,
            content TEXT NOT NULL,
            plain_text TEXT NOT NULL DEFAULT '',
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS assets (
            id TEXT PRIMARY KEY,
            kind TEXT NOT NULL,
            relative_path TEXT NOT NULL,
            mime_type TEXT,
            byte_size INTEGER NOT NULL DEFAULT 0,
            checksum TEXT,
            width INTEGER,
            height INTEGER,
            created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS pages (
            id TEXT PRIMARY KEY,
            page_number INTEGER NOT NULL,
            source_kind TEXT NOT NULL DEFAULT 'image',
            status TEXT NOT NULL DEFAULT 'imported',
            width INTEGER,
            height INTEGER,
            original_asset_id TEXT REFERENCES assets(id) ON DELETE SET NULL,
            display_asset_id TEXT REFERENCES assets(id) ON DELETE SET NULL,
            thumbnail_asset_id TEXT REFERENCES assets(id) ON DELETE SET NULL,
            original_filename TEXT,
            rotation INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        );
        CREATE UNIQUE INDEX IF NOT EXISTS idx_pages_number ON pages(page_number);

        CREATE TABLE IF NOT EXISTS history_events (
            id TEXT PRIMARY KEY,
            event_type TEXT NOT NULL,
            summary TEXT NOT NULL DEFAULT '',
            payload TEXT NOT NULL DEFAULT '{}',
            created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS jobs (
            id TEXT PRIMARY KEY,
            kind TEXT NOT NULL,
            status TEXT NOT NULL DEFAULT 'pending',
            progress REAL NOT NULL DEFAULT 0,
            payload TEXT NOT NULL DEFAULT '{}',
            error TEXT,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        );
        """,
    ),
    (
        2,
        """
        CREATE TABLE IF NOT EXISTS ocr_runs (
            id TEXT PRIMARY KEY,
            page_id TEXT NOT NULL REFERENCES pages(id) ON DELETE CASCADE,
            status TEXT NOT NULL DEFAULT 'queued',
            engine TEXT NOT NULL DEFAULT 'tesseract',
            engine_version TEXT,
            languages TEXT NOT NULL DEFAULT 'eng',
            source_asset_id TEXT,
            rotation INTEGER NOT NULL DEFAULT 0,
            mean_confidence REAL,
            text TEXT NOT NULL DEFAULT '',
            error TEXT,
            error_code TEXT,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL,
            completed_at TEXT
        );
        CREATE INDEX IF NOT EXISTS idx_ocr_runs_page_created
            ON ocr_runs(page_id, created_at DESC);

        CREATE TABLE IF NOT EXISTS ocr_blocks (
            id TEXT PRIMARY KEY,
            run_id TEXT NOT NULL REFERENCES ocr_runs(id) ON DELETE CASCADE,
            page_id TEXT NOT NULL REFERENCES pages(id) ON DELETE CASCADE,
            block_index INTEGER NOT NULL,
            kind TEXT NOT NULL DEFAULT 'paragraph',
            text TEXT NOT NULL DEFAULT '',
            confidence REAL,
            x INTEGER,
            y INTEGER,
            width INTEGER,
            height INTEGER,
            line_count INTEGER NOT NULL DEFAULT 0,
            word_count INTEGER NOT NULL DEFAULT 0,
            verified INTEGER NOT NULL DEFAULT 0,
            corrected INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_ocr_blocks_run
            ON ocr_blocks(run_id, block_index);
        CREATE INDEX IF NOT EXISTS idx_ocr_blocks_page
            ON ocr_blocks(page_id);
        """,
    ),
    (
        3,
        """
        ALTER TABLE pages ADD COLUMN pdf_page_number INTEGER;
        """,
    ),
    (
        4,
        """
        ALTER TABLE pages ADD COLUMN edits TEXT NOT NULL DEFAULT '{}';
        """,
    ),
    (
        5,
        """
        ALTER TABLE jobs ADD COLUMN completed_at TEXT;
        ALTER TABLE jobs ADD COLUMN total_pages INTEGER NOT NULL DEFAULT 0;
        ALTER TABLE jobs ADD COLUMN imported_pages INTEGER NOT NULL DEFAULT 0;
        ALTER TABLE jobs ADD COLUMN current_file TEXT;
        ALTER TABLE jobs ADD COLUMN error_code TEXT;
        CREATE INDEX IF NOT EXISTS idx_jobs_kind_status
            ON jobs(kind, status, created_at DESC);
        """,
    ),
    (
        6,
        """
        CREATE TABLE IF NOT EXISTS elements (
            id TEXT PRIMARY KEY,
            page_id TEXT NOT NULL REFERENCES pages(id) ON DELETE CASCADE,
            kind TEXT NOT NULL DEFAULT 'figure',
            asset_id TEXT REFERENCES assets(id) ON DELETE SET NULL,
            source_asset_id TEXT,
            x INTEGER NOT NULL,
            y INTEGER NOT NULL,
            width INTEGER NOT NULL,
            height INTEGER NOT NULL,
            caption TEXT NOT NULL DEFAULT '',
            source TEXT NOT NULL DEFAULT 'manual',
            verified INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_elements_page
            ON elements(page_id, created_at DESC);
        """,
    ),
    (
        7,
        """
        ALTER TABLE elements ADD COLUMN text TEXT NOT NULL DEFAULT '';
        ALTER TABLE elements ADD COLUMN text_confidence REAL;
        ALTER TABLE elements ADD COLUMN text_engine TEXT;
        ALTER TABLE elements ADD COLUMN text_engine_version TEXT;
        ALTER TABLE elements ADD COLUMN text_languages TEXT NOT NULL DEFAULT '';
        ALTER TABLE elements ADD COLUMN text_corrected INTEGER NOT NULL DEFAULT 0;
        ALTER TABLE elements ADD COLUMN text_updated_at TEXT;
        """,
    ),
    (
        8,
        """
        CREATE TABLE IF NOT EXISTS ai_suggestions (
            id TEXT PRIMARY KEY,
            page_id TEXT NOT NULL REFERENCES pages(id) ON DELETE CASCADE,
            block_id TEXT NOT NULL REFERENCES ocr_blocks(id) ON DELETE CASCADE,
            task TEXT NOT NULL DEFAULT 'ocr_cleanup',
            original_text TEXT NOT NULL DEFAULT '',
            proposed_text TEXT NOT NULL DEFAULT '',
            provider TEXT NOT NULL,
            model TEXT NOT NULL,
            base_url TEXT NOT NULL,
            status TEXT NOT NULL DEFAULT 'pending',
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_ai_suggestions_block
            ON ai_suggestions(block_id, created_at DESC);
        CREATE INDEX IF NOT EXISTS idx_ai_suggestions_page
            ON ai_suggestions(page_id, created_at DESC);
        """,
    ),
    (
        9,
        """
        CREATE TABLE IF NOT EXISTS document_revisions (
            id TEXT PRIMARY KEY,
            content TEXT NOT NULL,
            plain_text TEXT NOT NULL DEFAULT '',
            source TEXT NOT NULL DEFAULT 'autosave',
            created_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_document_revisions_created
            ON document_revisions(created_at DESC);
        """,
    ),
    (
        10,
        """
        ALTER TABLE ocr_blocks ADD COLUMN words TEXT NOT NULL DEFAULT '[]';
        """,
    ),
    (
        11,
        """
        CREATE TABLE IF NOT EXISTS document_layout (
            id TEXT PRIMARY KEY,
            header_text TEXT NOT NULL DEFAULT '',
            footer_text TEXT NOT NULL DEFAULT '',
            show_page_numbers INTEGER NOT NULL DEFAULT 1,
            updated_at TEXT NOT NULL
        );
        """,
    ),
    (
        12,
        """
        CREATE TABLE IF NOT EXISTS assistant_sessions (
            id TEXT PRIMARY KEY,
            title TEXT NOT NULL DEFAULT '',
            language TEXT NOT NULL DEFAULT 'en',
            connection_id TEXT NOT NULL DEFAULT '',
            model_id TEXT NOT NULL DEFAULT '',
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_assistant_sessions_updated
            ON assistant_sessions(updated_at DESC);

        CREATE TABLE IF NOT EXISTS assistant_messages (
            id TEXT PRIMARY KEY,
            session_id TEXT NOT NULL
                REFERENCES assistant_sessions(id) ON DELETE CASCADE,
            role TEXT NOT NULL,
            content TEXT NOT NULL DEFAULT '',
            provider TEXT,
            model TEXT,
            cached INTEGER NOT NULL DEFAULT 0,
            cache_id TEXT,
            attachments TEXT NOT NULL DEFAULT '[]',
            created_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_assistant_messages_session
            ON assistant_messages(session_id, created_at);

        CREATE TABLE IF NOT EXISTS assistant_cache (
            id TEXT PRIMARY KEY,
            question TEXT NOT NULL,
            normalized TEXT NOT NULL,
            context_key TEXT NOT NULL DEFAULT '',
            language TEXT NOT NULL DEFAULT 'en',
            attachment_key TEXT NOT NULL DEFAULT '',
            model_key TEXT NOT NULL DEFAULT '',
            response TEXT NOT NULL,
            provider TEXT,
            model TEXT,
            created_at TEXT NOT NULL,
            last_used_at TEXT NOT NULL,
            hits INTEGER NOT NULL DEFAULT 0
        );
        CREATE INDEX IF NOT EXISTS idx_assistant_cache_identity
            ON assistant_cache(language, model_key, attachment_key, context_key);
        CREATE INDEX IF NOT EXISTS idx_assistant_cache_last_used
            ON assistant_cache(last_used_at DESC);
        """,
    ),
    (
        13,
        """
        CREATE TABLE IF NOT EXISTS translation_cache (
            id TEXT PRIMARY KEY,
            source_text TEXT NOT NULL,
            normalized_source TEXT NOT NULL,
            source_language TEXT NOT NULL DEFAULT 'auto',
            target_language TEXT NOT NULL,
            style TEXT NOT NULL DEFAULT 'natural',
            instructions TEXT NOT NULL DEFAULT '',
            model_key TEXT NOT NULL DEFAULT '',
            translated_text TEXT NOT NULL,
            provider TEXT,
            model TEXT,
            created_at TEXT NOT NULL,
            last_used_at TEXT NOT NULL,
            hits INTEGER NOT NULL DEFAULT 0
        );
        CREATE UNIQUE INDEX IF NOT EXISTS idx_translation_cache_identity
            ON translation_cache(
                normalized_source,
                source_language,
                target_language,
                style,
                instructions,
                model_key
            );

        CREATE TABLE IF NOT EXISTS translation_history (
            id TEXT PRIMARY KEY,
            source_text TEXT NOT NULL,
            translated_text TEXT NOT NULL,
            source_language TEXT NOT NULL DEFAULT 'auto',
            detected_language TEXT NOT NULL DEFAULT '',
            target_language TEXT NOT NULL,
            style TEXT NOT NULL DEFAULT 'natural',
            instructions TEXT NOT NULL DEFAULT '',
            provider TEXT,
            model TEXT,
            cached INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_translation_history_created
            ON translation_history(created_at DESC);
        """,
    ),
    (
        14,
        """
        CREATE TABLE IF NOT EXISTS reconstruction_cache (
            id TEXT PRIMARY KEY,
            source_text TEXT NOT NULL,
            normalized_source TEXT NOT NULL,
            mode TEXT NOT NULL DEFAULT 'accurate',
            instructions TEXT NOT NULL DEFAULT '',
            context_hash TEXT NOT NULL DEFAULT '',
            model_key TEXT NOT NULL DEFAULT '',
            reconstructed_text TEXT NOT NULL,
            provider TEXT,
            model TEXT,
            created_at TEXT NOT NULL,
            last_used_at TEXT NOT NULL,
            hits INTEGER NOT NULL DEFAULT 0
        );
        CREATE UNIQUE INDEX IF NOT EXISTS idx_reconstruction_cache_identity
            ON reconstruction_cache(
                normalized_source,
                mode,
                instructions,
                context_hash,
                model_key
            );

        CREATE TABLE IF NOT EXISTS reconstruction_history (
            id TEXT PRIMARY KEY,
            source_text TEXT NOT NULL,
            reconstructed_text TEXT NOT NULL,
            mode TEXT NOT NULL DEFAULT 'accurate',
            instructions TEXT NOT NULL DEFAULT '',
            context_text TEXT NOT NULL DEFAULT '',
            provider TEXT,
            model TEXT,
            cached INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_reconstruction_history_created
            ON reconstruction_history(created_at DESC);
        """,
    ),
]


def ensure_project_schema(conn: sqlite3.Connection) -> None:
    conn.execute(
        """
        CREATE TABLE IF NOT EXISTS schema_migrations (
            version INTEGER PRIMARY KEY,
            applied_at TEXT NOT NULL
        )
        """
    )
    conn.commit()
    applied = {
        row[0] for row in conn.execute("SELECT version FROM schema_migrations").fetchall()
    }
    for version, sql in PROJECT_MIGRATIONS:
        if version in applied:
            continue
        conn.executescript(sql)
        conn.execute(
            "INSERT INTO schema_migrations(version, applied_at) VALUES (?, ?)",
            (version, utc_iso()),
        )
        conn.commit()


@contextmanager
def project_db(project_dir: Path) -> Iterator[sqlite3.Connection]:
    """Open the per-project SQLite database, applying pending migrations."""
    project_dir = Path(project_dir)
    project_dir.mkdir(parents=True, exist_ok=True)
    connection = sqlite3.connect(project_dir / "project.db", timeout=15)
    connection.row_factory = sqlite3.Row
    connection.execute("PRAGMA foreign_keys=ON")
    connection.execute("PRAGMA busy_timeout=15000")
    try:
        ensure_project_schema(connection)
        yield connection
        connection.commit()
    except Exception:
        connection.rollback()
        raise
    finally:
        connection.close()
