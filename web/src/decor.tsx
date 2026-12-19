/** ชิ้นส่วนตกแต่งโปรไฟล์: ใช้ทั้งหน้าโปรไฟล์ตัวเอง หน้าตั้งค่า และทำเนียบ */
import type { ReactNode } from "react";
import type { Effect, Frame, ImageKind } from "../../src/server/services/profileOptions";
import { cx } from "./components";

export const FRAME_LABELS: Record<Frame, string> = { none: "ไม่มี", gold: "ทองคำ", emerald: "มรกต", crimson: "โลหิต", aurora: "แสงเหนือ" };
export const EFFECT_LABELS: Record<Effect, string> = { none: "ไม่มี", glow: "แสงขอบ", particles: "ละอองแสง", scanline: "เส้นสแกน" };

export const imageUrl = (userId: number, kind: ImageKind, version: number) => `/api/images/${userId}/${kind}?v=${version}`;

export const Framed = ({ frame, children }: { frame: Frame; children: ReactNode }) =>
  frame === "none" ? <>{children}</> : <span className={cx("frame", `frame-${frame}`)}>{children}</span>;

export const Effects = ({ effect }: { effect: Effect }) => (effect === "none" ? null : <span className={cx("fx", `fx-${effect}`)} aria-hidden />);

/** รูปปกที่อาจไม่มี: ไม่มีรูปจะแสดงพื้นสีเขียวแทน */
export const Banner = ({ src, className }: { src?: string; className: string }) =>
  src ? <img src={src} alt="" className={cx("w-full object-cover", className)} /> : <div className={cx("radar w-full", className)} aria-hidden />;
