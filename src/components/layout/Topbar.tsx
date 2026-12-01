"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import {
  Calendar,
  ChevronDown,
  LogOut,
  Menu,
  Search,
  Settings,
  User,
} from "lucide-react";
import { useRouter } from "next/navigation";
import NotificationDropdown from "./NotificationDropdown";
import ChatButton from "./ChatButton";
import TopbarCalendar from "./TopbarCalendar";
import { ThemeSwitcher } from "@/components/ThemeSwitcher";
import AutoPageTour from "@/components/tour/AutoPageTour";
import { fetchCurrentUser, clearCurrentUser, type CurrentUser as FullCurrentUser } from "@/lib/currentUser";
import { signOut as signOutEverywhere } from "@/lib/sessionClient";
import VoiceSearchButton from "@/components/assistant/VoiceSearchButton";
import { buildRouteRegistry, type RegistryEntry } from "@/lib/assistant/routeRegistry";
import { matchIntent } from "@/lib/assistant/matchIntent";
import { Drawer } from "@/components/ui";
import { ProfileDrawerContent } from "@/components/profile/ProfileDrawerContent";

interface TopbarProps {
  onMenuClick: () => void;
  chatOpen: boolean;
  chatUnread: number;
  onChatToggle: () => void;
}

interface CurrentUser {
  email: string | null;
  isSuperAdmin: boolean;
  roleCode: string | null;
  companyName: string | null;
  name: string | null;
}

const roleLabel = (me: CurrentUser | null): string => {
  if (!me) return "—";
  if (me.isSuperAdmin) return "Superadmin";
  if (!me.roleCode) return "User";
  return me.roleCode.replace(/-/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
};

const initials = (me: CurrentUser | null): string => {
  const source = me?.name || me?.email?.split("@")[0] || "?";
  return source
    .split(/[\s._-]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0]?.toUpperCase())
    .join("");
};

