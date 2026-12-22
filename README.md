# ทหารสยาม | RTA: ระบบสมาชิกและหลังบ้าน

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
5. Select Operations: Read Entry, Create Entry, Update Entry
   (`universe-datastores.objects:read`, `:create`, `:update`) ไม่ต้องให้ Delete
6. เพิ่ม API System อีกตัว: messaging-service เลือกเกมเดียวกัน สิทธิ์ Publish (`universe-messaging-service:publish`)
7. Security: ใช้ในเครื่องไม่ต้องจำกัด IP, ไม่ต้องตั้งวันหมดอายุ
8. กด Save & Generate key แล้ววางใน `.env` ที่ `ROBLOX_API_KEY=` (ห้ามส่งให้ใคร)

Roblox ปิดคีย์ที่ไม่ได้ใช้หรือแก้ไขเกิน 60 วันอัตโนมัติ

## บอทส่ง Log เข้า Discord
1. https://discord.com/developers/applications เลือกแอปเดิม > เมนู Bot > Reset Token แล้ววางใน `DISCORD_BOT_TOKEN`
2. ไม่ต้องเปิด Privileged Gateway Intents
3. เมนู OAuth2 > URL Generator: scope `bot` และ `applications.commands`, permissions `View Channels` และ `Send Messages` แล้วเปิดลิงก์เพื่อเชิญบอทเข้าเซิร์ฟเวอร์
4. ถ้าห้อง Log เป็นห้องส่วนตัว เพิ่มบอทเข้าห้องนั้นด้วย
5. คลิกขวาห้อง > Copy Channel ID (ต้องเปิด Developer Mode) แล้ววางใน `DISCORD_LOG_CHANNEL_ID`

## ตรวจว่าอยู่ในเซิร์ฟเวอร์ Discord
ใส่ `DISCORD_GUILD_ID` (คลิกขวาชื่อเซิร์ฟเวอร์ > Copy Server ID) แล้วรีสตาร์ต
ตรวจตอนล็อกอิน (ขอ scope `guilds.members.read`) มีผลกับการเปิดใช้งานอัตโนมัติเท่านั้น
ไม่ระงับคนที่ใช้งานได้อยู่แล้ว และทีมงานยังกดเปิดใช้งานเองได้

## บทบาทจำกัดสังกัด
มอบบทบาทแล้วเลือกสังกัด: ผู้ได้รับจะดูหน้าสมาชิกได้ และใช้สิทธิ์ปลดล็อก/ล็อกได้เฉพาะสังกัดนั้น สิทธิ์อื่นในบทบาทไม่มีผล

## คำสั่งบอท
`/เช็ก` `/ปลดล็อก` `/ล็อก` `/ประวัติ` ใช้บัญชีและสิทธิ์เดียวกับเว็บ (ผู้สั่งต้องเคยล็อกอินเว็บ) คำตอบเห็นเฉพาะคนสั่ง

- รับผ่าน `/api/discord/interactions` (ตรวจลายเซ็นด้วย `DISCORD_PUBLIC_KEY`) ลงทะเบียนด้วย `npm run register-commands`
- ต้องเชิญบอทด้วย scope `bot` และ `applications.commands`
- ตั้ง `DISCORD_GUILD_ID` แล้วคำสั่งขึ้นทันทีและใช้ได้เฉพาะเซิร์ฟเวอร์นั้น (ไม่ตั้ง = ลงแบบ global อาจรอสักพัก)
- อย่ารันเว็บในเครื่องค้างไว้พร้อมกับเว็บจริง สองฐานข้อมูลจะเขียนทับกันในแมพ

