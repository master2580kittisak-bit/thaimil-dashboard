/** รุ่นของหน้าเว็บที่กำลังเปิดอยู่ (ฝังตอน build) */
declare const __APP_VERSION__: string;
declare const __APP_COMMIT__: string;
export const APP_COMMIT = __APP_COMMIT__;

export function VersionBadge({ className = "" }: { className?: string }) {
  return (
    <p className={`font-mono text-[10px] text-mute/70 ${className}`}>
      v{__APP_VERSION__} ({__APP_COMMIT__})
    </p>
  );
}
