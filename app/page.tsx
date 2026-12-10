"use client";

import dynamic from "next/dynamic";
import { LoadingShell } from "@/components/ui";

// Chats live in the browser (IndexedDB), so the app renders client-side only.
const App = dynamic(() => import("@/components/App"), { ssr: false, loading: () => <LoadingShell /> });

export default function Page() {
  return <App />;
}
