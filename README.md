# ชีวิตทหารไทย: ระบบสมาชิกและหลังบ้าน

## ตั้งค่า Discord (https://discord.com/developers/applications)
1. New Application ตั้งชื่อ "ชีวิตทหารไทย"
2. เมนู OAuth2: คัดลอก Client ID และกด Reset Secret เพื่อรับ Client Secret
3. OAuth2 > Redirects เพิ่ม `http://localhost:5173/auth/discord/callback` แล้ว Save Changes
4. ในแอป Discord: Settings > Advanced > เปิด Developer Mode แล้วคลิกขวาชื่อตัวเอง > Copy User ID

## Roblox Open Cloud API Key
1. ล็อกอิน Roblox ด้วยบัญชี **Fem_2020** (เจ้าของเกม) แล้วเปิด https://create.roblox.com/dashboard/credentials?activeTab=ApiKeysTab
2. กด Create API Key ตั้งชื่อ `thaimil-dashboard`
3. Access Permissions > Select API System: Data Stores (universe-datastores)
4. จำกัดเฉพาะเกม ชีวิตทหารไทย (ถ้าให้ระบุชื่อ data store ใส่ `PlayerData`)
5. Select Operations: เฉพาะ Read Entry (`universe-datastores.objects:read`)
6. Security: ใช้ในเครื่องไม่ต้องจำกัด IP, ไม่ต้องตั้งวันหมดอายุ
7. กด Save & Generate key แล้ววางใน `.env` ที่ `ROBLOX_API_KEY=` (ห้ามส่งให้ใคร)

Roblox ปิดคีย์ที่ไม่ได้ใช้หรือแก้ไขเกิน 60 วันอัตโนมัติ
เฟส 3 ต้องเพิ่มสิทธิ์เขียน DataStore และส่ง MessagingService

## รันในเครื่อง
    copy .env.example .env      (แล้วใส่ค่า 3 ตัว: DISCORD_CLIENT_ID, DISCORD_CLIENT_SECRET, OWNER_DISCORD_ID)
    npm install
    npm run dev:server          (หน้าต่างที่ 1)
    npm run dev:web             (หน้าต่างที่ 2)  แล้วเปิด http://localhost:5173

## ตรวจสอบ
    npm run typecheck
    npm test

## ขึ้น Railway (ไม่ต้องใช้ GitHub)
    npx @railway/cli login
    npx @railway/cli init
    npx @railway/cli add --database postgres
    npx @railway/cli up

จากนั้นในหน้าเว็บ Railway ของ service แอป:
1. Settings > Networking > Generate Domain
2. Variables:
   - `NODE_ENV` = `production`
   - `BASE_URL` = `https://<โดเมนที่ได้>`
   - `DATABASE_URL` = `${{Postgres.DATABASE_URL}}`
   - `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET`, `OWNER_DISCORD_ID`
   - `ROBLOX_API_KEY`, `ROBLOX_UNIVERSE_ID`
3. Discord > OAuth2 > Redirects เพิ่ม `https://<โดเมน>/auth/discord/callback`
4. Deploy ใหม่ (`npx @railway/cli up`)
