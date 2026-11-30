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
}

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

  return {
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
      const res = await request(`https://users.roblox.com/v1/users/${encodeURIComponent(userId)}`);
      if (!res.ok) throw fail("อ่านโปรไฟล์", res.status);
      return ((await res.json()) as { description?: string }).description ?? "";
    },

    async readPlayerState(userId) {
      if (!apiKey) throw new ActionError(503, "ยังไม่ได้ตั้งค่า ROBLOX_API_KEY");
      const res = await request(
        `https://apis.roblox.com/cloud/v2/universes/${universeId}/data-stores/PlayerData/entries/${encodeURIComponent(userId)}`,
        { headers: { "x-api-key": apiKey } },
      );
      if (res.status === 404) {
        // 404 อาจแปลว่า universe ผิดได้ด้วย จึงบันทึกไว้ให้ตรวจ
        console.warn(`Roblox PlayerData: ไม่พบข้อมูลของผู้เล่น ${userId} ใน universe ${universeId}`);
        return parsePlayerState(null);
      }
      if (res.status === 401 || res.status === 403)
        throw new ActionError(502, "API Key ของ Roblox ใช้ไม่ได้หรือสิทธิ์ไม่พอ กรุณาแจ้งผู้ดูแล");
      if (!res.ok) throw fail("อ่านข้อมูลแมพ", res.status);
      return parsePlayerState(((await res.json()) as { value?: unknown }).value);
    },
  };
}
