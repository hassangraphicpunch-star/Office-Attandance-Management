# Meridian Office Management System (OMS) — Deployment & Operations Guide

## 1. Architecture Summary
- **Frontend**: React 19 + TypeScript + Tailwind CSS v4 (`Plus Jakarta Sans` & `IBM Plex Mono`)
- **Backend / Database**: Cloud Firestore (Database ID configured in `firebase-applet-config.json`)
- **Authentication**: Firebase Authentication (Google Sign-In via `signInWithPopup`)
- **File Storage**: Firebase Storage (employee avatars & office branding logos)
- **Timezone**: `Asia/Karachi` (PKT, UTC+5) enforced across attendance, payroll, and reporting

## 2. Firestore Collections
- `users` — Auth accounts and RBAC roles (`super_admin`, `hr_manager`, `department_manager`, `employee`)
- `employees` — Operational workforce directory
- `employees/{employeeId}/private/details` — Isolated PII (`cnic`, `phone`, `address`, `emergencyContact`)
- `payroll_profiles` — Confidential employee salary structures (Super Admin & owner read only)
- `departments` — Office departments and assigned managers
- `attendance` — Daily check-in/out logs, late/early flags, and correction approvals
- `leaves` — Leave requests, balances, and manager approvals
- `tasks` & `tasks/{taskId}/comments` — Task assignments, progress tracking, and discussions
- `payroll` — Monthly attendance-calculated payroll records and PDF salary slips
- `announcements` — Pinned notices, holiday announcements, and alerts
- `meetings` — Scheduled office meetings, participants, and reminders
- `notifications` — User-scoped real-time notification inbox
- `settings` — Office timings, working days, late grace rules, and leave quotas
- `activity_logs` — Immutable audit trail of office actions

## 3. Security Rules & RBAC Verification
Security rules are defined in `firestore.rules` and validated with `@firebase/eslint-plugin-security-rules`.
Before sharing broadly, review `firestore.rules` and `security_spec.md` in the project root.

## 4. Local Build & Production Deployment
1. Install dependencies:
   ```bash
   npm install
   ```
2. Type-check and build the production bundle:
   ```bash
   npm run lint
   npm run build
   ```
3. Deploy Firestore Security Rules (if modified):
   ```bash
   firebase deploy --only firestore:rules
   ```
4. Serve the built `dist/` bundle or deploy to Firebase Hosting / Cloud Run:
   ```bash
   firebase deploy --only hosting
   ```
