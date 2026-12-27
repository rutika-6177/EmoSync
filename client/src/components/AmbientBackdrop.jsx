import { Suspense, lazy, useEffect, useState } from "react";

const SoftAurora = lazy(() => import("../reactbits/SoftAurora"));

export function AmbientBackdrop() {
  const [enableShader, setEnableShader] = useState(false);

  useEffect(() => {
    const motionMq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const desktopMq = window.matchMedia("(min-width: 768px)");

    const update = () => {
      setEnableShader(!motionMq.matches && desktopMq.matches);
    };
    update();

    motionMq.addEventListener?.("change", update);
    desktopMq.addEventListener?.("change", update);
    return () => {
      motionMq.removeEventListener?.("change", update);
      desktopMq.removeEventListener?.("change", update);
    };
  }, []);

  return (
    <div className="ambient-backdrop" aria-hidden="true">
      {enableShader ? (
        <Suspense fallback={<div className="ambient-static-glow" />}>
          <SoftAurora
            speed={0.28}
            scale={1.4}
            brightness={0.65}
            color1="#1B2A42"
            color2="#B8732A"
            noiseFrequency={2.2}
            noiseAmplitude={0.85}
            bandHeight={0.48}
            bandSpread={1.1}
            octaveDecay={0.14}
            colorSpeed={0.5}
            spectrum={0.55}
            enableMouseInteraction={true}
            mouseInfluence={0.16}
            clickPulse={false}
            intro={true}
            opacity={0.48}
          />
        </Suspense>
      ) : (
        <div className="ambient-static-glow" />
      )}
      <div className="ambient-vignette" />
    </div>
  );
}