## ประกาศ ศูนย์ข้อมูล และทำเนียบ
- ประกาศและศูนย์ข้อมูล: ทุกคนที่ล็อกอินอ่านได้ ผู้มีสิทธิ์ "โพสต์/แก้ไข/ปักหมุดประกาศ" เขียนได้ (ประเภท "สาระ" ไปอยู่ในศูนย์ข้อมูล)
- ทำเนียบกำลังพล: เฉพาะสมาชิกที่ใช้งานได้ดูได้ และแสดงเฉพาะสมาชิกที่ใช้งานได้
- ข้อมูลกรมในเว็บอยู่ที่ `web/src/teamInfo.ts` คัดมาจาก `TeamSelect.Config` ในแมพ

## แต่งโปรไฟล์และความเคลื่อนไหว
- รูปเก็บใน PostgreSQL: อัปได้ไม่เกิน 5 MB ระบบย่อ แปลงเป็น WebP และตัดข้อมูลแฝง (เก็บไม่เกิน 350 KB ต่อรูป สูงสุด 3 รูปต่อคน)
- เฉพาะสมาชิกที่เปิดใช้งานแล้วแต่งได้ ทีมงานที่มีสิทธิ์ลบรูปหรือซ่อนรูปโปรไฟล์ได้จากหน้าสมาชิก
- ความเคลื่อนไหว: เข้า/ออกระบบ, คำสั่งบอท, การแต่งโปรไฟล์, ตรวจสถานะแมพ เก็บ 90 วัน ไม่เก็บ IP
  (ประวัติการสั่งงานในหลังบ้านเก็บถาวรตามเดิม)

## ศูนย์บัญชาการกรม
- **สังกัดหลัก** คนละ 1 กรม กำหนดจากหน้ากรมหรือหน้าสมาชิก (แยกจากการปลดล็อกในเกม)
- **ผู้บัญชาการสูงสุด** (ลำดับ 800) มีคนเดียว สิทธิ์ครอบคลุมทุกกรม
- **เจ้ากรม** (ลำดับ 500) กรมละคน มอบจากหน้าสมาชิกโดยเลือกกรมก่อน สิทธิ์ที่มีผลเฉพาะกรมตัวเอง:
  ปลดล็อก/ล็อก, ประกาศกรม, กำหนดสังกัดหลัก, เลื่อนยศ (เฉพาะกำลังพลในกรม และต่ำกว่ายศตัวเอง)
- ปรับสิทธิ์ทั้งสองตำแหน่งได้ในหน้าบทบาท
- ตรากรมอัปโหลดบนเว็บ (สิทธิ์ "ตั้งค่าระบบ") เพราะ asset ในแมพเป็นแบบส่วนตัว

## ตั้งหน่วยใหม่
เฉพาะเจ้าของเว็บหรือบทบาทลำดับ 800 ขึ้นไป (`UNIT_CREATE_LEVEL`) สร้างคำขอได้ (ค้างได้คนละ 1) ผู้มีสิทธิ์อนุมัติ (อนุมัติของตัวเองไม่ได้) แล้วระบบจะ
อัปตราขึ้น Roblox (Assets API ในนามเจ้าของ API Key) เขียน `GLOBAL_CUSTOM_TEAMS` และส่ง `CustomTeams`
สคริปต์ `TeamSelect.CustomTeams` ในแมพกรองข้อความแล้วสร้างทีมให้ (สูงสุด 13 หน่วย)

## ควบคุมเกม (เฉพาะเจ้าของเว็บ)
คำสั่งแบบ !menu / !g ส่งผ่าน `WEBCMD_<id>` + หัวข้อ `WebCommand` ให้ `Server.WebControl` ในแมพ
การแบนใช้ Open Cloud User Restrictions โดยตรง

