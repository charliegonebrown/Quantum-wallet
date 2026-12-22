"use client";
import { usePathname } from "next/navigation";
import { AppLock } from "@/components/lock";
import { Tabs } from "@/components/ui";
import { Trail } from "@/lib/back";

/** The app's frame. The landing page is a public page: no lock over it, and no tabs. */
export function Shell({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  if (path === "/about") return <>{children}</>;
  return (<>
    <Trail />
    <AppLock><div className="mx-auto flex min-h-dvh max-w-[430px] flex-col">{children}<Tabs /></div></AppLock>
  </>);
}