export default function Topbar({ onMenuClick, chatOpen, chatUnread, onChatToggle }: TopbarProps) {
  const router = useRouter();
  const [me, setMe] = useState<CurrentUser | null>(null);
  const [fullMe, setFullMe] = useState<FullCurrentUser | null>(null);
  const [profileOpen, setProfileOpen] = useState(false);
  const [profileDrawerOpen, setProfileDrawerOpen] = useState(false);
  const [query, setQuery] = useState("");
  // null = closed; [] = searched but nothing matched; entries = ambiguous, pick one
  const [suggestions, setSuggestions] = useState<RegistryEntry[] | null>(null);
  const [now, setNow] = useState<Date | null>(null);
  const [calOpen, setCalOpen] = useState(false);
  const profileRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLDivElement>(null);
  const calRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelled = false;
    fetchCurrentUser()
      .then((data) => {
        if (!cancelled && data) {
          setFullMe(data);
          setMe({
            email: data.email,
            isSuperAdmin: data.isSuperAdmin,
            roleCode: data.roleCode,
            companyName: data.companyName,
            name: data.employeeName || null,
          });
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const goTo = (entry: RegistryEntry) => {
    router.push(entry.route);
    setQuery("");
    setSuggestions(null);
  };

  const runSearch = (text?: string) => {
    const q = (text ?? query).trim();
    if (!q) return;
    const registry = buildRouteRegistry(fullMe);
    const { best, candidates } = matchIntent(q, registry);
    if (best) {
      goTo(best.entry);
    } else {
      setSuggestions(candidates.map((c) => c.entry));
    }
  };

  // Live clock — rendered only after mount so SSR and client agree.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setNow(new Date());
    const id = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (profileRef.current && !profileRef.current.contains(e.target as Node)) {
        setProfileOpen(false);
      }
      if (searchRef.current && !searchRef.current.contains(e.target as Node)) {
        setSuggestions(null);
      }
      if (calRef.current && !calRef.current.contains(e.target as Node)) {
        setCalOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setCalOpen(false);
    };
    document.addEventListener("mousedown", handler);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", handler);
      document.removeEventListener("keydown", onKey);
    };
  }, []);

  const formattedDate = now
    ? now.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" })
    : "";
  const formattedTime = now
    ? now.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false })
    : "";

  return (
    // Phones: two rows — menu + icons on top, the search box full width below
    // (one row squashed the search to nothing and pushed its hints off-screen).
    <header className="relative z-40 mx-3 mt-3 flex shrink-0 flex-wrap items-center justify-between gap-x-3 gap-y-2 rounded-3xl border border-[var(--topbar-border)] shadow-[0_6px_20px_rgba(0,0,0,0.08)] bg-[var(--topbar-bg)] px-3 py-2 text-[var(--text-primary)] sm:h-14 sm:flex-nowrap sm:rounded-[28px] sm:px-4 sm:py-0 md:px-5">
      {/* Left: sidebar toggle + global search (on phones these two become
          direct children of the header so the search can drop to row 2) */}
      <div className="contents sm:flex sm:min-w-0 sm:max-w-xl sm:flex-1 sm:items-center sm:gap-3">
        <button
          type="button"
          onClick={onMenuClick}
          title="Toggle sidebar menu"
          aria-label="Toggle sidebar menu"
          className="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-[var(--border-main)] bg-[var(--bg-subtle)] text-[var(--text-secondary)] shadow-xs transition-colors hover:bg-[var(--primary-light)] hover:text-[var(--primary)]"
        >
          <Menu className="h-4 w-4" />
        </button>

        <div className="relative order-last min-w-0 basis-full sm:order-none sm:basis-auto sm:flex-1" ref={searchRef}>
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]" />
          <input
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setSuggestions(null);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") runSearch();
              if (e.key === "Escape") setSuggestions(null);
            }}
            placeholder={'Search or ask, e.g. "open attendance"...'}
            className="h-8 w-full rounded-xl border border-[var(--border-main)] bg-[var(--bg-subtle)] pl-8 pr-9 font-sans text-xs text-[var(--text-primary)] placeholder-[var(--text-muted)] transition-all focus:border-[var(--primary)] focus:outline-none focus:ring-1 focus:ring-[var(--primary)]"
          />
          <VoiceSearchButton
            className="absolute right-2 top-1/2 -translate-y-1/2"
            onInterim={(text) => setQuery(text)}
            onTranscript={(text) => {
              setQuery(text);
              runSearch(text);
            }}
          />
          {suggestions !== null && (
            <div className="absolute left-0 right-0 top-full z-50 mt-1 overflow-hidden rounded-xl border border-[var(--border-main)] bg-[var(--bg-card)] py-1 shadow-xl">
              {suggestions.length === 0 ? (
                <div className="px-3 py-2 text-xs text-[var(--text-muted)]">No matching page — try rephrasing.</div>
              ) : (
                suggestions.map((s) => (
                  <button
                    key={s.route}
                    type="button"
                    onClick={() => goTo(s)}
                    className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs font-semibold text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-hover)]"
                  >
                    <span>{s.page}</span>
                    <span className="shrink-0 text-[10px] font-medium text-[var(--text-muted)]">{s.module} · {s.group}</span>
                  </button>
                ))
              )}
            </div>
          )}
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-1.5 sm:gap-2.5">
        {/* Pluto's tutorial for the open page (none on dashboards or pages with their own). */}
        <AutoPageTour />
        <ThemeSwitcher />

        {/* The docked chat panel takes ~440px of the row, so the clock and the
            profile name step aside while it is open. */}
        <div className={`relative hidden ${chatOpen ? "" : "lg:block"}`} ref={calRef}>
          <button
            type="button"
            onClick={() => setCalOpen((v) => !v)}
            aria-expanded={calOpen}
            title="Open calendar — pick a date to see that day's data"
            className="flex cursor-pointer items-center gap-2 rounded-full border border-[var(--border-main)] bg-[var(--bg-subtle)] px-3 py-1.5 text-xs font-medium text-[var(--text-secondary)] shadow-xs transition-colors hover:bg-[var(--primary-light)] hover:text-[var(--primary)]"
          >
            <Calendar className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
            <span>{formattedDate}</span>
            <span className="font-mono font-bold text-[var(--text-primary)]">{formattedTime}</span>
          </button>
          {calOpen && <TopbarCalendar />}
        </div>

        <ChatButton open={chatOpen} unread={chatUnread} onToggle={onChatToggle} />
        <NotificationDropdown />

        <div className="relative" ref={profileRef}>
          <button
            type="button"
            onClick={() => setProfileOpen((v) => !v)}
            className="flex cursor-pointer items-center gap-2 rounded-full border border-[var(--border-main)] bg-[var(--bg-subtle)] p-1 shadow-xs sm:pr-2.5 transition-colors hover:bg-[var(--primary-light)]"
          >
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[var(--primary)] text-[10px] font-bold text-white shadow-xs">
              {initials(me)}
            </span>
            <span className={`hidden text-left ${chatOpen ? "" : "sm:block"}`}>
              <span
                className="block max-w-[200px] truncate text-xs font-bold leading-tight text-[var(--text-primary)]"
                title={me?.email ?? undefined}
              >
                {me?.name || me?.email || "…"}
              </span>
              <span className="block text-[10px] font-medium leading-tight text-[var(--text-muted)]">
                {roleLabel(me)}
                {me && !me.isSuperAdmin && me.companyName ? ` · ${me.companyName}` : ""}
              </span>
            </span>
            <ChevronDown className={`hidden h-3 w-3 text-[var(--text-muted)] ${chatOpen ? "" : "sm:block"}`} />
          </button>

          {profileOpen && (
            <div className="absolute right-0 top-full z-50 mt-2 w-48 overflow-hidden rounded-2xl border border-[var(--border-main)] bg-[var(--bg-card)] py-1 shadow-xl">
              <button
                type="button"
                onClick={() => {
                  setProfileOpen(false);
                  setProfileDrawerOpen(true);
                }}
                className="flex w-full items-center gap-2.5 px-4 py-2.5 text-left text-xs font-semibold text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-hover)]"
              >
                <User size={14} className="text-[var(--text-muted)]" /> Profile
              </button>
              <Link
                href="/admin"
                onClick={() => setProfileOpen(false)}
                className="flex w-full items-center gap-2.5 px-4 py-2.5 text-left text-xs font-semibold text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-hover)]"
              >
                <Settings size={14} className="text-[var(--text-muted)]" /> Administration
              </Link>
              <div className="my-1 h-px bg-[var(--border-main)]" />
              <button
                type="button"
                onClick={async () => {
                  clearCurrentUser();
                  // Signs out this browser (every open tab of it) — not other people / devices on the same login.
                  await signOutEverywhere("device");
                }}
                className="flex w-full items-center gap-2.5 px-4 py-2.5 text-left text-xs font-bold text-rose-500 transition-colors hover:bg-rose-50 dark:hover:bg-rose-950/30"
              >
                <LogOut size={14} /> Sign Out
              </button>
            </div>
          )}
        </div>
      </div>

      <Drawer
        open={profileDrawerOpen}
        onClose={() => setProfileDrawerOpen(false)}
        title="My Profile"
        width="md"
      >
        <ProfileDrawerContent onNavigate={() => setProfileDrawerOpen(false)} />
      </Drawer>
    </header>
  );
}
