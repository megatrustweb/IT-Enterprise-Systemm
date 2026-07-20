"use client";

import { ReactNode } from "react";
import { motion, useMotionValue, useSpring } from "framer-motion";

type InteractiveTiltCardProps = {
  children?: ReactNode;
  className?: string;
  glowColor?: string;
  title?: ReactNode;
  description?: ReactNode;
  stats?: ReactNode;
  titleClassName?: string;
  descriptionClassName?: string;
  statsClassName?: string;
};

export default function InteractiveTiltCard({
  children,
  className = "",
  glowColor = "rgba(34, 211, 238, 0.35)",
  title,
  description,
  stats,
  titleClassName = "neon-title text-lg font-semibold",
  descriptionClassName = "mt-2 text-sm text-slate-200/85",
  statsClassName = "mt-5 text-xl font-bold text-cyan-100",
}: InteractiveTiltCardProps) {
  const rotateX = useMotionValue(0);
  const rotateY = useMotionValue(0);

  const springX = useSpring(rotateX, { stiffness: 250, damping: 18 });
  const springY = useSpring(rotateY, { stiffness: 250, damping: 18 });

  const handleMouseMove = (event: React.MouseEvent<HTMLElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const px = (event.clientX - rect.left) / rect.width;
    const py = (event.clientY - rect.top) / rect.height;

    rotateY.set((px - 0.5) * 10);
    rotateX.set((0.5 - py) * 10);
  };

  const handleMouseLeave = () => {
    rotateX.set(0);
    rotateY.set(0);
  };

  return (
    <motion.article
      onMouseMove={handleMouseMove}
      onMouseLeave={handleMouseLeave}
      whileHover={{ y: -10, scale: 1.01 }}
      transition={{ type: "spring", stiffness: 280, damping: 20 }}
      style={{
        rotateX: springX,
        rotateY: springY,
        transformStyle: "preserve-3d",
        boxShadow: `0 24px 50px rgba(2, 6, 23, 0.55), 0 0 30px ${glowColor}`,
      }}
      className={className}
    >
      {title || description || stats ? (
        <>
          {children}
          {title && <h2 className={titleClassName}>{title}</h2>}
          {description && <p className={descriptionClassName}>{description}</p>}
          {stats && <p className={statsClassName}>{stats}</p>}
        </>
      ) : (
        children
      )}
    </motion.article>
  );
}
