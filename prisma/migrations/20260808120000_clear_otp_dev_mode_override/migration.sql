-- Remove any stray otp_dev_mode override left in app_settings. Production now
-- hard-locks OTP dev mode off in code (see isOtpDevMode() in
-- src/lib/settings/app-settings.ts) regardless of this row, but we still
-- clean it up so the admin dashboard doesn't show a stale "overridden" state.
DELETE FROM "app_settings" WHERE "key" = 'otp_dev_mode';
