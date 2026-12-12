"use client";
import { cn } from "@/lib/utils";
import React, { useEffect, useRef } from "react";
import { createNoise3D } from "simplex-noise";

export const WavyBackground = ({
  children,
  className,
  containerClassName,
  colors,
  waveWidth,
  backgroundFill,
  blur = 10,
  speed = "fast",
  waveOpacity = 0.5,
  waveYOffset = 250,
  ...props
}: {
  children?: React.ReactNode;
  className?: string;
  containerClassName?: string;
  colors?: string[];
  waveWidth?: number;
  backgroundFill?: string;
  blur?: number;
  speed?: "slow" | "fast";
  waveOpacity?: number;
  waveYOffset?: number;
} & React.HTMLAttributes<HTMLDivElement>) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const noise = createNoise3D();
    const palette = colors?.length ? colors : ["#38bdf8", "#818cf8", "#c084fc", "#e879f9", "#22d3ee"];
    const resize = () => {
      canvas.width = window.innerWidth;
      canvas.height = window.innerHeight;
      if ("filter" in ctx) ctx.filter = `blur(${blur}px)`;
      else canvas.style.filter = `blur(${blur}px)`;
    };
    let frame = 0;
    let offset = 0;
    const render = () => {
      ctx.fillStyle = backgroundFill ?? "black";
      ctx.globalAlpha = waveOpacity;
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      offset += speed === "fast" ? 0.002 : 0.001;
      for (let i = 0; i < 5; i++) {
        ctx.beginPath();
        ctx.lineWidth = waveWidth ?? 50;
        ctx.strokeStyle = palette[i % palette.length];
        for (let x = 0; x < canvas.width; x += 5) {
          ctx.lineTo(x, noise(x / 800, 0.3 * i, offset) * 100 + waveYOffset);
        }
        ctx.stroke();
      }
      frame = requestAnimationFrame(render);
    };
    resize();
    render();
    window.addEventListener("resize", resize);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", resize);
    };
  }, [backgroundFill, blur, colors, speed, waveOpacity, waveWidth, waveYOffset]);

  return (
    <div
      className={cn(
        "h-screen flex flex-col items-center justify-center",
        containerClassName
      )}
    >
      <canvas
        className="absolute inset-0 z-0"
        ref={canvasRef}
        aria-hidden="true"
      />
      <div className={cn("relative z-10", className)} {...props}>
        {children}
      </div>
    </div>
  );
};
