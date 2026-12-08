"use client";

import dynamic from "next/dynamic";
import { LoadingShell } from "@/components/ui";

// The workspace lives in localStorage, so the app renders in the browser only.
const App = dynamic(() => import("@/components/App"), { ssr: false, loading: () => <LoadingShell /> });

export default function Page() {
  return <App />;
}
