# MaamulTech — Deploy Fly.io + Neon (Somali guide)

Domain-kii waa la iibsaday: **maamultech.com** ($3.80). Hadda app-ka ayaan
geynaynaa internet-ka si dugsigu u isticmaalo. Qiimaha: **$0 hadda**
(Fly.io $1 credit, kaar la'aan; 256MB = $2.19/bil — credit-ku wuxuu
socdaa ~2 toddobaad; kaar ayaa loo baahan yahay 2 toddobaad gudahood si
$5/bil free loo furo).

## Files-ka ZIP-kan
- `Dockerfile`, `fly.toml`, `.dockerignore` — geli folder-ka app-ka
  (`saafi-school-hub-postgresql`, isla folder-ka aad `npm run dev` ka
  ordid).
- `all-migrations-neon.sql` — 9-kii migration oo dhan hal file
  (schema → multi_school → hardening → advanced_features →
  student_subscriptions → phase7 → phase8 → phase13 → phase15_whatsapp).
- `FLY_DEPLOY.md` — hagahan.

## Tallaabo 1 — Neon (database cloud)
1. Tag **neon.tech** → Sign up (email + password, ama Google/GitHub).
2. **New Project**: magaca `maamultech`, region **EU Central (Frankfurt)**,
   Postgres default → Create.
3. Dashboard-ka project-ka: **Connect** → koobi **connection string**-ka
   (kan **Direct**, ee aan ahayn "Pooled"). Waa kan `DATABASE_URL`-ka.
   Ku keydi meel ammaan ah — ha ku dirin chat.

## Tallaabo 2 — Migrations (database-ka cusub)
1. Neon dashboard → **SQL Editor** → **New Query**.
2. Fur file-ka `all-migrations-neon.sql`, koobi dhammaan, ku dheji SQL
   Editor-ka → **Run**. Waa inuu ku dhammaystiraa khalad la'aan (hal mar
   kaliya la ordo).

## Tallaabo 3 — flyctl (PC-gaaga)
PowerShell fur (admin ma aha):
```powershell
powershell -Command "iwr https://fly.io/install.ps1 -useb | iex"
```
Kadib xir PowerShell, fur mid cusub, oo gal:
```
fly auth login
```
Browser ayaa furmaya — gal Fly.io account-kaaga (org "Personal").

## Tallaabo 4 — App + volume (terminal-ka folder-ka app-ka)
```bash
cd saafi-school-hub-postgresql
fly apps create maamultech
fly volumes create maamultech_uploads --size 1 --region fra -a maamultech
```
Haddii `maamultech` magac la qaatay yiraahdo, ii sheeg — magac kale ayaan
dooranaynaa (tusaale `maamultech-app`).

## Tallaabo 5 — Secrets (qiimaha ka soo qaad `.env`-kaaga local-ka)
```bash
fly secrets set DATABASE_URL="..." -a maamultech
fly secrets set DATABASE_SSL=true APP_URL=https://maamultech.fly.dev -a maamultech
fly secrets set RESEND_API_KEY="..." EMAIL_FROM="..." -a maamultech
```
`...` = qiimaha ka jira `.env`-kaaga (DATABASE_URL = kan Neon ee
Tallaabo 1). **Waligaa ha ku dirin chat qiimaha secrets-ka.**

## Tallaabo 6 — Deploy
```bash
fly deploy
```
Build-ku wuxuu ka dhacayaa Fly (5–10 daqiiqo). Marka uu dhammaado:
`https://maamultech.fly.dev` fur — login page ayaa soo baxaya.

## Tallaabo 7 — Hubi + super-admin
1. Is-diiwaangeli (signup) app-ka live-ka — school cusub waa auto-approve.
2. Terminal-ka:
```
fly ssh console -a maamultech -C "node scripts/admin.mjs make-super-admin abdalle4443@gmail.com"
```
Kadib `/admin` ayaad ka geli kartaa dugsiyada oo dhan.

## Tallaabo 8 — Domain-ka (maamultech.com)
```bash
fly certs add maamultech.com -a maamultech
```
Kadib Spaceship → maamultech.com → DNS → ku dar **CNAME** `@` →
`maamultech.fly.dev`. Marka DNS-ku faafo (saacado), beddel APP_URL:
```bash
fly secrets set APP_URL=https://maamultech.com -a maamultech
fly deploy
```

## Tallaabo 9 — WhatsApp webhook (kadib deploy-ga)
```bash
fly secrets set WHATSAPP_ACCESS_TOKEN="..." WHATSAPP_PHONE_NUMBER_ID="..." WHATSAPP_VERIFY_TOKEN="..." WHATSAPP_APP_SECRET="..." -a maamultech
```
Qiimaha: Meta for Developers → app "MaamulTech School Managment".
Callback URL: `https://maamultech.com/api/whatsapp/webhook`
Verify token: waa isku mid labada meelood (adigaa dooranaya).

## Xusuus
- Database-ka cusub waa **FAARUQ** — ardayda waxaa dib loogu soo
  dejinayaa CSV (sida localhost hore).
- Uploads (logo, sawirro) waxay ku jiraan volume-ka — redeploy ma tirtiro.
- Kaarka: 2 toddobaad gudahood ku dar kaar kale Fly.io (ama qof dibadda
  jooga ha bixiyo, EVC/Zaad ku celi) si $5/bil free loo furo; haddii kale
  $1 credit-ku wuu dhammaanayaa server-kuna wuu istaagayaa.
- Domain renewal: $10.68/sano (Nov 2027).
