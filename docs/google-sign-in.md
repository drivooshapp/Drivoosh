# Google sign-in for Drivoosh

## Google Cloud and EAS

Configure the Google Auth Platform consent screen and branding, including Drivoosh's support address and policy links. While the project is in testing, add the accounts that will test the feature.

Create a distinct **Web application** OAuth client for Student and Tutor. Use the corresponding public client ID in each app's EAS environment as `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID`. Configure the same two values on the server as `GOOGLE_STUDENT_WEB_CLIENT_ID` and `GOOGLE_TUTOR_WEB_CLIENT_ID`. Use distinct client IDs so an ID token intended for one application cannot be used as the other application's credential.

For Android, create a Google OAuth Android client for each combination of application package and signing certificate used by the installed builds.

| App | Package |
| --- | --- |
| DrivooshStudent | `com.drivoosh.student` |
| DrivooshTutor | `com.drivoosh.tutor` |

Use the certificate SHA-1 from the installed test build's signing key, which is available with EAS Credentials. When Google Play App Signing distributes the build, use its app-signing SHA-1 from Play Console. The Android OAuth client IDs are registered in Google Cloud. The apps and server use the Web client IDs listed above as the audience.

For iOS, create an iOS OAuth client for each matching bundle ID and set its ID as `EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID` in the app's build environment. Expo config registers the reversed callback scheme. Review the applicable App Store login requirements before iOS submission.

No OAuth client secret or Firebase configuration is used by this implementation. A development or standalone build is required because the Google SDK includes native code.

## Database and server

On an isolated stage database, apply `npm run migrate` from `backend` before starting the updated server. Migration 003 adds a table keyed by Drivoosh user ID with a unique Google subject. The server startup check requires that table. Apply the same migration to production only after the stage flow passes, with the existing backup and approval process. The two server environment values enable verification for the corresponding apps. The mobile buttons appear on native platforms when the required public configuration is present.

Accounts already registered with a password continue to sign in as before. Linking from the authenticated profile requires the same email address and leaves the existing user and history intact. New Google-only accounts can be created for Gmail and managed Google Workspace addresses. Other addresses can be linked after registering and signing in with a password. Google-only accounts use the verified Google account to sign in and may use the existing email reset flow to establish a password. Account deletion removes the Google identity mapping in the same transaction as removal of profile data.

## Verification

Test on a freshly installed native build for each application. Verify cancellation, new registration with terms, profile setup, returning sign-in, wrong application, an existing password account before and after linking, and account deletion. The backend integration test uses a disposable PostgreSQL database on loopback and a mocked Google verifier. Set `DRIVOOSH_ISOLATED_TEST=1`, provision the usual test schema, apply migrations and run `node test/googleAuth.integration.mjs` from `backend`.

- [Expo Google authentication](https://docs.expo.dev/guides/google-authentication/)
- [Google server-side ID token verification](https://developers.google.com/identity/sign-in/web/backend-auth)
