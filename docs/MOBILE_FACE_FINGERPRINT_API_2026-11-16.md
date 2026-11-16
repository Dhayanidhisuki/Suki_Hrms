# Mobile app — face + fingerprint setup and punch (API guide)

2026-11-16. For the mobile team. Use these APIs; never read or write the
`FaceEnrollment`, `EmployeeFaceSample` or `FingerprintEnrollment` tables
directly. Face photos are encrypted by the server, and the approval rules (HR
"allow once") live in the server code.

**Rules**
- Face photos can be set up on the web **or** the mobile app — same data,
  either one is used to check punches from both.
- Fingerprint is set up on the mobile app only (it stays on the phone).
- A punch needs **face OR fingerprint**. Location is always required.
- Both are in use as soon as they are set up; HR checks them afterwards.
- After the first setup, a change needs HR to "Allow once" (open 7 days).

## Sign-in

`POST /api/auth/login` → session cookie `hrms-token`. Send it back as a
cookie, or as `Authorization: Bearer <token>`.

## Setup screen (face + fingerprint together)

`GET /api/ess/punch-setup` → `{ face: FaceState, fingerprint: FingerprintState }`

- `face.status` / `fingerprint.status`: `none` | `active`
- `face.canUpload` / `fingerprint.canSetup`: `first` (may set up) |
  `allowed` (HR allowed a change, until `allowedUntil`) | `locked` (ask HR)
- `lastRejection.note`: HR rejected the last setup — show why.

### Face (5 photos)

| Step | Call |
|---|---|
| Consent | `POST /api/ess/face/consent` `{ "agree": true }` |
| Check each photo while taking it | `POST /api/ess/face/check` `{ "photo": "data:image/jpeg;base64,..." }` → `{ ok: true }` or `{ ok: false, message }` |
| Save | `POST /api/ess/face` `{ "photos": [{ "pose": "front", "photo": "data:..." }, …"left", "right", "up", "down"] }` → 422 with `problems[pose]` if a photo must be retaken |
| Ask HR to change | `POST /api/ess/face/request` `{ "note": "new glasses" }` |

### Fingerprint

1. Create a key pair in the secure keystore that **only unlocks after a
   fingerprint**:
   - Android: `KeyGenParameterSpec` with `PURPOSE_SIGN`, `EC` P-256 (`secp256r1`)
     + `SHA256`, `setUserAuthenticationRequired(true)`,
     `setInvalidatedByBiometricEnrollment(true)`; use it through `BiometricPrompt`
     with a `CryptoObject(Signature("SHA256withECDSA"))`.
   - iOS: Secure Enclave P-256 key with access control
     `.biometryCurrentSet` + `.privateKeyUsage`; sign with
     `.ecdsaSignatureMessageX962SHA256`.
   - RSA 2048+ (`SHA256withRSA`) also works.
2. `POST /api/ess/fingerprint`
   ```json
   { "agree": true, "deviceId": "<stable id of this install>", "deviceName": "Redmi Note 12",
     "platform": "android", "publicKey": "<base64>" }
   ```
   `publicKey`: Android `publicKey.encoded` (base64), iOS
   `SecKeyCopyExternalRepresentation` (base64 of the 65-byte point), or PEM.
   → 201 with the new `FingerprintState`; 409 if already set up and HR hasn't allowed a change.
3. Ask HR to change (new phone): `POST /api/ess/fingerprint/request` `{ "note": "new phone" }`
4. Stop using fingerprint: `DELETE /api/ess/fingerprint`

Keep `deviceId` stable for the install (store it with the key). A new phone
needs a new setup after HR allows a change.

## Punch in / out

`POST /api/ess/attendance/punch-in` and `POST /api/ess/attendance/punch-out`

**With face:**
```json
{ "latitude": 13.08, "longitude": 80.27, "photo": "data:image/jpeg;base64,..." }
```

**With fingerprint:**
1. `POST /api/ess/fingerprint/challenge` → `{ "challenge": "fp1....", "expiresAt": "...", "deviceId": "..." }`
2. Show the fingerprint prompt; sign the exact `challenge` string (UTF-8 bytes)
   with the keystore key. Base64 the signature (DER, or raw 64-byte r||s).
3. Within 2 minutes:
   ```json
   { "latitude": 13.08, "longitude": 80.27,
     "fingerprint": { "challenge": "fp1....", "signature": "<base64>", "deviceId": "<same deviceId>" } }
   ```

If both `fingerprint` and `photo` are sent, a valid fingerprint is used; if
the fingerprint fails, the photo is checked instead.

Response: `{ data: { inTime | outTime, verifiedBy: "face" | "fingerprint" } }`.
Errors: `{ error: "<message to show>" }` — 400 (missing location/photo),
403 (face or fingerprint check failed, outside the site), 409 (already punched).

## What HR sees

Workforce › Attendance › Face Enrollment, switch **Face photos | Fingerprint**:
To check / Requests / Enrolled. Daily Attendance shows a fingerprint punch as
"Verified by fingerprint on the registered phone — no photo".