## ยศในกลุ่ม Roblox
- ยศบนเว็บดึงจากบทบาทของกลุ่ม `ROBLOX_GROUP_ID` ที่ชื่อขึ้นต้น `[OR-..]` / `[OF-..]` (บทบาทอื่นไม่ถูกแตะ)
- ปุ่ม "รีเฟรชยศจากกลุ่ม" อยู่ในหน้าบทบาท และอัปเดตเองเมื่อสมาชิกกดตรวจสถานะ
- ปรับยศ: เจ้าของเว็บ หรือสิทธิ์ `group.rank` ที่ลำดับ 800+ (ใช้ assignRole/unassignRole)
- ใช้สองคีย์: `ROBLOX_API_KEY` (บัญชีเจ้าของแมพ) กับแมพเท่านั้น และ `ROBLOX_GROUP_API_KEY` (บัญชีที่จัดการกลุ่ม) กับ Group API; ไม่ใส่ตัวหลังจะใช้ตัวแรกแทน
- คีย์กลุ่มต้องมี `group:read` `group:write` และบัญชีเจ้าของคีย์ต้องมีสิทธิ์จัดการยศที่ต่ำกว่า

## ตรวจระบบ (เฉพาะเจ้าของเว็บ)
หน้า "ควบคุมเกม" > แท็บ "ตรวจระบบ" > เริ่มตรวจ: อ่าน/ปรับยศกลุ่ม, สิทธิ์และลำดับ role ของบอท, การเชื่อมเกม
- ไม่แก้ยศใคร ข้อปรับยศจะขึ้น "ผ่าน" เมื่อคีย์มี `group:write` และเคยปรับยศจริงจากเว็บสำเร็จแล้ว
- บอทต้องมี View Channels, Send Messages, Embed Links, Manage Nicknames, Manage Roles (ไม่ต้องเป็น Administrator)
  ถ้าขาด หน้าตรวจระบบจะมีลิงก์ให้สิทธิ์ และ role ของบอทต้องอยู่เหนือ role ยศ
- role ยศใน Discord จับคู่กับยศในกลุ่มด้วย**ชื่อไทย** ไม่ใช้รหัส OR/OF เพราะสองที่ใช้รหัสไม่ตรงกัน

## เกมเรียกเว็บ
`Server.WebLink` ในแมพส่งข้อมูลมาที่ `POST /api/game-link/events` และ `Server.WebLinkServer` ตอบ ping จากเว็บ (หัวข้อ `WebLink`)
1. สุ่มกุญแจ: `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"` (ห้ามส่งให้ใคร)
2. Vercel > Environment Variables (Production): `GAME_LINK_SECRET` = กุญแจนี้ แล้ว Redeploy
3. Creator Dashboard > ชีวิตทหารไทย > Secrets > Create Secret: ชื่อ `WebLinkKey`, ค่า = กุญแจเดียวกัน,
   โดเมน = โดเมนของเว็บเท่านั้น (ตรงกับ `HOST` ใน `Server.WebLink`) ห้ามใช้ `*`
4. เปิด Allow HTTP Requests, เผยแพร่แมพ แล้วเปิดเซิร์ฟเวอร์ใหม่ (เปลี่ยนโดเมนเว็บต้องแก้ `HOST` และโดเมนของ Secret ด้วย)

- ยืนยันตัวด้วย `Authorization: Bearer <กุญแจ>` ผ่าน HTTPS ไม่ใช่ลายเซ็น HMAC เพราะสคริปต์อ่านค่า Secret ของ Roblox ไม่ได้
- ตรวจเลขเกม ไม่รับข้อมูลที่เวลาต่างเกิน 5 นาที และ id เดิมนับครั้งเดียว เก็บ 2 วัน
- สคริปต์ฝั่งเซิร์ฟเวอร์ทุกตัวในแมพเรียกใช้ Secret ได้ จึงต้องไม่มีสคริปต์ที่ไม่น่าเชื่อถือในแมพ
- ใน Studio ไม่ส่งข้อมูลเข้าเว็บจริง

