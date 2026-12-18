import Lenis from "lenis";

// One place to tune the page's motion. CSS consumes these values as custom properties.
export const MOTION = {
  revealMs: 1000,
  staggerMs: 120,
  ease: "cubic-bezier(0.16, 1, 0.3, 1)",
  scrollLerp: 0.08,
  autoCycleMs: 4000,
  navThreshold: 40,
  parallax: 0.16,
  mobileParallax: 0.045,
} as const;

let workflowLockedUntil = 0;
export function markWorkflowInteraction() {
  workflowLockedUntil = performance.now() + 6500;
}

function setTokens() {
  document.documentElement.style.setProperty("--motion-reveal", `${MOTION.revealMs}ms`);
  document.documentElement.style.setProperty("--motion-stagger", `${MOTION.staggerMs}ms`);
  document.documentElement.style.setProperty("--motion-ease", MOTION.ease);
}

function reduced() {
  return matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function revealSections(root: ParentNode) {
  const sections = [...root.querySelectorAll<HTMLElement>(".reveal")];
  if (reduced() || !("IntersectionObserver" in window)) {
    sections.forEach((section) => section.classList.add("is-visible"));
    return () => {};
  }
  const observer = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      entry.target.classList.add("is-visible");
      observer.unobserve(entry.target);
    }
  }, { rootMargin: "0px 0px -5% 0px", threshold: 0.08 });
  sections.forEach((section) => observer.observe(section));
  return () => observer.disconnect();
}

function addAtmosphere(landing: HTMLElement) {
  const progress = document.createElement("div");
  progress.className = "scrollProgress";
  progress.setAttribute("aria-hidden", "true");
  const grain = document.createElement("div");
  grain.className = "filmGrain";
  grain.setAttribute("aria-hidden", "true");
  landing.append(progress, grain);
  return { progress, dispose: () => { progress.remove(); grain.remove(); } };
}

function addMagnetism(landing: HTMLElement) {
  if (reduced() || !matchMedia("(hover: hover) and (pointer: fine)").matches) return () => {};
  const cleanups: Array<() => void> = [];
  for (const link of landing.querySelectorAll<HTMLElement>(".circleLink")) {
    const circle = link.querySelector<HTMLElement>(".circleArrow");
    if (!circle) continue;
    const move = (event: PointerEvent) => {
      const bounds = circle.getBoundingClientRect();
      const x = Math.max(-7, Math.min(7, (event.clientX - bounds.left - bounds.width / 2) * 0.2));
      const y = Math.max(-7, Math.min(7, (event.clientY - bounds.top - bounds.height / 2) * 0.2));
      circle.style.setProperty("--magnet-x", `${x}px`);
      circle.style.setProperty("--magnet-y", `${y}px`);
    };
    const reset = () => {
      circle.style.removeProperty("--magnet-x");
      circle.style.removeProperty("--magnet-y");
    };
    link.addEventListener("pointermove", move);
    link.addEventListener("pointerleave", reset);
    cleanups.push(() => { link.removeEventListener("pointermove", move); link.removeEventListener("pointerleave", reset); });
  }
  return () => cleanups.forEach((cleanup) => cleanup());
}

export function initLandingMotion(onWorkflowActive: (index: number) => void) {
  const landing = document.querySelector<HTMLElement>(".landing");
  const header = landing?.querySelector<HTMLElement>("header");
  if (!landing || !header) return () => {};
  const root = landing;
  const nav = header;
  setTokens();
  const stopReveals = revealSections(landing);
  const atmosphere = addAtmosphere(landing);
  const stopMagnet = addMagnetism(landing);
  const heroArt = landing.querySelector<HTMLElement>(".heroArt");
  const night = landing.querySelector<HTMLElement>(".nightSection");
  const workflow = landing.querySelector<HTMLElement>("#workflow");
  const rows = [...landing.querySelectorAll<HTMLElement>(".workflowSteps button")];
  const motionQuery = matchMedia("(prefers-reduced-motion: reduce)");
  const mobileQuery = matchMedia("(max-width: 800px)");
  let lenis: Lenis | undefined;
  if (!reduced() && !matchMedia("(pointer: coarse)").matches)
    lenis = new Lenis({ lerp: MOTION.scrollLerp, autoRaf: true, anchors: true, smoothWheel: true });
  let scheduled = false, lastY = scrollY, lastStep = -1;
  function update() {
    scheduled = false;
    const y = scrollY;
    const max = Math.max(1, document.documentElement.scrollHeight - innerHeight);
    atmosphere.progress.style.transform = `scaleX(${Math.min(1, y / max)})`;
    nav.classList.toggle("is-scrolled", y > MOTION.navThreshold);
    if (y < 140 || y < lastY - 3) nav.classList.remove("nav-hidden");
    else if (y > lastY + 5 && y > 320) nav.classList.add("nav-hidden");
    lastY = y;
    if (!motionQuery.matches && heroArt) {
      const distance = Math.min(y, root.querySelector<HTMLElement>(".cinema")?.offsetHeight ?? 900);
      heroArt.style.transform = `translate3d(0, ${distance * (mobileQuery.matches ? MOTION.mobileParallax : MOTION.parallax)}px, 0)`;
    }
    if (workflow && performance.now() > workflowLockedUntil && !motionQuery.matches) {
      const rect = workflow.getBoundingClientRect();
      if (rect.top < innerHeight * 0.66 && rect.bottom > innerHeight * 0.45) {
        const focus = innerHeight * 0.48;
        const nearest = rows.reduce((best, row, index) => {
          const r = row.getBoundingClientRect();
          const delta = Math.abs((r.top + r.bottom) / 2 - focus);
          return delta < best.delta ? { index, delta } : best;
        }, { index: 0, delta: Infinity }).index;
        if (nearest !== lastStep) { lastStep = nearest; onWorkflowActive(nearest); }
      }
    }
    if (night) {
      const rect = night.getBoundingClientRect();
      const progress = Math.max(0, Math.min(1, (innerHeight - rect.top) / (innerHeight + rect.height)));
      night.style.setProperty("--scene-progress", progress.toFixed(3));
      night.dataset.sceneProgress = progress.toFixed(3);
    }
  }
  function onScroll() {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(update);
  }
  function onMotionChange() {
    if (motionQuery.matches) {
      lenis?.destroy(); lenis = undefined;
      heroArt?.style.removeProperty("transform");
      root.querySelectorAll(".reveal").forEach((section) => section.classList.add("is-visible"));
    } else if (!lenis && !matchMedia("(pointer: coarse)").matches)
      lenis = new Lenis({ lerp: MOTION.scrollLerp, autoRaf: true, anchors: true, smoothWheel: true });
    onScroll();
  }
  window.addEventListener("scroll", onScroll, { passive: true });
  window.addEventListener("resize", onScroll, { passive: true });
  motionQuery.addEventListener("change", onMotionChange);
  document.documentElement.classList.add("motion-ready");
  update();
  return () => {
    window.removeEventListener("scroll", onScroll);
    window.removeEventListener("resize", onScroll);
    motionQuery.removeEventListener("change", onMotionChange);
    lenis?.destroy(); stopReveals(); stopMagnet(); atmosphere.dispose();
    document.documentElement.classList.remove("motion-ready");
  };
}

export function initAuthMotion() {
  setTokens();
  const form = document.querySelector<HTMLElement>(".auth form");
  if (!form) return () => {};
  form.classList.add("auth-animated");
  return () => form.classList.remove("auth-animated");
}

export function initWorkspaceMotion() {
  setTokens();
  document.documentElement.classList.add('workspace-motion');
  return () => document.documentElement.classList.remove('workspace-motion');
}
