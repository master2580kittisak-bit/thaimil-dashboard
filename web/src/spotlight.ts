/** แสงตามเมาส์บนกล่อง .card: ตั้งค่าตำแหน่งให้ CSS วาดเอง (ไม่มีผลบนจอสัมผัส) */
export function installSpotlight() {
  if (!matchMedia("(hover: hover)").matches) return;
  let frame = 0;
  let last: PointerEvent | null = null;
  const apply = () => {
    frame = 0;
    const card = (last?.target as Element | null)?.closest?.<HTMLElement>(".card");
    if (!card || !last) return;
    const r = card.getBoundingClientRect();
    card.style.setProperty("--mx", `${last.clientX - r.left}px`);
    card.style.setProperty("--my", `${last.clientY - r.top}px`);
  };
  const move = (e: PointerEvent) => {
    last = e;
    if (!frame) frame = requestAnimationFrame(apply);
  };
  addEventListener("pointermove", move, { passive: true });
  return () => {
    removeEventListener("pointermove", move);
    cancelAnimationFrame(frame);
  };
}
