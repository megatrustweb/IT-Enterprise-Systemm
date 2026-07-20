"use client";

import { motion } from "framer-motion";
import { usePathname } from "next/navigation";

type RackSpec = {
  top: string;
  left: string;
  width: string;
  height: string;
  delay: number;
};

type HotNode = {
  top: string;
  left: string;
  color: "blue" | "green" | "purple";
  size: "sm" | "md";
  anim: "fast" | "slow" | "random" | "ping";
};

const rackSpecs: RackSpec[] = [
  { top: "8%", left: "4%", width: "14%", height: "76%", delay: 0 },
  { top: "12%", left: "20%", width: "13%", height: "70%", delay: 0.6 },
  { top: "7%", left: "36%", width: "12%", height: "78%", delay: 1.1 },
  { top: "14%", left: "52%", width: "12%", height: "68%", delay: 0.4 },
  { top: "9%", left: "67%", width: "13%", height: "74%", delay: 0.9 },
  { top: "13%", left: "82%", width: "14%", height: "69%", delay: 1.4 },
];

const colorClasses = {
  blue: "bg-[#00d2ff] shadow-[0_0_10px_rgba(0,210,255,0.85)]",
  green: "bg-[#10b981] shadow-[0_0_10px_rgba(16,185,129,0.85)]",
  purple: "bg-fuchsia-400 shadow-[0_0_10px_rgba(217,70,239,0.85)]",
};

const sizeClasses = {
  sm: "h-1.5 w-1.5",
  md: "h-2 w-2",
};

const animationClasses = {
  fast: "led-blink-fast",
  slow: "led-blink-slow",
  random: "led-blink-random",
  ping: "led-packet",
};

function seededRandom(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (1664525 * state + 1013904223) % 4294967296;
    return state / 4294967296;
  };
}

function buildHotNodes(seed: number, count: number): HotNode[] {
  const rnd = seededRandom(seed);
  const colors: HotNode["color"][] = ["blue", "green", "purple"];
  const anims: HotNode["anim"][] = ["fast", "slow", "random", "ping"];

  return Array.from({ length: count }, () => ({
    top: `${6 + rnd() * 88}%`,
    left: `${6 + rnd() * 88}%`,
    color: colors[Math.floor(rnd() * colors.length)],
    size: rnd() > 0.72 ? "md" : "sm",
    anim: anims[Math.floor(rnd() * anims.length)],
  }));
}

const rackHotNodes = rackSpecs.map((_, index) => buildHotNodes(2400 + index * 77, 48));

export default function CyberMatrixCanvas() {
  const pathname = usePathname();

  if (pathname.startsWith("/dashboard/call-center-egy")) {
    return null;
  }

  return (
    <div className="pointer-events-none fixed inset-0 z-[1] overflow-hidden">
      <div className="cyber-matrix-canvas absolute inset-0" />
      <div className="cyber-grid-overlay absolute inset-0" />
      <div className="cyber-grid-overlay-fine absolute inset-0" />
      <div className="matrix-ambient absolute inset-0" />

      {rackSpecs.map((rack, rackIndex) => (
        <motion.div
          key={`${rack.left}-${rack.top}`}
          className="rack-shell absolute overflow-hidden rounded-2xl"
          style={{
            top: rack.top,
            left: rack.left,
            width: rack.width,
            height: rack.height,
          }}
          animate={{
            y: [0, -5, 0, 4, 0],
            rotateZ: [0, -0.4, 0, 0.35, 0],
          }}
          transition={{
            duration: 14 + rackIndex,
            repeat: Infinity,
            ease: "easeInOut",
            delay: rack.delay,
          }}
        >
          <div className="server-led-matrix absolute inset-2 rounded-xl" />
          <div className="rack-scan-line absolute left-2 right-2 top-0 h-8 rounded-full" />

          {rackHotNodes[rackIndex].map((node, nodeIndex) => (
            <span
              key={`${rackIndex}-${nodeIndex}`}
              style={{ top: node.top, left: node.left }}
              className={`absolute rounded-full ${sizeClasses[node.size]} ${colorClasses[node.color]} ${animationClasses[node.anim]}`}
            />
          ))}
        </motion.div>
      ))}

      <div className="data-bus data-bus-a absolute left-[8%] top-[20%] h-[1px] w-[26%]" />
      <div className="data-bus data-bus-b absolute left-[38%] top-[34%] h-[1px] w-[24%]" />
      <div className="data-bus data-bus-c absolute left-[62%] top-[48%] h-[1px] w-[22%]" />
      <div className="data-bus data-bus-d absolute left-[20%] bottom-[24%] h-[1px] w-[48%]" />
    </div>
  );
}