## บันทึกในเกม (สังหาร จับกุม เข้า-ออก)
- สคริปต์ `ServerScriptService.Server.GameFeed` ในแมพส่งชุด `feed` ทุก 4 วินาที และรายชื่อคนออนไลน์ทุก 60 วินาที ผ่าน WebLink
- สังหาร: อ่านค่า `creator` ในตัวผู้ตาย / จับกุม: ฟัง RemoteEvent ของเครื่องมือ "กุญแจมือ" (ไม่แก้สคริปต์เดิม)
- หน้าเว็บ ข่าวสาร > บันทึกในเกม อัปเดตเองทุก 10 วินาที เก็บ 60 วัน
- ห้อง Discord: เจ้าของกด "สร้างห้องใน Discord" ในหน้านั้น บอทต้องมีสิทธิ์ **Manage Channels** ห้องที่ได้ทุกคนอ่านได้ แต่พิมพ์ไม่ได้

## สแกนหน้าเข้าสู่ระบบ (Passkey)
- เพิ่มอุปกรณ์ในหน้าโปรไฟล์ แล้วกด "สแกนหน้าเข้าสู่ระบบ" ที่หน้า Login (Face ID, Windows Hello, ลายนิ้วมือ)
- ใช้ WebAuthn ผ่าน `@simplewebauthn` เว็บเก็บแค่กุญแจสาธารณะ ไม่ได้รับรูปหน้า ผูกกับโดเมนใน `BASE_URL`

## เวอร์ชันเว็บ
มุมล่างของหน้าเว็บและ `/healthz` บอก `version` (จาก package.json) กับ `commit` ที่ deploy อยู่

## คะแนนและเลื่อนยศ
- ลำดับ 500+ (เจ้ากรมนับด้วย) ให้คะแนนและหักความประพฤติคนที่ลำดับต่ำกว่า
- ครบเกณฑ์ (ตั้งต้น 120 ต่อขั้น ถึง OR-9) เลื่อนยศในกลุ่ม Roblox ทันที ได้ยศใหม่แล้วนับคะแนนใหม่
- ความประพฤติเต็ม 100 ต่อเดือน ต่ำกว่า 50 หยุดเลื่อนอัตโนมัติ
- แจ้งเตือนเข้าห้อง `DISCORD_RANK_CHANNEL_ID` (บอทต้องส่งข้อความและแนบไฟล์ได้)

## งานที่มอบหมาย
- สั่งงาน: บทบาทครูฝึก หรือลำดับ 500+ (เจ้ากรมนับด้วย) มอบได้เฉพาะคนที่ใช้งานอยู่และลำดับต่ำกว่า
- ผู้รับ: ทุกคน / เลือกคน / ตามสังกัดหลัก / ตามยศ และยกเว้นรายชื่อได้ รายชื่อถูกกำหนดตอนสั่ง
- ส่งงาน: ข้อความ + รูปไม่เกิน 3 รูป (เก็บในฐานข้อมูล ย่อเหลือไม่เกิน 250 KB ต่อรูป) ส่งหลังกำหนดได้แต่ติดป้าย "ส่งช้า"
- ตรวจงาน: 500+ เท่านั้น ตรวจของตัวเองไม่ได้ อนุมัติแล้วคะแนนเข้าสมุดคะแนนครั้งเดียวและเลื่อนยศตามเกณฑ์
- ยกเลิกงาน: ผู้สั่ง หรือ 800+ คะแนนที่อนุมัติไปแล้วยังอยู่
- แจ้งเตือนเมื่อสั่งงานและอนุมัติเข้าห้อง `DISCORD_RANK_CHANNEL_ID` ส่งไม่ได้ก็ไม่กระทบการทำงาน

## สิทธิ์ API Key ทั้งหมด
- universe-datastores: Read, Create, Update
- messaging-service: Publish
- assets: Read, Write
- universe.user-restriction: Read, Write

