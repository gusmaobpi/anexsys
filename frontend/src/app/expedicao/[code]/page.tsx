"use client";

import { useParams } from "next/navigation";
import { ExpeditionRoom } from "@/components/production/expedition-room";

export default function ExpeditionRoomPage() {
  const params = useParams<{ code: string }>();
  const code = typeof params.code === "string" ? params.code : "";
  return (
    <main className="sala-page">
      <ExpeditionRoom code={code} mode="wall" />
    </main>
  );
}
