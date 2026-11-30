// โหลดโค้ดเซิร์ฟเวอร์ทั้งหมดแบบที่ Vercel โหลด (ปิด require(esm)) เพื่อจับ ERR_REQUIRE_ESM ก่อน deploy
// รันด้วย: npm run check:vercel (ต้อง build ก่อน)
process.env.VERCEL = "1";
const { default: handler } = await import("../api/index.js");
if (typeof handler !== "function") throw new Error("api/index.js ไม่ได้ export handler");
console.log("Vercel entry โหลดได้");