## การซิงก์สังกัด
กดจากเว็บ -> เขียน `PlayerData.UnlockedTeams` -> ส่ง `TeamUnlock` -> ตรวจซ้ำที่ 1 นาที, 10 นาที, 1 ชม., 6 ชม., 24 ชม.
ระหว่าง 24 ชม. นั้นค่าจากเว็บเป็นหลัก ถ้าในแมพต่างออกไปจะถูกเขียนกลับ
รายชื่อสังกัดอยู่ที่ `src/server/services/teams.ts` ต้องตรงกับ `TeamSelect.Config` ในแมพ

## รันในเครื่อง
    copy .env.example .env      (แล้วใส่ค่า 3 ตัว: DISCORD_CLIENT_ID, DISCORD_CLIENT_SECRET, OWNER_DISCORD_ID)
    npm install
    npm run dev:server          (หน้าต่างที่ 1)
    npm run dev:web             (หน้าต่างที่ 2)  แล้วเปิด http://localhost:5173

## ตรวจสอบ
    npm run typecheck
    npm test

## ขึ้น Vercel + Neon
1. Vercel > Add New > Project > เลือก repo (Framework Preset: Other ค่าอื่นอ่านจาก `vercel.json`)
2. Storage / Marketplace > Neon > สร้างฐานข้อมูลภูมิภาค Singapore แล้ว Connect กับโปรเจกต์ (ได้ `DATABASE_URL` อัตโนมัติ)
3. Settings > Environment Variables (Production):
   `BASE_URL`, `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET`, `DISCORD_PUBLIC_KEY`, `DISCORD_BOT_TOKEN`,
   `DISCORD_LOG_CHANNEL_ID`, `DISCORD_GUILD_ID`, `OWNER_DISCORD_ID`, `ROBLOX_API_KEY`, `ROBLOX_UNIVERSE_ID`,
   `CRON_SECRET`, `NODEJS_HELPERS=0`
4. Redeploy แล้วที่ Discord Developer Portal:
   - OAuth2 > Redirects: `https://<โดเมน>/auth/discord/callback`
   - General Information > Interactions Endpoint URL: `https://<โดเมน>/api/discord/interactions`
5. ในเครื่อง: `npm run register-commands` (ครั้งเดียว)

### งานเบื้องหลังบน Vercel
คำสั่งยิงเข้าแมพทันที งานค้าง/ตรวจซ้ำจะขยับเมื่อมีคนใช้เว็บ และ Cron วันละครั้ง
ถ้าต้องการให้ตรวจถี่ขึ้น ใช้บริการ cron ภายนอกเรียก `GET /api/cron` พร้อมหัว `Authorization: Bearer <CRON_SECRET>`
ทุก 15 นาที (ถี่กว่านั้นฐานข้อมูล Neon ฟรีอาจไม่ได้พักและใช้โควตาหมด)

คำสั่งบอทรับผ่าน HTTP จึงใช้ได้เฉพาะเว็บที่ออนไลน์สาธารณะ ไม่ใช่ localhost

## การฝึกและประกาศใน Discord (เฟส 3)
1. คลิกขวาห้องประกาศฝึกใน Discord > Copy Channel ID แล้วตั้ง `DISCORD_TRAINING_CHANNEL_ID` (บน Vercel: Settings > Environment Variables แล้ว Redeploy)
2. ให้บอทมีสิทธิ์ View Channel, Send Messages, Embed Links ในห้องนั้น
3. ต้องตั้ง `DISCORD_BOT_TOKEN`, `DISCORD_PUBLIC_KEY` และ Discord Developer Portal > General Information > Interactions Endpoint URL = `https://<โดเมน>/api/discord/interactions` (ใช้กับปุ่มสมัคร/ถอนตัว ไม่ต้อง register คำสั่งใหม่)
4. เจ้าของเว็บเปิด "ตรวจระบบ" ข้อ "ห้องประกาศฝึกใน Discord" ต้องผ่าน
5. ไม่ตั้งห้อง = ใช้การฝึกบนเว็บได้ครบ แค่ไม่มีข้อความใน Discord
