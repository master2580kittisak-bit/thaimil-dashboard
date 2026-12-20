import { ActionError } from "./errors.js";

export interface RobloxUser {
  id: string;
  name: string;
  displayName: string;
}
export interface PlayerState {
  trainingDone: boolean;
  unlockedTeams: string[];
}

export interface RobloxApi {
  findUser(username: string): Promise<RobloxUser | null>;
  /** ข้อความช่อง About ของโปรไฟล์ */
  getAbout(userId: string): Promise<string>;
  /** อ่าน PlayerData ของแมพ (ยังไม่มีข้อมูล = ยังไม่ฝึก) */
  readPlayerState(userId: string): Promise<PlayerState>;
  /** แก้เฉพาะ PlayerData.UnlockedTeams[team] ช่องอื่นคงเดิม */
  setTeam(userId: string, team: string, unlocked: boolean): Promise<void>;
  /** แจ้งเซิร์ฟเวอร์เกมที่เปิดอยู่ผ่านหัวข้อ TeamUnlock */
  publishTeam(userId: string, team: string, unlocked: boolean): Promise<void>;
}

interface Entry {
  value?: unknown;
  etag?: string;
  users?: string[];
  attributes?: Record<string, unknown>;
}

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

export function parsePlayerState(value: unknown): PlayerState {
  const data = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  const teams = data.UnlockedTeams;
  return {
    trainingDone: data.BasicTrainingDone === true,
    // ตารางว่างจาก Luau อาจกลายเป็น [] แทน {}
    unlockedTeams:
      teams && typeof teams === "object" && !Array.isArray(teams)
        ? Object.entries(teams).filter(([, on]) => on === true).map(([name]) => name)
        : [],
  };
}

