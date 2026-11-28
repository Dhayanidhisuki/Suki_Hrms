"use client";

import { BackToDashboardBar } from "./BackToDashboardBar";
import { ViewOnlyNotice } from "./ViewOnlyNotice";

import { Suspense, useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import Sidebar from "./Sidebar";
import Topbar from "./Topbar";
import AssistantWidget from "@/components/assistant/AssistantWidget";
import { AnnouncementPopup } from "@/components/ess/AnnouncementPopup";
import { BirthdayPopup } from "@/components/ess/BirthdayPopup";
import ChatPanel, { CHAT_PANEL_WIDTH } from "@/components/chat/ChatPanel";
import ChatMessageToaster from "@/components/chat/ChatMessageToaster";
import FilterMemory from "./FilterMemory";
import PageBackButton from "./PageBackButton";
import SideScrollAssist from "./SideScrollAssist";
import SessionGuard from "./SessionGuard";
import LocationTracker from "@/components/tracking/LocationTracker";
import { PageTourProvider } from "@/components/tour/PageTourContext";

const COLLAPSE_KEY = "suki_sidebar_collapsed";

export default function AppShell({ children }: { children: React.ReactNode }) {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  const [chatExpanded, setChatExpanded] = useState(false);
  const [chatUnread, setChatUnread] = useState(0);
  const [chatOpenRequest, setChatOpenRequest] = useState<{ groupId: number; seq: number } | null>(null);
  const pathname = usePathname();

  const isAuthPage =
    pathname === "/login" ||
    pathname === "/forgot-password" ||
    pathname === "/reset-password" ||
    pathname === "/access-denied" ||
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
    <SessionGuard>
    <PageTourProvider>
    <div className="flex min-h-screen bg-[var(--bg-app)]">
      <Sidebar
        open={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
        collapsed={collapsed}
        onToggleCollapse={toggleCollapse}
      />
      <div className="flex min-w-0 flex-1 flex-col">
        <Topbar onMenuClick={handleMenuClick} chatOpen={chatOpen} chatUnread={chatUnread} onChatToggle={() => {
          // The icon opens the chat list, not the last popup's conversation.
          setChatOpenRequest(null);
          setChatOpen((v) => !v);
        }} />
        {/* pb-28: room under the last row of content so bottom-right actions
            (e.g. a settings page's Save) can scroll clear of the fixed
            assistant robot (~6.4rem tall) instead of sitting under it. */}
        <main className="min-w-0 flex-1 overflow-x-auto px-4 pt-4 pb-28 md:pt-5">
            <PageBackButton />
            <Suspense fallback={null}>
              <FilterMemory />
            </Suspense>
            <BackToDashboardBar />
            <ViewOnlyNotice />
            {children}
          </main>
        <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-main)] px-4 py-3 pr-16 text-[11px] text-[var(--text-muted)] md:px-5 md:pr-16">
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
      <ChatPanel
        open={chatOpen}
        expanded={chatExpanded}
        openRequest={chatOpenRequest}
        onToggleExpand={() => setChatExpanded((v) => !v)}
        onClose={() => setChatOpen(false)}
      />
      {/* The launcher and its popover are position:fixed to the bottom-right.
          This transformed layer becomes their containing block and stops at
          the docked chat panel, so they sit beside it instead of on top. */}
      <div
        className={`pointer-events-none fixed inset-y-0 left-0 right-0 z-50 [transform:translateZ(0)] sm:right-[var(--chat-dock)] [&_*]:pointer-events-auto ${chatOpen ? (chatExpanded ? "hidden" : "max-sm:hidden") : ""}`}
        style={{ ["--chat-dock" as string]: chatOpen && !chatExpanded ? CHAT_PANEL_WIDTH : "0px" }}
      >
        <AssistantWidget />
        <ChatMessageToaster
          panelOpen={chatOpen}
          onUnread={setChatUnread}
          onOpenGroup={(groupId) => {
            setChatOpenRequest((prev) => ({ groupId, seq: (prev?.seq ?? 0) + 1 }));
            setChatOpen(true);
          }}
        />
      </div>
      {/* Unread-announcement card for EVERY signed-in user — it was ESS-
          dashboard-only, so admin/HR logins never saw it. Renders nothing
          when there's nothing unread (or the login has no employee row to
          read-receipt against). */}
      <AnnouncementPopup />
      {/* Birthday confetti card for everyone on a day with a birthday, once a
          day; sits one layer under the announcement card. */}
      <BirthdayPopup />
      {/* "‹ SCROLL ›" on any table wider than its box. */}
      <SideScrollAssist />
      {/* On-duty location sharing for employees with Field Tracking on. */}
      <LocationTracker />
    </div>
    </PageTourProvider>
    </SessionGuard>
  );
}
