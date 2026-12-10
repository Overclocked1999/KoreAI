"use client";

import dynamic from "next/dynamic";
import { LoadingShell } from "@/components/ui";

const SharedView = dynamic(() => import("@/components/SharedView"), { ssr: false, loading: () => <LoadingShell /> });

export default function SharePage() {
  return <SharedView />;
}
