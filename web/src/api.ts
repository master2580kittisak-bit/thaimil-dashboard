import type { Block, Effect, Frame, ImageKind } from "../../src/server/services/profileOptions";

export interface Role { id: number; key: string | null; name: string; level: number; color: string; permissions?: string[]; teamScope?: string }
export interface Member { id: number; discordId: string | null; name: string; avatar: string | null; status: "pending" | "active" | "suspended"; rank: string | null; rankId?: number | null; inGuild?: boolean | null; primaryTeam?: string | null; avatarHidden?: boolean; rankFromGroup?: boolean; images?: ProfileLook["images"]; roles: Role[]; robloxName?: string | null; trainingDone?: boolean | null; unlockedTeams?: string[]; teamJobs?: { team: string; unlocked: boolean; status: "pending" | "synced" | "failed"; error: string | null }[] }
export interface Me {
  trainer: { view: boolean; staff: boolean; assign: boolean; editSteps: boolean; override: boolean; zone: boolean };
  user: Omit<Member, "roles"> & { createdAt: string };
  roles: (Role & { teamScope: string })[];
  permissions: string[];
  level: number;
  isOwner: boolean;
  scoped: Record<string, string[]>;
  scopedLevel: Record<string, number>;
  guildRequired: boolean;
  roblox: { robloxId: string; username: string; displayName: string; trainingDone: boolean; unlockedTeams: string[]; syncedAt: string | null; hasPassword: boolean } | null;
  pendingLink: { username: string; robloxId: string; code: string; expiresAt: string } | null;
  history: Log[];
  profile: ProfileLook;
  /** ชื่อหลักสูตรถ้ากำลังเป็นนักเรียนเตรียมฝึก */
  student: string | null;
  customTeams: { id: number; name: string; en: string; description: string; color: string }[];
}
export interface ProfileLook {
  frame: Frame;
  effect: Effect;
  layout: Block[];
  images: Partial<Record<ImageKind, number>>;
}
export interface Log { id: number | string; source: string; action: string; detail: Record<string, string>; createdAt: string; actor: string | null; target: string | null }

export class ApiError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

export async function api<T = { ok: true }>(path: string, method = "GET", body?: unknown): Promise<T> {
  const res = await fetch(path, {
    method,
    headers: body ? { "content-type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, data.error ?? `ผิดพลาด (${res.status})`);
  return data as T;
}

export interface Announcement {
  id: number;
  title: string;
  body: string;
  category: "news" | "event" | "knowledge";
  pinned: boolean;
  eventAt: string | null;
  createdAt: string;
  updatedAt: string;
  author: string | null;
  team: string | null;
}
export interface RosterEntry extends ProfileLook {
  primaryTeam: string | null;
  student: string | null;
  id: number;
  name: string;
  avatarUrl: string | null;
  rank: string | null;
  rankOrder: number;
  rankTier: "general" | "field" | "officer" | "nco" | "private";
  robloxName: string | null;
  robloxId: string | null;
  trainingDone: boolean | null;
  unlockedTeams: string[];
  roles: Role[];
}
