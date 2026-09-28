'use client';

import { useEffect, useState } from 'react';
import Icon from "@/components/layout/NavIcons";
import { GhostButton } from "./Primitives";

interface Notice {
  id: string;
  title: string;
  tag: string;
  date: string;
  starred?: boolean;
}

export default function NoticeBoard() {
  const [notices, setNotices] = useState<Notice[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const fetchNotices = async () => {
      try {
        const res = await fetch('/api/notices?limit=5');
        if (res.ok) {
          const data = await res.json();
          setNotices(data.data?.slice(0, 5) || []);
        }
      } catch (error) {
        console.error('Error fetching notices:', error);
      } finally {
        setLoading(false);
      }
    };

    fetchNotices();
  }, []);

  if (loading) {
    return (
      <section className="card flex flex-col">
        <div className="flex items-center gap-3 px-5 pt-5 pb-4">
          <span className="grid h-9 w-9 place-items-center rounded-xl" style={{ background: "var(--bg-subtle)", color: "var(--text-muted)" }}>
            <Icon name="calendar" size={18} />
          </span>
          <h2 className="text-[17px] font-bold tracking-tight" style={{ color: "var(--text-primary)" }}>
            Notice
          </h2>
          <span className="ml-auto">
            <GhostButton>See Details</GhostButton>
          </span>
        </div>

        <div className="flex-1 space-y-3 px-5 pb-5">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-20 animate-pulse rounded-2xl bg-gray-700" />
          ))}
        </div>
      </section>
    );
  }

  return (
    <section className="card flex flex-col">
      <div className="flex items-center gap-3 px-5 pt-5 pb-4">
        <span className="grid h-9 w-9 place-items-center rounded-xl" style={{ background: "var(--bg-subtle)", color: "var(--text-muted)" }}>
          <Icon name="calendar" size={18} />
        </span>
        <h2 className="text-[17px] font-bold tracking-tight" style={{ color: "var(--text-primary)" }}>
          Notice
        </h2>
        <span className="ml-auto">
          <GhostButton>See Details</GhostButton>
        </span>
      </div>

      <div className="flex-1 space-y-3 px-5 pb-5">
        {notices.length > 0 ? (
          notices.map((notice) => (
            <article
              key={notice.id}
              className="rounded-2xl p-4"
              style={{ background: "var(--bg-subtle)" }}
            >
              <div className="flex items-start gap-3">
                <p className="flex-1 text-[13px] font-semibold leading-snug" style={{ color: "var(--text-primary)" }}>
                  {notice.title}
                </p>
                <Icon
                  name="star"
                  size={17}
                  style={{ color: notice.starred ? "var(--primary)" : "var(--text-muted)" }}
                />
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-3">
                <span
                  className="rounded-full px-3 py-1 text-[11px] font-medium"
                  style={{ background: "var(--bg-card)", color: "var(--text-muted)" }}
                >
                  {notice.tag}
                </span>
                <span className="ml-auto flex items-center gap-1.5 text-[11px]" style={{ color: "var(--text-muted)" }}>
                  <Icon name="calendar" size={13} />
                  {notice.date}
                </span>
              </div>
            </article>
          ))
        ) : (
          <p style={{ color: "var(--text-muted)" }} className="text-center py-4">
            No notices available
          </p>
        )}
      </div>
    </section>
  );
}
