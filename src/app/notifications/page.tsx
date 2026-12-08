"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

interface NotificationRow {
  id: string;
  projectId: string;
  type: string;
  message: string;
  isRead: boolean;
  createdAt: string;
  project: { id: string; title: string | null; status: string };
}

export default function NotificationsPage() {
  const router = useRouter();
  const [notifications, setNotifications] = useState<NotificationRow[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(true);

  const load = async () => {
    const res = await fetch("/api/notifications");
    if (res.status === 401) {
      router.replace("/login");
      return;
    }
    const data = await res.json();
    setNotifications(data.notifications ?? []);
    setUnreadCount(data.unreadCount ?? 0);
    setLoading(false);
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const markRead = async (notificationId?: string) => {
    await fetch("/api/notifications", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(
        notificationId ? { notificationId } : { markAll: true }
      ),
    });
    await load();
  };

  return (
    <div className="mx-auto max-w-4xl px-4 py-8 sm:px-6 lg:px-8 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-3xl font-bold tracking-tight text-stone-900">
            Notifications
          </h1>
          <p className="mt-1 text-sm text-stone-600">
            {unreadCount} unread notification{unreadCount === 1 ? "" : "s"}
          </p>
        </div>
        {unreadCount > 0 && (
          <Button variant="outline" size="sm" onClick={() => markRead()}>
            Mark all as read
          </Button>
        )}
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Recent Activity</CardTitle>
        </CardHeader>
        <CardContent>
          {loading ? (
            <p className="text-sm text-stone-500">Loading notifications...</p>
          ) : notifications.length === 0 ? (
            <p className="text-sm text-stone-500">No notifications yet.</p>
          ) : (
            <div className="divide-y divide-stone-200">
              {notifications.map((n) => (
                <div
                  key={n.id}
                  className="flex flex-col gap-2 py-4 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      {!n.isRead && (
                        <span className="h-2 w-2 rounded-full bg-blue-600" />
                      )}
                      <p className="text-sm font-medium text-stone-900">
                        {n.message}
                      </p>
                    </div>
                    <p className="mt-1 text-xs text-stone-500">
                      <Link
                        href={`/projects/${n.projectId}`}
                        className="underline hover:text-stone-800"
                      >
                        {n.project.title || "Untitled project"}
                      </Link>{" "}
                      · {new Date(n.createdAt).toLocaleString()}
                    </p>
                  </div>
                  {!n.isRead && (
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => markRead(n.id)}
                    >
                      Mark read
                    </Button>
                  )}
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
