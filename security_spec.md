# Wislee de Genie — Firestore Security Specification

## 1. Data Invariants

1. **Identity & Verification Gate**: Every read and write operation requires an authenticated Firebase user with `request.auth.token.email_verified == true`.
2. **Admin Approval Gate**: Any new user signing into Wislee de Genie starts in `/accessRequests/{userId}` with `status: "pending"`, `role: "user"`, and `reviewedBy: ""`. Only the verified Admin (`veteran.wislee@gmail.com` with `email_verified == true`) can approve (`status: "approved"`), reject (`status: "rejected"`), or change roles. Non-admin users can never self-approve or escalate roles.
3. **PII Isolation**: `/users/{userId}` and `/accessRequests/{userId}` contain user emails and are strictly readable (`get`) only by the document owner or the verified Admin. Listing `/users` is unconditionally denied (`allow list: if false`); listing `/accessRequests` is restricted strictly to the verified Admin (`isAdmin()`).
4. **Approved User Project Ownership & Immutability**: Only approved users (or Admin) can create/update `/projects/{projectId}` documents, and every document belongs to exactly one `ownerId` matching `request.auth.uid`. The fields `id`, `ownerId`, and `createdAt` are immutable after creation.
5. **Master Gate Relational Sync**: Every subcollection document under `/projects/{projectId}/deployments/{deploymentId}` and `/projects/{projectId}/messages/{messageId}` can only be created, read (`get`), or deleted if the parent `/projects/{projectId}` document exists and has `ownerId == request.auth.uid`.
6. **Immutable Audit & Chat Logs**: Both `deployments` and `messages` subcollections are append-only (`allow update: if false`), locking terminal deployment statuses (`success`, `failed`, `bundled`) against post-hoc tampering.
7. **Strict Schema & Bounds**: Every string field enforces a `maxLength` matching `firebase-blueprint.json`; every document ID matches `^[a-zA-Z0-9_\-]+$` (`<= 128` chars); all timestamps must equal `request.time`.
8. **Zero-Trust List Queries**: Every non-admin `allow list` rule explicitly evaluates `resource.data.ownerId == request.auth.uid` without performing `get()` / `exists()` calls.

## 2. The "Dirty Dozen+" Adversarial Payloads

| # | Attack Vector | Target Path | Malicious Payload / Operation | Expected Result |
|---|---------------|-------------|-------------------------------|-----------------|
| 1 | Unauthenticated Read | `/projects/demo` | `get` with `auth == null` | `PERMISSION_DENIED` |
| 2 | Unverified Admin Spoofing | `/accessRequests/victim` | `update` with `email: "veteran.wislee@gmail.com"` and `email_verified: false` | `PERMISSION_DENIED` |
| 3 | Self-Approval on Registration | `/accessRequests/attacker-uid` | `create` with `status: "approved"` or `role: "admin"` as non-admin | `PERMISSION_DENIED` |
| 4 | Self-Approval on Update | `/accessRequests/attacker-uid` | `update` changing `status: "pending"` to `"approved"` as owner | `PERMISSION_DENIED` |
| 5 | Non-Admin Access Queue Scraping | `/accessRequests` | `list` as regular authenticated user | `PERMISSION_DENIED` |
| 6 | PII Cross-User Snooping | `/accessRequests/victim-uid` or `/users/victim-uid` | `get` as `attacker-uid` | `PERMISSION_DENIED` |
| 7 | Unapproved User Project Write | `/projects/p1` | `create` as pending/unapproved user | `PERMISSION_DENIED` |
| 8 | Shadow Field Injection | `/accessRequests/u1` or `/projects/p1` | `create` or `update` adding `isSuperAdmin: true` | `PERMISSION_DENIED` |
| 9 | Path ID Poisoning | `/accessRequests/bad$id..1500chars` | `create` with invalid or oversized document ID | `PERMISSION_DENIED` |
| 10 | Client Timestamp Forgery | `/accessRequests/u1` | `create` with `createdAt: Timestamp(2020-01-01)` instead of `request.time` | `PERMISSION_DENIED` |
| 11 | Value Poisoning (Oversized Note / Invalid Status) | `/accessRequests/u1` | `update` setting `note` > 300 chars or `status: "bypassed"` | `PERMISSION_DENIED` |
| 12 | Terminal Status Tampering | `/projects/p1/deployments/d1` | `update` changing deployment `status` from `"failed"` to `"success"` | `PERMISSION_DENIED` |
