import { redirect } from 'next/navigation';

// /maintenance was the sidebar "الصيانة" module until 2026-08-22. It was the
// same Task model, the same permission helpers (canPerformTransition /
// canDistribute / canAssignFirstHop) and the same dialogs as /tasks — just an
// older card grid pre-filtered to type='maintenance' — so it was merged into
// the Operational Task Workspace, which already had the type filter and now
// also carries the fault-type filter and picker the old page owned.
// Kept only so notification actionUrls / bookmarks minted before the merge
// still land on the same tickets.
export default function LegacyMaintenanceRedirect() {
  redirect('/tasks?type=maintenance');
}
