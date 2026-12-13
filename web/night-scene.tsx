import { useEffect, useRef } from "react";

// A restrained monochrome interpretation of the supplied Pixel Night by the Sea reference.
export function NightScene() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const motion = matchMedia("(prefers-reduced-motion: reduce)");
    let frame = 0,
      visible = false,
      previous = 0,
      tick = 0;
    const rect = (
      x: number,
      y: number,
      w: number,
      h: number,
      color: string,
    ) => {
      ctx.fillStyle = color;
      ctx.fillRect(Math.floor(x), Math.floor(y), w, h);
    };
    function draw(time: number) {
      rect(0, 0, 960, 260, "#08090a");
      for (let i = 0; i < 72; i++)
        rect(
          (i * 137 + 23) % 960,
          (i * 31 + 11) % 133,
          1,
          1,
          i % 4 ? "#36383a" : "#8c8f91",
        );
      rect(720, 38, 13, 13, "#babdbd");
      rect(723, 35, 7, 19, "#babdbd");
      for (let x = 0; x < 960; x += 2) {
        const height = 8 + Math.sin(x / 55) * 5 + Math.sin(x / 20) * 2;
        rect(x, 151 - height, 2, height, "#17191b");
      }
      rect(0, 151, 960, 45, "#101214");
      for (let i = 0; i < 100; i++) {
        const x = (i * 139 + Math.sin(time / 45 + i) * 4) % 960;
        rect(
          x,
          154 + ((i * 17) % 39),
          2 + (i % 7),
          1,
          i % 6 ? "#1d2022" : "#4c4f50",
        );
      }
      rect(0, 197, 960, 63, "#141617");
      rect(0, 197, 960, 2, "#434647");
      rect(0, 229, 960, 17, "#08090a");
      for (let x = 0; x < 960; x += 42) rect(x, 237, 17, 1, "#3b3e40");
      rect(600, 174, 76, 39, "#202325");
      for (let i = 0; i < 20; i++)
        rect(594 + i * 2, 173 - i, 88 - i * 4, 1, "#313436");
      rect(594, 174, 88, 2, "#6c7072");
      rect(652, 151, 7, 17, "#35383a");
      rect(650, 150, 11, 2, "#707476");
      rect(631, 193, 12, 20, "#090a0b");
      for (const x of [609, 651]) {
        rect(x, 184, 15, 13, "#a4a7a6");
        rect(x + 7, 184, 1, 13, "#303334");
        rect(x, 190, 15, 1, "#303334");
      }
      for (const x of [548, 706, 736]) {
        for (let i = 0; i < 14; i++)
          rect(x - i, 173 + i * 2, i * 2 + 1, 2, "#252a2b");
        rect(x - 1, 199, 3, 9, "#3c4041");
      }
      rect(480, 177, 2, 52, "#515657");
      rect(474, 175, 14, 2, "#777c7d");
      rect(477, 178, 8, 4, "#b6bab9");
    }
    function animate(now: number) {
      if (!visible || motion.matches || document.hidden) {
        frame = 0;
        return;
      }
      if (now - previous >= 100) {
        draw(tick++);
        previous = now;
      }
      frame = requestAnimationFrame(animate);
    }
    function update() {
      cancelAnimationFrame(frame);
      frame = 0;
      draw(tick);
      if (visible && !motion.matches && !document.hidden)
        frame = requestAnimationFrame(animate);
    }
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      update();
    });
    observer.observe(canvas);
    motion.addEventListener("change", update);
    document.addEventListener("visibilitychange", update);
    draw(0);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      motion.removeEventListener("change", update);
      document.removeEventListener("visibilitychange", update);
    };
  }, []);
  return (
    <canvas
      ref={ref}
      width="960"
      height="260"
      className="nightScene"
      role="img"
      aria-label="A quiet pixel art seaside at night, with a lit house beneath the stars."
    />
  );
}
