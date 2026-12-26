-- Follow-up to 20260809163241_cascade_user_deletion: TaskAudit.actorId was a
-- REQUIRED, un-annotated foreign key to "users" (implicit RESTRICT), missed
-- in the original sweep because its schema line used aligned whitespace that
-- didn't match the regex used to find these. This is exactly the same bug
-- class — deleting any user who has ever acted on a task (approved,
-- completed, status-changed, ...) still 500'd with a raw FK violation.
ALTER TABLE "task_audits" DROP CONSTRAINT "task_audits_actorId_fkey";
ALTER TABLE "task_audits" ADD CONSTRAINT "task_audits_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
