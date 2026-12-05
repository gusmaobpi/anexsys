"use client";

import { useParams } from "next/navigation";
import { SewingRoomBoard } from "@/components/production/sewing-room-board";

export default function SewingRoomPage() {
  const params = useParams<{ code: string }>();
  const code = typeof params.code === "string" ? params.code : "";
  return (
    <main className="sala-page">
      <SewingRoomBoard code={code} mode="wall" />
    </main>
  );
}
