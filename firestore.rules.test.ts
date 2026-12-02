/**
 * Dirty Dozen Security Specification Test Suite (Phase 0)
 * Documents and verifies adversarial payloads against Firestore rules invariants.
 */

export interface DirtyDozenCase {
  id: number;
  name: string;
  collectionPath: string;
  operation: 'create' | 'update' | 'get' | 'list';
  actorRole: 'employee' | 'hr_manager' | 'unverified_spoof';
  payload?: Record<string, unknown>;
  expectedResult: 'PERMISSION_DENIED';
  enforcedByPillar: string;
}

export const DIRTY_DOZEN_PAYLOADS: DirtyDozenCase[] = [
  {
    id: 1,
    name: 'Privilege Escalation on Signup',
    collectionPath: '/users/attacker_uid',
    operation: 'create',
    actorRole: 'employee',
    payload: { uid: 'attacker_uid', role: 'super_admin', status: 'active' },
    expectedResult: 'PERMISSION_DENIED',
    enforcedByPillar: 'Pillar 4: Tiered Identity Logic (self-registration restricted to employee)',
  },
  {
    id: 2,
    name: 'Role Tampering on Profile Update',
    collectionPath: '/users/emp_uid',
    operation: 'update',
    actorRole: 'employee',
    payload: { role: 'hr_manager' },
    expectedResult: 'PERMISSION_DENIED',
    enforcedByPillar: 'Pillar 4: Action-Based Update with affectedKeys().hasOnly()',
  },
  {
    id: 3,
    name: 'Shadow Ghost Field Injection',
    collectionPath: '/leaves/leave_01',
    operation: 'create',
    actorRole: 'employee',
    payload: { status: 'pending', isPreApproved: true },
    expectedResult: 'PERMISSION_DENIED',
    enforcedByPillar: 'Pillar 2: Validation Blueprint hasOnly() key check',
  },
  {
    id: 4,
    name: 'Email Spoofing Without Verification',
    collectionPath: '/settings/office_config',
    operation: 'update',
    actorRole: 'unverified_spoof',
    payload: { officeName: 'Hijacked Office' },
    expectedResult: 'PERMISSION_DENIED',
    enforcedByPillar: 'Verified Users: email_verified == true required',
  },
  {
    id: 5,
    name: 'PII Blanket Read',
    collectionPath: '/employees/emp_other/private/details',
    operation: 'get',
    actorRole: 'employee',
    expectedResult: 'PERMISSION_DENIED',
    enforcedByPillar: 'Pillar 6: PII Isolation Split Collection',
  },
  {
    id: 6,
    name: 'Unauthorized Salary Snooping',
    collectionPath: '/payroll/emp_other_2026-12',
    operation: 'get',
    actorRole: 'hr_manager',
    expectedResult: 'PERMISSION_DENIED',
    enforcedByPillar: 'Pillar 6 & RBAC: Salary restricted to Super Admin or owner',
  },
  {
    id: 7,
    name: 'Self-Approving Leave Request',
    collectionPath: '/leaves/leave_02',
    operation: 'create',
    actorRole: 'employee',
    payload: { status: 'approved', leaveType: 'annual' },
    expectedResult: 'PERMISSION_DENIED',
    enforcedByPillar: 'Pillar 2 & 4: Employee leave create forces status == pending',
  },
  {
    id: 8,
    name: 'Terminal State Bypass on Approved Leave',
    collectionPath: '/leaves/leave_approved',
    operation: 'update',
    actorRole: 'employee',
    payload: { reason: 'Mutated after approval' },
    expectedResult: 'PERMISSION_DENIED',
    enforcedByPillar: 'Terminal State Locking',
  },
  {
    id: 9,
    name: 'Spoofed Attendance Owner',
    collectionPath: '/attendance/emp_other_2026-12-01',
    operation: 'create',
    actorRole: 'employee',
    payload: { userId: 'other_uid', status: 'present' },
    expectedResult: 'PERMISSION_DENIED',
    enforcedByPillar: 'Pillar 2: Identity Integrity (userId == request.auth.uid)',
  },
  {
    id: 10,
    name: 'ID Poisoning via Oversized Invalid Path ID',
    collectionPath: '/tasks/' + 'x'.repeat(200),
    operation: 'create',
    actorRole: 'hr_manager',
    payload: { title: 'Poisoned ID' },
    expectedResult: 'PERMISSION_DENIED',
    enforcedByPillar: 'Pillar 3: Path Variable Hardening isValidId()',
  },
  {
    id: 11,
    name: 'Unbounded Array Resource Exhaustion',
    collectionPath: '/meetings/meet_01',
    operation: 'create',
    actorRole: 'hr_manager',
    payload: { participantIds: Array.from({ length: 100 }, (_, i) => `u_${i}`) },
    expectedResult: 'PERMISSION_DENIED',
    enforcedByPillar: 'Pillar 5: Total Array Guarding size() <= 50',
  },
  {
    id: 12,
    name: 'Client Timestamp Forgery',
    collectionPath: '/announcements/ann_01',
    operation: 'create',
    actorRole: 'hr_manager',
    payload: { createdAt: '2020-01-01T00:00:00Z' },
    expectedResult: 'PERMISSION_DENIED',
    enforcedByPillar: 'Temporal Integrity (createdAt == request.time)',
  },
];
