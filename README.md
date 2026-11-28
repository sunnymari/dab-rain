# Social Butterfly

A personal planner for Substack, LinkedIn, YouTube videos and Community posts, Instagram, Threads, Discord, TikTok, and X. Draft titles and captions, attach a photo or video, batch import a CSV, and track delivery per platform.

## Start locally

Use Node.js 22 or newer.

```bash
npm ci
npm run dev
```

Open the local URL printed in the terminal. The planner works immediately. It saves posts and attachments in this browser and provides copy, download, and open-platform actions for manual posting. A calendar time is a planning date until you schedule on the platform or enable automatic publishing. CSV export backs up text and dates. Save your original media separately.

For a batch, download the template from **Import CSV**. Use fields `title`, `caption`, `platforms`, `scheduled_at`, and `pillar`. Put a vertical bar between platform names. Leave the date empty for a draft. Use ISO timestamps with an offset such as `2026-12-04T10:00:00-08:00` when the time zone matters.

## Optional private cloud workspace

1. In your Supabase project, run [schema.sql](supabase/schema.sql) in SQL Editor. Create or invite your one account in Authentication.
2. Copy [.env.example](.env.example) to `.env.local` for local testing. Fill in the public project URL and publishable key, the server-only service-role key, and the account’s Auth user UID. Set the values in your hosting environment before building a hosted copy. Add your app origin to Supabase’s permitted redirect URLs.
3. Open **Accounts**, then sign in with the email link or one-time code. The single-owner check gates the cloud queue and private media. Browser and cloud queues are separate. Export the local CSV and import it after sign-in if you need to move drafts.
4. To run the queue while the app is closed, generate a random cron secret of at least 32 characters. Put it in your app’s `SOCIAL_BUTTERFLY_CRON_SECRET` and Supabase Vault under `social_butterfly_cron_secret`. Add the HTTPS application origin to Vault as `social_butterfly_url`. Enable Supabase Cron and run [cron.sql](supabase/cron.sql). The job calls the protected endpoint once a minute.
5. Schedule a **Dry run** and refresh the queue after it is due. Look for **Dry run complete** on each destination before configuring live publishing.

The Next.js app can run on Vercel. The cron example uses [Supabase Cron](https://supabase.com/docs/guides/cron) because [Vercel Hobby Cron](https://vercel.com/docs/schedules/cron-jobs/usage-and-pricing) only runs once a day. Supabase and hosting usage are subject to their plan limits.

## Publishing destinations

| Platform | Workflow |
| --- | --- |
| Substack | Open your publication in Substack, paste the title and article, and [schedule in its web editor](https://support.substack.com/hc/en-us/articles/360037870412-How-do-I-schedule-an-article-to-publish-for-a-future-date-on-Substack). |
| LinkedIn | Manual for any post. Optional text publishing to a member profile using a user OAuth token with [`w_member_social`](https://learn.microsoft.com/en-us/linkedin/consumer/integrations/self-serve/share-on-linkedin), the author’s person URN, and a [supported Posts API version](https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/posts-api). |
| YouTube | Manual uploads and [native scheduling](https://support.google.com/youtube/answer/1270709) in YouTube Studio. Optional uploads up to 25 MB using a Google OAuth client and refresh token authorized for [`youtube.upload`](https://developers.google.com/youtube/data/reference/rest/v3/videos/insert). Set the video visibility in the composer. Private is the default. |
| YouTube Community | Batch drafts and track delivery using `youtube-community` in CSV. [Schedule in YouTube](https://support.google.com/youtube/answer/7124474) and mark the delivery **Scheduled on platform** in the queue. Google's [Posts API](https://developers.google.com/youtube/data/reference/rest/v3/posts/insert) is a limited pilot. |
| Instagram | Manual for any post. Optional JPEG/Reel publishing for a professional account using an Instagram Login user token with [content-publishing permission](https://developers.facebook.com/documentation/instagram-platform/content-publishing), the account ID, and a supported API version. |
| Threads | Manual for any post. Optional publishing for text-only posts up to 500 characters. Set `THREADS_ACCESS_TOKEN` to a Threads user access token with [publishing permissions](https://developers.facebook.com/documentation/threads/posts) `threads_basic` and `threads_content_publish`. |
| Discord | Optional automatic text and link announcements up to 2,000 characters to one text channel. Create an [incoming webhook](https://support.discord.com/hc/en-us/articles/228383668-Intro-to-Webhooks) in **Server Settings → Integrations** and save its URL as the server secret `DISCORD_WEBHOOK_URL`. Automatic sends suppress mention pings. Use Discord directly for attachments. |
| TikTok | Manual handoff to TikTok Studio. TikTok’s [Direct Post guidelines](https://developers.tiktok.com/docs/en/content-sharing-guidelines) exclude private tools for managing your own accounts. |
| X | Manual by default. Optional text publishing requires an authorized user token, `SOCIAL_BUTTERFLY_ENABLE_AUTO_POST=true`, and `SOCIAL_BUTTERFLY_ALLOW_PAID_X=true`. X [charges per API write](https://docs.x.com/x-api/getting-started/pricing). |

Store only your own authorized OAuth tokens in server environment settings. Provider credentials are provisioned through their developer apps. YouTube refreshes its access token using the configured refresh token. Replace expiring LinkedIn, Instagram, Threads, and X access tokens in your host’s settings.

After credentials are configured, enable `SOCIAL_BUTTERFLY_ENABLE_AUTO_POST` and explicitly pick **Auto-publish** on each post you want to send automatically. Unsupported content stays in manual mode. Delivery records track confirmed successes and safe retries. When the platform does not confirm a send, check your account before posting again.

## Connect a TikTok profile

Enable [TikTok Login Kit for Web](https://developers.tiktok.com/docs/en/login-kit-web) on your TikTok developer app and register the exact HTTPS callback `https://your-app.example/api/tiktok/callback`. Set `TIKTOK_CLIENT_KEY`, `TIKTOK_CLIENT_SECRET`, and `TIKTOK_REDIRECT_URI` in the host. Generate `TIKTOK_CONNECTION_KEY` with `openssl rand -base64 32` and keep it in the host’s secret settings. Run the current schema if you previously initialized the database.

Sign in to your cloud workspace and select **Accounts**, then **Connect TikTok**. Grant the basic profile permission in TikTok. Social Butterfly stores the connection tokens encrypted and can revoke them from **Accounts**. The queue still hands off TikTok video publishing to TikTok Studio.

## Checks

```bash
npm test
npm run build
```
