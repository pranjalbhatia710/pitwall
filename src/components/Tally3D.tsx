"use client";

import { useEffect, useRef, useState } from "react";
import type { Mood } from "./Tally";

/**
 * Tally in 3D: a toon-shaded gumdrop with ink outlines and a crest that is a real 3-day bar chart.
 * The flat SVG Tally is rendered underneath by the server; this canvas fades in over it once WebGL is ready,
 * and never loads at all when the system asks for reduced motion or WebGL isn't available.
 */
export function Tally3D({ mood, crest, size = 120, cheer = false, children }: { mood: Mood; crest: [number, number, number]; size?: number; cheer?: boolean; children: React.ReactNode }) {
  const host = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const probe = document.createElement("canvas");
    if (!(probe.getContext("webgl2") || probe.getContext("webgl"))) return;

    let disposed = false;
    let cleanup = () => {};

    import("three").then((THREE) => {
      if (disposed) return;
      const INK = 0x1b1b1b;
      const SUN = 0xffd84d;
      const BAR = 0x2370cd;

      const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "low-power" });
      renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
      renderer.setSize(size, size);
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.domElement.style.width = `${size}px`;
      renderer.domElement.style.height = `${size}px`;
      renderer.domElement.setAttribute("aria-hidden", "true");
      el.appendChild(renderer.domElement);

      const scene = new THREE.Scene();
      const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 50);
      camera.position.set(0, 0.7, 7.4);
      camera.lookAt(0, 0.42, 0);

      // Three flat tones: the cartoon look.
      const ramp = new Uint8Array([90, 170, 255]);
      const gradient = new THREE.DataTexture(ramp, ramp.length, 1, THREE.RedFormat);
      gradient.minFilter = THREE.NearestFilter;
      gradient.magFilter = THREE.NearestFilter;
      gradient.needsUpdate = true;
      const toon = (color: number) => new THREE.MeshToonMaterial({ color, gradientMap: gradient });
      const ink = new THREE.MeshBasicMaterial({ color: INK });
      const outline = new THREE.MeshBasicMaterial({ color: INK, side: THREE.BackSide });

      scene.add(new THREE.AmbientLight(0xffffff, 1.6));
      const sun = new THREE.DirectionalLight(0xffffff, 2.2);
      sun.position.set(-2.5, 4, 5);
      scene.add(sun);

      const rig = new THREE.Group();
      scene.add(rig);
      const body = new THREE.Group();
      rig.add(body);

      // Gumdrop body: a lathe of a profile with straight sides and a round top.
      const pts: InstanceType<typeof THREE.Vector2>[] = [];
      pts.push(new THREE.Vector2(0, -0.9));
      pts.push(new THREE.Vector2(0.95, -0.9));
      pts.push(new THREE.Vector2(1.05, -0.8));
      pts.push(new THREE.Vector2(1.05, 0.25));
      for (let i = 1; i <= 12; i++) {
        const a = (i / 12) * (Math.PI / 2);
        pts.push(new THREE.Vector2(1.05 * Math.cos(a), 0.25 + 0.95 * Math.sin(a)));
      }
      const shellGeo = new THREE.LatheGeometry(pts, 48);
      const shell = new THREE.Mesh(shellGeo, toon(SUN));
      const shellLine = new THREE.Mesh(shellGeo, outline);
      shellLine.scale.setScalar(1.08);
      body.add(shell, shellLine);

      // Face sits on the front of the body.
      const face = new THREE.Group();
      face.position.set(0, 0.2, 1.02);
      body.add(face);
      const eyeGeo = new THREE.SphereGeometry(mood === "alert" ? 0.12 : 0.1, 20, 16);
      const eyes = new THREE.Group();
      for (const x of [-0.36, 0.36]) {
        const e = new THREE.Mesh(eyeGeo, ink);
        e.position.set(x, 0.12, 0);
        e.scale.z = 0.5;
        eyes.add(e);
      }
      face.add(eyes);
      if (mood === "rest") eyes.scale.y = 0.15;

      if (mood === "alert") {
        const o = new THREE.Mesh(new THREE.SphereGeometry(0.1, 16, 12), ink);
        o.scale.set(1, 1.2, 0.4);
        o.position.set(0, -0.28, 0);
        face.add(o);
        for (const x of [-0.36, 0.36]) {
          const brow = new THREE.Mesh(new THREE.TorusGeometry(0.13, 0.025, 8, 16, Math.PI * 0.7), ink);
          brow.rotation.z = Math.PI * 0.15;
          brow.position.set(x, 0.32, 0);
          face.add(brow);
        }
      } else {
        const wide = mood === "calm" ? 0.26 : 0.2;
        const smile = new THREE.Mesh(new THREE.TorusGeometry(wide, 0.035, 10, 24, Math.PI * 0.75), ink);
        smile.rotation.z = Math.PI + Math.PI * 0.125;
        smile.position.set(0, -0.1, 0);
        face.add(smile);
      }
      if (mood === "calm") {
        const cheekMat = new THREE.MeshBasicMaterial({ color: 0xf18a59, transparent: true, opacity: 0.45 });
        for (const x of [-0.62, 0.62]) {
          const c = new THREE.Mesh(new THREE.SphereGeometry(0.12, 16, 12), cheekMat);
          c.scale.set(1.2, 0.7, 0.3);
          c.position.set(x, -0.08, -0.05);
          face.add(c);
        }
      }

      // Crest: the last three days as little bars on top.
      const bars: InstanceType<typeof THREE.Mesh>[] = [];
      crest.forEach((h, i) => {
        const height = 0.12 + (h / 14) * 0.55;
        const g = new THREE.BoxGeometry(0.2, height, 0.2);
        g.translate(0, height / 2, 0);
        const bar = new THREE.Mesh(g, toon(i === 2 ? BAR : INK));
        const line = new THREE.Mesh(g, outline);
        line.scale.set(1.25, 1.06, 1.25);
        bar.add(line);
        bar.position.set((i - 1) * 0.32, 1.12, 0.05);
        bar.scale.y = 0.001;
        body.add(bar);
        bars.push(bar);
      });

      // Soft ground shadow keeps it planted.
      const shadow = new THREE.Mesh(new THREE.CircleGeometry(1.05, 32), new THREE.MeshBasicMaterial({ color: INK, transparent: true, opacity: 0.12 }));
      shadow.rotation.x = -Math.PI / 2;
      shadow.position.y = -0.92;
      rig.add(shadow);
      rig.position.y = 0.05;

      // Look toward the pointer (or finger), gently.
      let tx = 0, ty = 0;
      const onMove = (e: PointerEvent) => {
        const r = el.getBoundingClientRect();
        tx = Math.max(-1, Math.min(1, (e.clientX - (r.left + r.width / 2)) / 400));
        ty = Math.max(-1, Math.min(1, (e.clientY - (r.top + r.height / 2)) / 400));
      };
      window.addEventListener("pointermove", onMove, { passive: true });

      // Tap: a squish and a little hop.
      let poke = -10;
      const onTap = () => (poke = performance.now() / 1000);
      el.addEventListener("pointerdown", onTap);

      let visible = true;
      const io = new IntersectionObserver(([e]) => (visible = e.isIntersecting));
      io.observe(el);

      // The entrance plays once per visit to the app, not on every return to Home.
      let seen = false;
      try {
        seen = sessionStorage.getItem("pw:tally-in") === "1";
        sessionStorage.setItem("pw:tally-in", "1");
      } catch {}
      const t0 = performance.now() / 1000 - (seen ? 3 : 0);
      let last = 0;
      let raf = 0;
      const ease = (x: number) => 1 - Math.pow(1 - Math.min(1, Math.max(0, x)), 3);
      const pop = (x: number) => {
        const c = 1.70158 * 1.4;
        const p = Math.min(1, Math.max(0, x)) - 1;
        return 1 + (c + 1) * p * p * p + c * p * p;
      };
      const frame = () => {
        raf = requestAnimationFrame(frame);
        if (!visible || document.hidden) return;
        const now = performance.now() / 1000;
        // ~30fps is plenty for a breathing blob, and kinder to the battery.
        if (now - last < 1 / 32) return;
        last = now;
        const t = now - t0;
        // Breathe, sway, follow the pointer.
        const breath = Math.sin(t * (mood === "rest" ? 1.2 : 1.8)) * 0.025;
        body.scale.set(1 - breath * 0.5, 1 + breath, 1 - breath * 0.5);
        rig.rotation.y += (tx * 0.55 + Math.sin(t * 0.6) * 0.12 - rig.rotation.y) * 0.08;
        rig.rotation.x += (ty * 0.25 - rig.rotation.x) * 0.08;
        // Entrance: rise in, then the crest bars grow one by one.
        const enter = ease(t / 0.6);
        let y = -0.4 * (1 - enter);
        bars.forEach((b, i) => {
          let s = Math.max(0.001, pop((t - 0.35 - i * 0.1) / 0.5));
          // Monday cheer: the crest waves once when last week stayed under the aim.
          if (cheer) s *= 1 + 0.35 * Math.max(0, Math.sin(Math.min(1, Math.max(0, (t - 1.2 - i * 0.12) / 0.5)) * Math.PI));
          b.scale.y = s;
        });
        // "Oh, noticed": one hop when spending ran high.
        if (mood === "alert") y += Math.max(0, Math.sin(Math.min(1, Math.max(0, (t - 0.8) / 0.45)) * Math.PI)) * 0.25;
        // Tap reaction.
        const since = now - poke;
        if (since < 0.5) {
          const k = Math.sin((since / 0.5) * Math.PI);
          body.scale.y *= 1 - k * 0.12;
          body.scale.x *= 1 + k * 0.08;
          y += k * 0.15;
        }
        rig.position.y = 0.05 + y;
        // Blink every few seconds.
        if (mood !== "rest") eyes.scale.y = t % 4.6 > 4.48 ? 0.12 : 1;
        renderer.render(scene, camera);
      };
      frame();
      setReady(true);

      cleanup = () => {
        cancelAnimationFrame(raf);
        io.disconnect();
        window.removeEventListener("pointermove", onMove);
        el.removeEventListener("pointerdown", onTap);
        scene.traverse((o) => {
          const m = o as InstanceType<typeof THREE.Mesh>;
          if (m.geometry) m.geometry.dispose();
          const mat = m.material as { dispose?: () => void } | { dispose?: () => void }[] | undefined;
          if (Array.isArray(mat)) mat.forEach((x) => x.dispose?.());
          else mat?.dispose?.();
        });
        gradient.dispose();
        renderer.forceContextLoss();
        renderer.dispose();
        renderer.domElement.remove();
      };
    });

    return () => {
      disposed = true;
      cleanup();
      setReady(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mood, crest.join(","), size, cheer]);

  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <div className={`absolute inset-0 flex items-center justify-center transition-opacity duration-300 ${ready ? "opacity-0" : "opacity-100"}`}>{children}</div>
      <div ref={host} className={`absolute inset-0 cursor-pointer transition-opacity duration-300 ${ready ? "opacity-100" : "opacity-0"}`} />
    </div>
  );
}
