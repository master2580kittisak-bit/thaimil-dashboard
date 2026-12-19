/** Open Cloud ส่วนที่ใช้สร้างหน่วยและควบคุมเกม (ข้อมูลผู้เล่น/สังกัดอยู่ใน roblox.ts) */
import { ActionError } from "./errors.js";

export interface Restriction {
  userId: string;
  active: boolean;
  startTime?: string;
  /** เช่น "86400s" ไม่มี = ถาวร */
  duration?: string;
  displayReason?: string;
  privateReason?: string;
}

export interface UploadResult {
  done: boolean;
  operation: string;
  assetId?: string;
  error?: string;
}

export interface OpenCloud {
  readEntry(key: string): Promise<unknown>;
  writeEntry(key: string, value: unknown): Promise<void>;
  publish(topic: string, message: object): Promise<void>;
  /** userId ของบัญชีเจ้าของ API Key */
  keyOwner(): Promise<string>;
  uploadImage(name: string, png: Buffer): Promise<UploadResult>;
  checkUpload(operation: string): Promise<UploadResult>;
  getRestriction(userId: string): Promise<Restriction>;
  setRestriction(userId: string, r: { active: boolean; duration?: string; displayReason: string; privateReason: string; excludeAltAccounts: boolean }): Promise<void>;
  listRestrictions(): Promise<Restriction[]>;
}

export function openCloud(apiKey: string, universeId: string): OpenCloud {
  const universe = `https://apis.roblox.com/cloud/v2/universes/${universeId}`;
  const entry = (key: string) => `${universe}/data-stores/PlayerData/entries/${encodeURIComponent(key)}`;
  let owner = "";

  // ข้อความผิดพลาดมีแค่ชื่องานและรหัสสถานะ ไม่ใส่ key หรือ header
  async function call(what: string, url: string, init: RequestInit = {}, ok: number[] = []): Promise<Response> {
    if (!apiKey) throw new ActionError(503, "ยังไม่ได้ตั้งค่า ROBLOX_API_KEY");
    let res: Response;
    try {
      res = await fetch(url, { ...init, headers: { "x-api-key": apiKey, ...init.headers }, signal: AbortSignal.timeout(20_000) });
    } catch {
      throw new ActionError(502, `ติดต่อ Roblox ไม่ได้ (${what})`);
    }
    if (res.ok || ok.includes(res.status)) return res;
    console.error(`Roblox ${what}: HTTP ${res.status}`);
    if (res.status === 401 || res.status === 403) throw new ActionError(502, `API Key ไม่มีสิทธิ์ "${what}" กรุณาตรวจสิทธิ์ของคีย์`);
    if (res.status === 429) throw new ActionError(503, "Roblox จำกัดจำนวนคำขอ รอสักครู่แล้วลองใหม่");
    throw new ActionError(502, `Roblox ตอบกลับผิดพลาด (${what} ${res.status})`);
  }
  const json = { "content-type": "application/json" };

  const upload = (op: any): UploadResult => ({
    done: !!op.done,
    operation: String(op.path ?? "").replace(/^operations\//, ""),
    assetId: op.response?.assetId ? String(op.response.assetId) : undefined,
    error: op.error?.message ?? (op.response?.moderationResult?.moderationState === "Rejected" ? "Roblox ไม่อนุมัติรูปนี้" : undefined),
  });

  const restriction = (r: any): Restriction => ({
    userId: String(r.user ?? r.path ?? "").split("/").pop()!,
    active: !!r.gameJoinRestriction?.active,
    startTime: r.gameJoinRestriction?.startTime,
    duration: r.gameJoinRestriction?.duration,
    displayReason: r.gameJoinRestriction?.displayReason,
    privateReason: r.gameJoinRestriction?.privateReason,
  });

  async function keyOwner() {
    if (owner) return owner;
    if (!apiKey) throw new ActionError(503, "ยังไม่ได้ตั้งค่า ROBLOX_API_KEY");
    const res = await fetch("https://apis.roblox.com/api-keys/v1/introspect", {
      method: "POST",
      headers: json,
      body: JSON.stringify({ apiKey }),
      signal: AbortSignal.timeout(10_000),
    }).catch(() => null);
    const id = res?.ok ? ((await res.json()) as { authorizedUserId?: number }).authorizedUserId : undefined;
    if (!id) throw new ActionError(502, "ตรวจเจ้าของ API Key ไม่สำเร็จ");
    return (owner = String(id));
  }

  return {
    keyOwner,
    async readEntry(key) {
      const res = await call("อ่าน DataStore", entry(key), {}, [404]);
      return res.status === 404 ? null : ((await res.json()) as { value?: unknown }).value;
    },
    async writeEntry(key, value) {
      await call("เขียน DataStore", `${entry(key)}?allowMissing=true`, { method: "PATCH", headers: json, body: JSON.stringify({ value }) });
    },
    async publish(topic, message) {
      await call("ส่งข้อความเข้าเกม", `${universe}:publishMessage`, {
        method: "POST",
        headers: json,
        body: JSON.stringify({ topic, message: JSON.stringify(message) }),
      });
    },
    async uploadImage(name, png) {
      const form = new FormData();
      form.append(
        "request",
        JSON.stringify({
          assetType: "Image",
          displayName: name.slice(0, 50),
          description: "ตราหน่วย ทหารสยาม | RTA",
          creationContext: { creator: { userId: await keyOwner() } },
        }),
      );
      form.append("fileContent", new Blob([new Uint8Array(png)], { type: "image/png" }), "emblem.png");
      const res = await call("อัปโหลดรูป (assets)", "https://apis.roblox.com/assets/v1/assets", { method: "POST", body: form });
      return upload(await res.json());
    },
    async checkUpload(operation) {
      const res = await call("ตรวจการอัปโหลด (assets)", `https://apis.roblox.com/assets/v1/operations/${encodeURIComponent(operation)}`);
      return upload({ path: operation, ...((await res.json()) as object) });
    },
    async getRestriction(userId) {
      const res = await call("อ่านการแบน", `${universe}/user-restrictions/${encodeURIComponent(userId)}`, {}, [404]);
      return res.status === 404 ? { userId, active: false } : { ...restriction(await res.json()), userId };
    },
    async setRestriction(userId, r) {
      await call("แบน/ปลดแบน", `${universe}/user-restrictions/${encodeURIComponent(userId)}?updateMask=gameJoinRestriction`, {
        method: "PATCH",
        headers: json,
        body: JSON.stringify({ gameJoinRestriction: r }),
      });
    },
    async listRestrictions() {
      const out: Restriction[] = [];
      let pageToken = "";
      for (let page = 0; page < 5; page++) {
        const res = await call("อ่านรายชื่อแบน", `${universe}/user-restrictions?maxPageSize=100${pageToken && `&pageToken=${encodeURIComponent(pageToken)}`}`);
        const body = (await res.json()) as { userRestrictions?: unknown[]; nextPageToken?: string };
        out.push(...(body.userRestrictions ?? []).map(restriction));
        pageToken = body.nextPageToken ?? "";
        if (!pageToken) break;
      }
      return out.filter((r) => r.active);
    },
  };
}
