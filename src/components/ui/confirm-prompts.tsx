// Confirmations asked from more than one screen.
//
// Keeping the wording here means one dictionary key per question instead of one
// per call site, and the two screens can never drift apart.

import { confirmDialog } from './confirm';

/** Deleting an uploaded document — asked from the property and unit media panels. */
export function confirmDeleteDocument(title: string): Promise<boolean> {
  return confirmDialog({
    title: 'حذف المستند؟',
    subject: title,
    message: 'سيُحذف المستند نهائياً. لا يمكن التراجع.',
    confirmLabel: 'حذف المستند',
    tone: 'destructive',
  });
}

/** Deleting a unit — asked from the properties list and the property detail page. */
export function confirmDeleteUnit(unitNumber: string): Promise<boolean> {
  return confirmDialog({
    title: 'حذف الوحدة؟',
    subject: unitNumber,
    message: 'ستُحذف الوحدة وروابط قنواتها نهائياً. لا يمكن التراجع.',
    confirmLabel: 'حذف الوحدة',
    tone: 'destructive',
  });
}

/**
 * The second step of deleting a user who still owns records — asked from
 * /users and /owners. `reasons` are the already-formatted blocker lines from
 * `describeUserDeleteBlockers`, e.g. "عقارات يملكها (٣)".
 */
export function confirmForceDeleteUser(name: string, reasons: string[]): Promise<boolean> {
  return confirmDialog({
    title: 'للمستخدم بيانات مرتبطة',
    subject: name,
    message: (
      <>
        {reasons.length > 0 && (
          <ul className="mb-2 list-disc space-y-0.5 ps-5">
            {reasons.map((reason) => (
              <li key={reason}>{reason}</li>
            ))}
          </ul>
        )}
        سيُحذف المستخدم وكل هذه البيانات وما يتبعها نهائياً. لا يمكن التراجع. السجلات المالية لا تتأثر.
      </>
    ),
    confirmLabel: 'حذف المستخدم وبياناته',
    tone: 'destructive',
  });
}
