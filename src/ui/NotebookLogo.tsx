"use client";

import {
  Activity,
  BookOpen,
  Brain,
  Code,
  Cpu,
  Database,
  FlaskConical,
  Globe,
  GraduationCap,
  Notebook,
  Terminal,
  type LucideIcon,
} from "lucide-react";
import type { Logo } from "@/domain/types";
import { useAssetUrl } from "@/editor/useAssetUrl";

export const NOTEBOOK_ICONS: Record<string, LucideIcon> = {
  "book-open": BookOpen,
  cpu: Cpu,
  code: Code,
  "flask-conical": FlaskConical,
  globe: Globe,
  "graduation-cap": GraduationCap,
  notebook: Notebook,
  terminal: Terminal,
  database: Database,
  brain: Brain,
  activity: Activity,
};

export const ICON_NAMES = Object.keys(NOTEBOOK_ICONS);

export const NOTEBOOK_COLORS = [
  "#2563eb",
  "#0891b2",
  "#059669",
  "#65a30d",
  "#ca8a04",
  "#ea580c",
  "#dc2626",
  "#db2777",
  "#7c3aed",
  "#475569",
];

export function NotebookLogo({ logo, size = 20 }: { logo: Logo; size?: number }) {
  const url = useAssetUrl(logo.type === "image" ? logo.assetId : null);
  if (logo.type === "emoji") {
    return (
      <span aria-hidden style={{ fontSize: size * 0.9, lineHeight: 1 }} className="inline-flex items-center">
        {logo.value}
      </span>
    );
  }
  if (logo.type === "image") {
    if (!url) {
      return (
        <span
          aria-hidden
          className="inline-block rounded bg-panel-2"
          style={{ width: size, height: size }}
        />
      );
    }
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={url} alt="" width={size} height={size} className="rounded object-cover" style={{ width: size, height: size }} />;
  }
  const Icon = NOTEBOOK_ICONS[logo.name] ?? BookOpen;
  return <Icon aria-hidden size={size} />;
}