export function robloxApi(apiKey: string, universeId: string): RobloxApi {
  async function request(url: string, init: RequestInit = {}): Promise<Response> {
    let res: Response;
    try {
      res = await fetch(url, { ...init, signal: AbortSignal.timeout(10_000) });
    } catch {
      throw new ActionError(502, "ติดต่อ Roblox ไม่ได้ ลองใหม่อีกครั้ง");
    }
    if (res.status === 429) throw new ActionError(503, "Roblox จำกัดจำนวนคำขอ รอสักครู่แล้วลองใหม่");
    return res;
  }

  // ข้อความ error ใส่เฉพาะรหัสสถานะ ไม่ใส่ header หรือ key
  const fail = (what: string, status: number) => {
    console.error(`Roblox ${what}: HTTP ${status}`);
    return new ActionError(502, `Roblox ตอบกลับผิดพลาด (${what} ${status})`);
  };

  const universe = `https://apis.roblox.com/cloud/v2/universes/${universeId}`;
  const entries = `${universe}/data-stores/PlayerData/entries`;

  async function cloud(url: string, init: RequestInit = {}): Promise<Response> {
    if (!apiKey) throw new ActionError(503, "ยังไม่ได้ตั้งค่า ROBLOX_API_KEY");
    const res = await request(url, { ...init, headers: { "x-api-key": apiKey, "content-type": "application/json" } });
    if (res.status === 401 || res.status === 403)
      throw new ActionError(502, "API Key ของ Roblox ใช้ไม่ได้หรือสิทธิ์ไม่พอ กรุณาแจ้งผู้ดูแล");
    return res;
  }

  async function getEntry(userId: string): Promise<Entry | null> {
    const res = await cloud(`${entries}/${encodeURIComponent(userId)}`);
    if (res.status === 404) return null;
    if (!res.ok) throw fail("อ่านข้อมูลแมพ", res.status);
    return (await res.json()) as Entry;
  }

  return {
    async setTeam(userId, team, unlocked) {
      // ลองใหม่ได้ถ้าเกมเซฟแทรกระหว่างอ่านกับเขียน (etag ไม่ตรง)
      for (let attempt = 0; attempt < 3; attempt++) {
        const entry = await getEntry(userId);
        if (!entry) {
          if (!unlocked) return;
          // ใช้ create (ไม่ใช่ update): ถ้ามีข้อมูลอยู่แล้วจะไม่ถูกทับ
          const res = await cloud(`${entries}?id=${encodeURIComponent(userId)}`, {
            method: "POST",
            body: JSON.stringify({ value: { UnlockedTeams: { [team]: true } } }),
          });
          if (res.ok) return;
          if (res.status === 409 || res.status === 400) continue;
          throw fail("สร้างข้อมูลแมพ", res.status);
        }

        const value = entry.value;
        // ข้อมูลรูปแบบแปลก หรือมีตัวเลข inf/nan ที่ JSON เขียนกลับไม่ได้: ไม่แตะ
        if (!isObject(value) || JSON.stringify(value).includes('"t":"numeric"'))
          throw new ActionError(502, "ข้อมูลผู้เล่นในแมพมีรูปแบบที่แก้อย่างปลอดภัยไม่ได้");
        const teams: Record<string, unknown> = isObject(value.UnlockedTeams) ? { ...value.UnlockedTeams } : {};
        if ((teams[team] === true) === unlocked) return;
        if (unlocked) teams[team] = true;
        else delete teams[team];

        // update แทนที่ทั้งก้อน: ต้องส่ง users/attributes เดิมกลับไปด้วย ไม่งั้นถูกล้าง
        const res = await cloud(`${entries}/${encodeURIComponent(userId)}`, {
          method: "PATCH",
          body: JSON.stringify({
            value: { ...value, UnlockedTeams: teams },
            etag: entry.etag,
            users: entry.users,
            attributes: entry.attributes,
          }),
        });
        if (res.ok) return;
        if (res.status !== 409 && res.status !== 412) throw fail("เขียนข้อมูลแมพ", res.status);
      }
      throw new ActionError(502, "ข้อมูลผู้เล่นเปลี่ยนระหว่างเขียน จะลองใหม่");
    },

    async publishTeam(userId, team, unlocked) {
      const res = await cloud(`${universe}:publishMessage`, {
        method: "POST",
        body: JSON.stringify({ topic: "TeamUnlock", message: JSON.stringify({ userId: Number(userId), team, unlocked }) }),
      });
      if (!res.ok) throw fail("ส่งข้อความเข้าแมพ", res.status);
    },

    async findUser(username) {
      const res = await request("https://users.roblox.com/v1/usernames/users", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ usernames: [username], excludeBannedUsers: true }),
      });
      if (!res.ok) throw fail("ค้นหาผู้ใช้", res.status);
      const user = ((await res.json()) as { data: { id: number; name: string; displayName: string }[] }).data[0];
      return user ? { id: String(user.id), name: user.name, displayName: user.displayName } : null;
    },

    async getAbout(userId) {
      // ธ.ค. 2569: users.roblox.com เลิกส่ง description แล้ว ต้องอ่าน about ผ่าน Open Cloud (ใช้ key)
      const id = encodeURIComponent(userId);
      if (apiKey) {
        const res = await cloud(`https://apis.roblox.com/cloud/v2/users/${id}`);
        if (!res.ok) throw fail("อ่านโปรไฟล์", res.status);
        return ((await res.json()) as { about?: string }).about ?? "";
      }
      const res = await request(`https://users.roblox.com/v1/users/${id}`);
      if (!res.ok) throw fail("อ่านโปรไฟล์", res.status);
      return ((await res.json()) as { description?: string }).description ?? "";
    },

    async readPlayerState(userId) {
      const entry = await getEntry(userId);
      // 404 อาจแปลว่า universe ผิดได้ด้วย จึงบันทึกไว้ให้ตรวจ
      if (!entry) console.warn(`Roblox PlayerData: ไม่พบข้อมูลของผู้เล่น ${userId} ใน universe ${universeId}`);
      return parsePlayerState(entry?.value);
    },
  };
}
