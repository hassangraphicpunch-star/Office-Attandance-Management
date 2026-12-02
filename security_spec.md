# Office Management System — Security Specification (Phase 0)

## 1. Data Invariants

1. **Identity & Privilege Escalation Lock**: Every newly authenticated user creating `/users/{uid}` MUST set `role: "employee"`, `status: "active"`, and `email == request.auth.token.email`. Super Admin and managerial roles (`super_admin`, `hr_manager`, `department_manager`) can ONLY be assigned by an existing verified `super_admin` (or initialized directly in Firebase Console Firestore for the initial administrator).
2. **PII & Salary Isolation**: Sensitive PII (`cnic`, `phone`, `address`, `emergencyContact`) lives in `/employees/{employeeId}/private/details` and is readable ONLY by `super_admin`, `hr_manager`, or the owning employee. Salary compensation (`payroll_profiles`, `payroll`) is readable ONLY by `super_admin` or the owning employee, and writable ONLY by `super_admin`.
3. **Immutable Ownership & Temporal Integrity**: `createdAt` must equal `request.time` on create and remain immutable on update. `updatedAt` must equal `request.time` on every write. Ownership fields (`uid`, `userId`, `createdByUserId`, `authorUserId`, `organizerUserId`, `actorUserId`, `recipientUserId`) must match `request.auth.uid` on self-service create and remain immutable.
4. **Terminal State Locking**: Once a `leave` request reaches `approved` or `rejected`, or a `payroll` record reaches `paid`, non-admin users cannot mutate it. Department managers can only update `attendance` records when approving or rejecting a `pending` correction inside their own department.
5. **Path Hardening & Schema Bounds**: Every document ID path variable must satisfy `isValidId(id)` (`^[a-zA-Z0-9_\-]+$`, max 128 chars). Every string field has strict `.size()` bounds; every array is bounded (`<= 50` for meeting participants, `<= 7` for working days).

## 2. The "Dirty Dozen" Adversarial Payloads

1. **Privilege Escalation on Signup**: `POST /users/attacker_uid` with `{ uid: "attacker_uid", role: "super_admin", ... }` -> **DENIED**.
2. **Role Tampering on Profile Update**: Employee updates `/users/{ownUid}` with `{ role: "hr_manager" }` -> **DENIED**.
3. **Shadow Ghost Field Injection**: Employee creates `/leaves/l1` with `{ ..., isPreApproved: true }` -> **DENIED** (`hasOnly` blocks unknown keys).
4. **Unverified Email Admin Action**: User with `email_verified: false` attempts write or admin action -> **DENIED**.
5. **PII Blanket Read**: Employee tries `GET /employees/emp2/private/details` belonging to another employee -> **DENIED**.
6. **Unauthorized Salary Snooping**: HR Manager or Employee tries `GET /payroll/emp2_2026-12` belonging to another employee -> **DENIED**.
7. **Self-Approving Leave**: Employee creates `/leaves/l2` with `status: "approved"` or updates own pending leave to `status: "approved"` -> **DENIED**.
8. **Terminal State Bypass**: Employee tries to edit a leave already in `approved` state -> **DENIED**.
9. **Spoofed Attendance Author**: Employee creates `/attendance/emp2_2026-12-01` with `userId: "other_uid"` or for another employee's `employeeId` -> **DENIED**.
10. **ID Poisoning**: Attacker writes `/tasks/` + 500-char ID string with special characters `../` -> **DENIED** (`isValidId`).
11. **Unbounded Array / DoS**: Manager creates `/meetings/m1` with `participantIds` containing 200 items -> **DENIED** (`size() <= 50`).
12. **Client Timestamp Forgery**: User submits `/announcements/a1` with backdated `createdAt` not equal to `request.time` -> **DENIED**.
