# Notification delivery

## Event creation

The FastAPI notification worker scans up to 18 active students per minute using a PostgreSQL cursor. It reads real account, profile, recommendation and roadmap events, materializes fresh personalized learning and completion events, and creates education and deadline events with the existing verified source and audience checks. Students can receive updates while they are offline. The worker uses stored records to decide eligibility.

The outbox uses the same student and event identifiers as the existing inbox. Unique constraints prevent duplicate events and duplicate delivery channels. Existing read markers and the archive stay authoritative. Recent recorded learning notifications remain visible while the course is still available. Education notices and reminders use current verification, published dates and audience eligibility. Deadline reminders use the student's saved timezone, and deadlines are checked again before each delivery.

Workers check the outbox every 15 seconds. PostgreSQL claims eligible rows using a short `FOR UPDATE SKIP LOCKED` transaction. The provider request runs after that database transaction releases its locks. A processing lease and attempt log allow retries after transient failures and worker restarts. Retry delay grows from 30 seconds and respects bounded provider backoff hints. Automatic retries are limited to five attempts inside the event's first 24 hours. An active administrator can retry an eligible exhausted transient failure once during that window. Approved education and learning sources, recipient consent, destination identity and active account status are checked before a queued delivery is attempted.

## Channels

| Channel | Activation | What the delivery status means |
| --- | --- | --- |
| In-app | Enabled in the FastAPI worker. Students filter categories in notification preferences. | Delivered means the event is stored for an eligible student. Read requires the existing student read marker. |
| Email | Set `APP_SITE_URL` to the HTTPS site origin, `NOTIFICATION_RESEND_API_KEY` to an authorized API key, and `NOTIFICATION_EMAIL_FROM` to an address on a verified sender domain. A student must opt in while signed in with the matching verified email. | A successful send API response is sent. A signed `email.delivered` receipt confirms delivery to the recipient's mail server. Open tracking is outside this integration. |
| Browser push | Install the optional backend requirements from `backend/requirements-notification-push.txt`. Set `NOTIFICATION_VAPID_PRIVATE_KEY` to the unpadded base64url encoding of the raw 32-byte P-256 private key and `NOTIFICATION_VAPID_SUBJECT` to the operator's `mailto:` address or HTTPS origin. The browser must support push from a service worker over HTTPS and grant permission. | A successful push-gateway HTTP response is sent. Browser receipt or display is unconfirmed. |

Configure the optional Resend webhook at `POST /notification-webhooks/resend` with the secret in `NOTIFICATION_RESEND_WEBHOOK_SECRET`. Select delivered, failed, bounced, suppressed and complained events. The API verifies the original body and signature timestamp before applying a receipt. Without a configured webhook, email remains sent after provider acceptance. Provider acceptance, permanent failure and each attempt are visible to administrators. A spam complaint revokes matching email consent.

This integration uses a stable Resend idempotency key throughout its 24-hour window. Browser push uses a stable queue topic and notification identifier to reduce duplicates. Push may still be displayed twice after an ambiguous transport failure. Push tries allowed HTTPS gateways for Chromium's FCM endpoint and Mozilla's push endpoint, with redirects disabled. The encrypted push message contains a generic update and a link to the inbox. Only one active browser subscription is kept per student account. Subscribing another device replaces it. Permission denial leaves the in-app channel available and creates no push subscription. Email consent and subscriptions remain off unless the student takes an explicit action. Unsubscribing blocks queued requests at their next attempt. A provider may still complete a request already in flight.

- [Resend idempotency](https://resend.com/changelog/idempotency-keys)
- [Resend webhook event meanings](https://resend.com/docs/webhooks/event-types)
- [Svix raw webhook signature verification](https://docs.svix.com/receiving/verifying-payloads/how-manual)
- [MDN Push API and service worker flow](https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Offline_and_background_operation)
- [Optional pywebpush package](https://pypi.org/project/pywebpush/2.5.0/)

## Deployment and checks

Apply `database/migrations/20261204_notification_delivery.sql` after the Education Updates schema. The existing EC2 FastAPI startup also applies the additive tables and consent fields. Serverless deployments apply the migration externally and need a separate durable worker process to perform scans and delivery. The in-app inbox remains readable without either optional external provider. Mobile push requires a future application integration.

The dashboard API is `GET /admin/notification-delivery`. Attempt history is at `GET /admin/notification-delivery/{delivery_id}/attempts` and eligible manual retries use `POST /admin/notification-delivery/{delivery_id}/retry`. Student channel settings use `GET` and `PUT /student-updates/notification-channels` and `PUT` or `DELETE /student-updates/notification-channels/push`. Only signed-in active students can change their own channel settings. Only active administrators can inspect or retry deliveries. The admin list omits email addresses, subscription URLs, secret keys and raw provider response bodies.

Run the synthetic safety and delivery tests from `backend` with `python -B -m unittest discover -s tests -p test_notification_delivery.py`. These use a disposable SQLite database, simulated tokens and HTTPX fixture providers. Before enabling a configured provider in production, verify the sender approval, webhook signature event handling, browser permission behaviour and delivery semantics with an authorized test student.
