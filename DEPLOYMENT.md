# Meridian Office Management System (OMS) — Deployment & Operations Guide

## 1. Architecture Summary
- **Frontend**: React 19 + TypeScript + Tailwind CSS v4 (`Plus Jakarta Sans` & `IBM Plex Mono`)
- **Backend / Database**: Cloud Firestore (Project `studied-phosphene-991ww`, Database ID `ai-studio-b8209c82-0ff0-4548-a2d1-29a95e387dd1` in `firebase-applet-config.json`)
- **Authentication**: Firebase Authentication (`browserLocalPersistence` + Google Sign-In via `signInWithPopup`, with automatic `signInWithRedirect` fallback on top-level windows if popups are blocked)
- **File Storage**: Firebase Storage (`studied-phosphene-991ww.firebasestorage.app`)
- **Timezone**: `Asia/Karachi` (PKT, UTC+5) enforced across attendance, payroll, and reporting

## 2. Required Firebase Console Setup (Manual)
To resolve `Firebase: Error (auth/unauthorized-domain)` on production (`https://officeattandancemanagement.vercel.app/`):
1. Open the [Firebase Console](https://console.firebase.google.com/) and select project **`studied-phosphene-991ww`**.
2. Go to **Authentication → Settings → Authorized domains** and click **Add domain**.
3. Add **`officeattandancemanagement.vercel.app`** (and any custom production domains if used later).
4. Under **Authentication → Sign-in method**, confirm **Google** is **Enabled** with a valid Project support email.
5. In **Google Cloud Console → APIs & Services → Credentials**, verify the Web OAuth 2.0 Client used by Firebase includes the authorized redirect URI `https://studied-phosphene-991ww.firebaseapp.com/__/auth/handler` and JavaScript origin `https://officeattandancemanagement.vercel.app`.

## 3. Initial Super Admin Setup (Secure Bootstrapping)
New Google Sign-In registrations are always created with role `employee` and never receive automatic admin privileges.
To assign the first Super Admin securely:
1. Sign in once on the application using the intended administrator Google account (this creates `/users/{uid}` with `role: "employee"`).
2. Open **Firebase Console → Firestore Database** (`ai-studio-b8209c82-0ff0-4548-a2d1-29a95e387dd1`) → `users` collection → select that user's `{uid}` document.
3. Update the `role` field from `"employee"` to `"super_admin"` and reload the app.
4. Once logged in as Super Admin, manage all future roles (`super_admin`, `hr_manager`, `department_manager`, `employee`) directly from **Settings → User Management**.

## 4. Firestore Collections & Security Rules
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

Security rules live in `firestore.rules` and are validated with `@firebase/eslint-plugin-security-rules`.

## 5. Local Build & Vercel Production Deployment
1. Install dependencies:
   ```bash
   npm install
   ```
2. Type-check and build the production bundle:
   ```bash
   npm run lint
   npm run build
   ```
3. Vercel configuration is included in `vercel.json` (SPA rewrite to `/index.html` and `Cross-Origin-Opener-Policy: same-origin-allow-popups` for Google OAuth popups):
   - **Framework Preset**: Vite
   - **Build Command**: `npm run build`
   - **Output Directory**: `dist`
4. Deploy with Vercel CLI (`npx vercel --prod`) or push to your connected Git repository and trigger a production redeploy in Vercel.
