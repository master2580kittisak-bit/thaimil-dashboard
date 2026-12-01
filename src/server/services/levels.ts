/** กฎเรื่องลำดับบทบาท ใช้ร่วมกันทั้งเซิร์ฟเวอร์และหน้าเว็บ (ห้าม import อะไรในไฟล์นี้) */

/** สร้างหน่วยงานใหม่ได้: เจ้าของเว็บ หรือบทบาทลำดับนี้ขึ้นไป (ผู้บัญชาการสูงสุด = 800) */
export const UNIT_CREATE_LEVEL = 800;

/** ปรับยศในกลุ่ม Roblox: เจ้าของเว็บ หรือมีสิทธิ์ group.rank ที่ลำดับนี้ขึ้นไป */
export const GROUP_RANK_LEVEL = 800;

/** บอร์ดบริหารขึ้นไป: ปลดล็อกสังกัดให้ใครก็ได้ */
export const TEAM_ANY_LEVEL = 900;

/** ผู้บัญชาการสูงสุดขึ้นไป: ปลดล็อก/ล็อกสังกัดของตัวเองได้ */
export const TEAM_SELF_LEVEL = 800;

export const canCreateUnit = (who: { isOwner: boolean; level: number }) => who.isOwner || who.level >= UNIT_CREATE_LEVEL;

export const UNIT_CREATE_DENIED = `สร้างหน่วยงานใหม่ได้เฉพาะเจ้าของเว็บ หรือบทบาทลำดับ ${UNIT_CREATE_LEVEL} ขึ้นไป (ผู้บัญชาการสูงสุดขึ้นไป)`;
