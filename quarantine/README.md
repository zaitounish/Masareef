# QUARANTINE — DO NOT RUN

These SQL files are kept for audit trail only.

- `migration.sql` — binary/un-auditable, tracked historically. Never run.
- `add_category_migration.sql` — type mismatch (`SERIAL` vs `cuid()`), wrong `UNIQUE(categoryId)`, missing FK. Will fail/corrupt if applied.
- `add_gemini_key_migration.sql` — no `IF NOT EXISTS`, no history. Do not re-run.

Phase 2 schema changes must use additive `prisma migrate` tested on a copy first.
FORBIDDEN: `migrate reset`, `migrate dev` on prod, `db push --force-reset/--accept-data-loss`, `DROP/TRUNCATE`.
