-- AlterEnum
-- Adds the 'note' action to the TaskAction enum so supervisors can append
-- free-form notes to a task's audit trail without changing its status.
ALTER TYPE "TaskAction" ADD VALUE 'note';
