'use client';

import React from 'react';
import Link from 'next/link';
import {
  LayoutGrid,
  History,
  UserPlus,
  Settings,
  Info,
  FileText,
  X,
  LogOut,
} from 'lucide-react';
import { DocumentItem, User } from '@/lib/types';
import { formatDistanceToNow } from 'date-fns';

export type WorkspaceSection =
  | 'documents'
  | 'history'
  | 'requests'
  | 'profile'
  | 'about';

interface WorkspaceSidebarProps {
  activeSection: WorkspaceSection;
  onSelectSection: (section: WorkspaceSection) => void;
  user: User | null;
  isAuthenticated: boolean;
  documents: DocumentItem[];
  pendingRequestsCount: number;
  isOpenMobile: boolean;
  onCloseMobile: () => void;
  onOpenAuth: () => void;
  onLogout: () => void;
}

export function WorkspaceSidebar({
  activeSection,
  onSelectSection,
  user,
  isAuthenticated,
  documents,
  pendingRequestsCount,
  isOpenMobile,
  onCloseMobile,
  onOpenAuth,
  onLogout,
}: WorkspaceSidebarProps) {
  const navItems: Array<{
    id: WorkspaceSection;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    badge?: number;
    requiresAuth?: boolean;
  }> = [
    { id: 'documents', label: 'Documents', icon: LayoutGrid },
    { id: 'history', label: 'Old Docs History', icon: History, requiresAuth: true },
    {
      id: 'requests',
      label: 'Collab Requests',
      icon: UserPlus,
      badge: pendingRequestsCount,
      requiresAuth: true,
    },
    { id: 'profile', label: 'Profile Settings', icon: Settings, requiresAuth: true },
    { id: 'about', label: 'About Us', icon: Info },
  ];

  const recentDocs = documents.slice(0, 6);

  const handleSelect = (id: WorkspaceSection, requiresAuth?: boolean) => {
    if (requiresAuth && !isAuthenticated) {
      onOpenAuth();
      onCloseMobile();
      return;
    }
    onSelectSection(id);
    onCloseMobile();
  };

  const userInitial =
    user?.name?.charAt(0).toUpperCase() ||
    user?.email?.charAt(0).toUpperCase() ||
    user?.phone?.slice(-2) ||
    'U';

  const sidebarContent = (
    <div className="flex flex-col h-full bg-white border-r border-slate-200/85 select-none">
      {/* Navigation */}
      <div className="p-3 space-y-1">
        <div className="flex items-center justify-between px-2.5 py-1.5 lg:hidden">
          <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
            Navigation
          </span>
          <button
            type="button"
            onClick={onCloseMobile}
            className="p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
            aria-label="Close sidebar"
          >
            <X className="size-4" />
          </button>
        </div>

        {navItems.map((item) => {
          const Icon = item.icon;
          const isActive = activeSection === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleSelect(item.id, item.requiresAuth)}
              className={`w-full flex items-center justify-between gap-2.5 px-3 py-2 rounded-xl text-xs font-semibold transition ${
                isActive
                  ? 'bg-indigo-50 text-indigo-700 border border-indigo-200/70 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100/80 border border-transparent'
              }`}
            >
              <span className="flex items-center gap-2.5 min-w-0">
                <Icon
                  className={`size-4 shrink-0 ${
                    isActive ? 'text-indigo-600' : 'text-slate-400'
                  }`}
                />
                <span className="truncate">{item.label}</span>
              </span>
              {item.badge !== undefined && item.badge > 0 && (
                <span className="inline-flex items-center justify-center min-w-[20px] h-5 px-1.5 rounded-full bg-amber-500 text-white text-[10px] font-bold">
                  {item.badge}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Quick Old Docs History List */}
      <div className="flex-1 overflow-y-auto px-3 py-2 border-t border-slate-100">
        <div className="flex items-center justify-between px-2 py-1.5">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
            Recent History
          </span>
          {isAuthenticated && documents.length > 0 && (
            <button
              type="button"
              onClick={() => handleSelect('history', true)}
              className="text-[10px] font-semibold text-indigo-600 hover:underline"
            >
              View all
            </button>
          )}
        </div>

        {!isAuthenticated ? (
          <div className="px-2 py-4 text-[11px] text-slate-400 leading-relaxed">
            Sign in to view your document history and collaboration requests.
          </div>
        ) : recentDocs.length === 0 ? (
          <div className="px-2 py-4 text-[11px] text-slate-400">
            No documents yet. Create one to start your history.
          </div>
        ) : (
          <div className="space-y-0.5 mt-1">
            {recentDocs.map((doc) => {
              let relative = 'recently';
              try {
                relative = formatDistanceToNow(new Date(doc.updatedAt || doc.createdAt), {
                  addSuffix: true,
                });
              } catch {
                // fallback
              }
              return (
                <Link
                  key={doc.id}
                  href={`/documents/${doc.id}`}
                  onClick={onCloseMobile}
                  className="group flex items-start gap-2 px-2.5 py-2 rounded-xl hover:bg-slate-50 transition"
                >
                  <FileText className="size-3.5 text-slate-400 group-hover:text-indigo-600 shrink-0 mt-0.5 transition-colors" />
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-medium text-slate-700 group-hover:text-slate-900 truncate">
                      {doc.title || 'Untitled Document'}
                    </p>
                    <p suppressHydrationWarning className="text-[10px] text-slate-400 truncate">
                      {relative}
                    </p>
                  </div>
                </Link>
              );
            })}
          </div>
        )}
      </div>

      {/* Bottom User Card */}
      <div className="p-3 border-t border-slate-200/80 bg-slate-50/70">
        {isAuthenticated && user ? (
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => handleSelect('profile', true)}
              className="flex items-center gap-2.5 min-w-0 text-left group flex-1 rounded-xl p-1 hover:bg-white transition"
            >
              <div
                style={{ backgroundColor: user.avatarColor || '#4f46e5' }}
                className="size-8 rounded-full text-white text-xs font-bold flex items-center justify-center shrink-0 shadow-2xs"
              >
                {userInitial}
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-xs font-bold text-slate-900 truncate group-hover:text-indigo-600 transition-colors">
                  {user.name || 'Converge Member'}
                </p>
                <p className="text-[10px] text-slate-500 truncate">
                  {user.email || user.phone}
                </p>
              </div>
            </button>
            <button
              type="button"
              onClick={onLogout}
              className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition shrink-0"
              title="Sign out"
              aria-label="Sign out"
            >
              <LogOut className="size-3.5" />
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => {
              onOpenAuth();
              onCloseMobile();
            }}
            className="w-full py-2 px-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold transition shadow-xs"
          >
            Sign in / Create account
          </button>
        )}
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop Persistent Sidebar */}
      <aside className="hidden lg:block w-64 shrink-0 sticky top-14 h-[calc(100vh-3.5rem)]">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer */}
      {isOpenMobile && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-950/35 backdrop-blur-xs"
            onClick={onCloseMobile}
          />
          <aside className="relative w-72 max-w-[85vw] h-full z-10 shadow-2xl animate-in slide-in-from-left duration-200">
            {sidebarContent}
          </aside>
        </div>
      )}
    </>
  );
}
