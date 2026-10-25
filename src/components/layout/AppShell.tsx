"use client";

import { BackToDashboardBar } from "./BackToDashboardBar";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import Sidebar from "./Sidebar";
import Topbar from "./Topbar";
import AssistantWidget from "@/components/assistant/AssistantWidget";
import { AnnouncementPopup } from "@/components/ess/AnnouncementPopup";

const COLLAPSE_KEY = "suki_sidebar_collapsed";

export default function AppShell({ children }: { children: React.ReactNode }) {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const pathname = usePathname();

  const isAuthPage =
    pathname === "/login" ||
    pathname === "/forgot-password" ||
    pathname === "/reset-password" ||
    pathname.startsWith("/portal");

  // Restore the rail state after mount — reading localStorage during render
  // would desync the server-rendered markup.
  useEffect(() => {
    // Syncing from a browser-only source after mount is the point here.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setCollapsed(localStorage.getItem(COLLAPSE_KEY) === "true");
  }, []);

  const toggleCollapse = () => {
    setCollapsed((value) => {
      const next = !value;
      localStorage.setItem(COLLAPSE_KEY, String(next));
      return next;
    });
  };

  // The hamburger opens the drawer on mobile and collapses the rail on desktop.
  const handleMenuClick = () => {
    if (window.matchMedia("(min-width: 768px)").matches) {
      toggleCollapse();
    } else {
      setSidebarOpen((value) => !value);
    }
  };

  if (isAuthPage) {
    return <>{children}</>;
  }

  return (
    <div className="flex min-h-screen bg-[var(--bg-app)]">
      <Sidebar
        open={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
        collapsed={collapsed}
        onToggleCollapse={toggleCollapse}
      />
      <div className="flex min-w-0 flex-1 flex-col">
        <Topbar onMenuClick={handleMenuClick} />
        <main className="min-w-0 flex-1 overflow-x-auto px-4 py-4 md:py-5">
            <BackToDashboardBar />
            {children}
          </main>
        <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-main)] px-4 py-3 text-[11px] text-[var(--text-muted)] md:px-5">
          <span>© {new Date().getFullYear()} Suki Software Solutions Pvt Ltd. All rights reserved</span>
          <span className="flex items-center gap-5">
            <a
              href="https://sukisoft.com/"
              target="_blank"
              rel="noopener noreferrer"
              className="transition-colors hover:text-[var(--primary)]"
            >
              Privacy Policy
            </a>
            <a
              href="https://sukisoft.com/"
              target="_blank"
              rel="noopener noreferrer"
              className="transition-colors hover:text-[var(--primary)]"
            >
              Terms of Use
            </a>
          </span>
        </footer>
      </div>
      <AssistantWidget />
      {/* Unread-announcement card for EVERY signed-in user — it was ESS-
          dashboard-only, so admin/HR logins never saw it. Renders nothing
          when there's nothing unread (or the login has no employee row to
          read-receipt against). */}
      <AnnouncementPopup />
    </div>
  );
}
