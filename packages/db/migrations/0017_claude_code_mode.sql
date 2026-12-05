-- "Use my Claude login" is gone; those learners now run their own Claude Code.
UPDATE "users" SET "ai_mode" = 'claude_code' WHERE "ai_mode" = 'claude_login';
