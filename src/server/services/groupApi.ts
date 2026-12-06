/** Roblox Open Cloud v2: บทบาทและสมาชิกของกลุ่ม */
import { ActionError } from "./errors.js";

export interface GroupRole {
  id: string;
  name: string;
  rank: number;
}
export interface Membership {
  id: string;
  userId: string;
  roleIds: string[];
}
export interface GroupApi {
  listRoles(): Promise<GroupRole[]>;
  getMembership(userId: string): Promise<Membership | null>;
  listMemberships(): Promise<Membership[]>;
  assignRole(membershipId: string, roleId: string): Promise<void>;
  unassignRole(membershipId: string, roleId: string): Promise<void>;
}

const tail = (path: unknown) => String(path ?? "").split("/").pop()!;

function membership(m: any): Membership {
  // roles คือรายการครบทุกบทบาท (role บอกแค่ตัวสูงสุด)
  const roles: string[] = m.roles?.length ? m.roles : m.role ? [m.role] : [];
  return { id: tail(m.path), userId: tail(m.user), roleIds: roles.map(tail) };
}

export function groupApi(apiKey: string, groupId: string): GroupApi {
  const base = `https://apis.roblox.com/cloud/v2/groups/${groupId}`;

  async function call(what: string, url: string, init: RequestInit = {}): Promise<any> {
    if (!apiKey) throw new ActionError(503, "ยังไม่ได้ตั้งค่า ROBLOX_API_KEY");
    let res: Response;
    // 429: รอตามที่ Roblox บอก (สูงสุด 5 วินาที) แล้วลองใหม่ไม่เกิน 2 ครั้ง
    for (let attempt = 0; ; attempt++) {
      try {
        res = await fetch(url, {
          ...init,
          headers: { "x-api-key": apiKey, "content-type": "application/json" },
          signal: AbortSignal.timeout(15_000),
        });
      } catch {
        throw new ActionError(502, `ติดต่อ Roblox ไม่ได้ (${what})`);
      }
      if (res.status !== 429 || attempt >= 2) break;
      const wait = Number(res.headers.get("retry-after"));
      await new Promise((r) => setTimeout(r, Math.min(5000, Number.isFinite(wait) && wait > 0 ? wait * 1000 : 1000 * (attempt + 1))));
    }
    if (res.ok) return res.json().catch(() => ({}));
    console.error(`Roblox group ${what}: HTTP ${res.status}`);
    if (res.status === 401 || res.status === 403)
      throw new ActionError(
        502,
        `Roblox ไม่อนุญาต "${what}": ตรวจว่า API Key มีสิทธิ์ group และบัญชีเจ้าของคีย์มียศสูงกว่าพร้อมสิทธิ์จัดการยศในกลุ่ม`,
      );
    if (res.status === 429) throw new ActionError(503, "Roblox จำกัดจำนวนคำขอ รอสักครู่แล้วลองใหม่");
    throw new ActionError(502, `Roblox ตอบกลับผิดพลาด (${what} ${res.status})`);
  }

  async function pages<T>(what: string, url: string, field: string, map: (item: any) => T): Promise<T[]> {
    const out: T[] = [];
    let token = "";
    for (let page = 0; page < 50; page++) {
      const body = await call(what, `${url}${token && `&pageToken=${encodeURIComponent(token)}`}`);
      out.push(...(body[field] ?? []).map(map));
      token = body.nextPageToken ?? "";
      if (!token) return out;
    }
    throw new ActionError(502, "ข้อมูลกลุ่มมีมากเกินที่ระบบรองรับ");
  }

  const change = (verb: "assignRole" | "unassignRole", membershipId: string, roleId: string) =>
    call("ปรับยศ", `${base}/memberships/${encodeURIComponent(membershipId)}:${verb}`, {
      method: "POST",
      body: JSON.stringify({ role: `groups/${groupId}/roles/${roleId}` }),
    });

  return {
    listRoles: () =>
      pages("อ่านรายชื่อยศ", `${base}/roles?maxPageSize=20`, "groupRoles", (r) => ({
        id: String(r.id ?? tail(r.path)),
        name: String(r.displayName ?? ""),
        rank: Number(r.rank ?? 0),
      })),
    async getMembership(userId) {
      const filter = encodeURIComponent(`user == 'users/${userId}'`);
      const body = await call("อ่านสมาชิกกลุ่ม", `${base}/memberships?maxPageSize=10&filter=${filter}`);
      const found = body.groupMemberships?.[0];
      return found ? membership(found) : null;
    },
    listMemberships: () => pages("อ่านสมาชิกกลุ่ม", `${base}/memberships?maxPageSize=100`, "groupMemberships", membership),
    assignRole: async (id, role) => void (await change("assignRole", id, role)),
    unassignRole: async (id, role) => void (await change("unassignRole", id, role)),
  };
}
