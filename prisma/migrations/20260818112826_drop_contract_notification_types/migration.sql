-- AlterEnum
BEGIN;
CREATE TYPE "NotificationType_new" AS ENUM ('booking_new', 'booking_checkout', 'task_created', 'task_assigned', 'task_completed', 'maintenance_urgent', 'lock_low_battery', 'financial_report', 'message_sent', 'company_registered', 'company_paid', 'subscription_renewed', 'subscription_payment_failed', 'subscription_payment_due', 'subscription_canceled', 'booking_cancelled', 'channel_booking_new', 'trial_started', 'trial_expired', 'trial_extension_requested', 'trial_extension_approved', 'contact_request_new', 'property_assignment_requested', 'property_assignment_approved', 'property_assignment_rejected', 'property_assignment_ended', 'company_partnership_requested', 'company_partnership_approved', 'company_partnership_rejected', 'company_partnership_ended');
ALTER TABLE "notifications" ALTER COLUMN "type" TYPE "NotificationType_new" USING ("type"::text::"NotificationType_new");
ALTER TYPE "NotificationType" RENAME TO "NotificationType_old";
ALTER TYPE "NotificationType_new" RENAME TO "NotificationType";
DROP TYPE "public"."NotificationType_old";
COMMIT;

