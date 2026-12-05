'use client';

import { useEffect, useState } from 'react';
import { useRouter, usePathname } from 'next/navigation';
import { motion, AnimatePresence } from 'framer-motion';
import {
  LayoutDashboard, Car, Star, TableProperties, Phone,
  Map, BarChart3, Settings, LogOut, Menu, X, Wallet, MessageCircle, Archive,
} from 'lucide-react';
import { useAuthStore } from '@/store/useAuthStore';
import { useNotificationStore } from '@/store/useNotificationStore';
import { useLanguageStore } from '@/store/useLanguageStore';
import { connectSocket, disconnectSocket, getSocket } from '@/lib/socket';
import { toast } from 'sonner';
import { playWelcomeSound, playOrderAlertSound, playClickSound } from '@/lib/sounds';

const menuKeys = [
  { icon: LayoutDashboard, key: 'dashboard', href: '/admin/dashboard' },
  { icon: Car, key: 'drivers', href: '/admin/dashboard/drivers' },
  { icon: Star, key: 'rating', href: '/admin/dashboard/rating' },
  { icon: TableProperties, key: 'tables', href: '/admin/dashboard/tables' },
  { icon: Wallet, key: 'balance', href: '/admin/dashboard/balance' },
  { icon: Phone, key: 'dispatcher', href: '/admin/dashboard/dispatcher' },
  { icon: MessageCircle, key: 'chat', href: '/admin/dashboard/chat' },
  { icon: Map, key: 'liveMap', href: '/admin/dashboard/map' },
  { icon: BarChart3, key: 'reports', href: '/admin/dashboard/reports' },
  { icon: Archive, key: 'archive', href: '/admin/dashboard/archive' },
  { icon: Settings, key: 'settings', href: '/admin/dashboard/settings' },
];

export default function AdminDashboardLayout({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const { user, isAuthenticated, isLoading, checkAuth, logout } = useAuthStore();
  const { addNotification } = useNotificationStore();
  const { t } = useLanguageStore();
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);

  const menuItems = menuKeys.map(item => ({ ...item, label: t(item.key) }));

  useEffect(() => {
    checkAuth();
  }, [checkAuth]);

  useEffect(() => {
    if (!isLoading && !isAuthenticated) {
      router.push('/admin/login');
    }
  }, [isLoading, isAuthenticated, router]);

  useEffect(() => {
    if (isAuthenticated && user) {
      // Play welcome sound on first user interaction
      const playOnce = () => {
        playWelcomeSound();
        document.removeEventListener('touchstart', playOnce);
        document.removeEventListener('click', playOnce);
      };
      document.addEventListener('touchstart', playOnce, { once: true });
      document.addEventListener('click', playOnce, { once: true });

      const socket = connectSocket();
      const join = () => socket.emit('admin:join', user.id);
      join();
      socket.on('connect', join);

      const onNotification = (data: any) => {
        addNotification(data);
        toast(data.title, { description: data.message });
      };
      // Play alert sound for new order
      const onNewOrder = () => playOrderAlertSound();
      // Listen for DMs and count unread
      const onDm = () => {
        if (!window.location.pathname.includes('/chat')) {
          setUnreadCount(prev => prev + 1);
        }
      };
      socket.on('notification', onNotification);
      socket.on('order:new', onNewOrder);
      socket.on('dm:message', onDm);

      // Угуучуларды так өчүрөбүз (кайталанып топтолбосун); socket башка беттер үчүн ачык калат
      return () => {
        socket.off('connect', join);
        socket.off('notification', onNotification);
        socket.off('order:new', onNewOrder);
        socket.off('dm:message', onDm);
      };
    }
  }, [isAuthenticated, user, addNotification]);

  const handleLogout = () => {
    logout();
    disconnectSocket();
    router.push('/');
  };

  if (isLoading) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <motion.div
          animate={{ rotate: 360 }}
          transition={{ repeat: Infinity, duration: 1, ease: 'linear' }}
          className="w-10 h-10 border-2 border-red-500 border-t-transparent rounded-full"
        />
      </div>
    );
  }

  if (!isAuthenticated) return null;

  return (
    <div className="min-h-screen bg-[#141E30] flex relative">
      {/* Desktop Sidebar */}
      <aside
        className={`hidden lg:flex flex-col fixed left-0 top-0 h-full bg-[#0f1720] border-r border-[#35577D]/30 z-40 transition-all duration-300 ${
          sidebarOpen ? 'w-64' : 'w-20'
        }`}
      >
        {/* Logo */}
        <div className="p-5 border-b border-[#35577D]/30">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0 bg-[#35577D]/30 border border-[#35577D]/50">
              <Car className="w-5 h-5 text-[#7BBDE8]" />
            </div>
            {sidebarOpen && (
              <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
                <h2 className="text-lg font-extrabold tracking-wide">
                  <span className="text-white">EKIDOS</span> <span className="text-[#7BBDE8]">Админ</span>
                </h2>
              </motion.div>
            )}
          </div>
        </div>

        {/* Navigation */}
        <nav className="flex-1 p-3 space-y-0.5 overflow-y-auto">
          {menuItems.map((item) => {
            const isActive = pathname === item.href;
            const isChatTab = item.href === '/admin/dashboard/chat';
            return (
              <button
                key={item.href}
                onClick={() => { playClickSound(); if (isChatTab) setUnreadCount(0); router.push(item.href); }}
                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg transition-all relative ${
                  isActive
                    ? 'bg-[#35577D]/40 text-white border border-[#35577D]/60'
                    : 'text-gray-400 hover:text-white hover:bg-[#35577D]/20 border border-transparent'
                }`}
              >
                <div className="relative">
                  <item.icon className="w-4 h-4 flex-shrink-0" />
                  {isChatTab && unreadCount > 0 && (
                    <span className="absolute -top-2 -right-2 min-w-[16px] h-4 bg-red-500 text-white text-[9px] font-bold rounded-full flex items-center justify-center px-0.5">
                      {unreadCount > 99 ? '99+' : unreadCount}
                    </span>
                  )}
                </div>
                {sidebarOpen && <span className="text-sm font-medium">{item.label}</span>}
              </button>
            );
          })}
        </nav>

        {/* Logout */}
        <div className="p-3 border-t border-[#35577D]/30">
          <button
            onClick={handleLogout}
            className="w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-gray-400 hover:text-red-400 hover:bg-red-500/10 transition-all"
          >
            <LogOut className="w-4 h-4 flex-shrink-0" />
            {sidebarOpen && <span className="text-sm font-medium">{t('logout')}</span>}
          </button>
        </div>
      </aside>

      {/* Mobile Sidebar Overlay */}
      <AnimatePresence>
        {mobileOpen && (
          <>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 bg-black/60 z-[9998] lg:hidden"
              onClick={() => setMobileOpen(false)}
            />
            <motion.aside
              initial={{ x: -280 }}
              animate={{ x: 0 }}
              exit={{ x: -280 }}
              transition={{ type: 'spring', damping: 25, stiffness: 200 }}
              className="fixed left-0 top-0 h-full w-64 bg-[#0f1720] border-r border-[#35577D]/30 z-[9999] lg:hidden flex flex-col"
            >
              <div className="p-6 border-b border-[#35577D]/30 flex items-center justify-between">
                <h2 className="font-bold text-lg">
                  <span className="text-white">EKIDOS</span>
                  <span className="text-[#7BBDE8]"> Админ</span>
                </h2>
                <button onClick={() => setMobileOpen(false)}>
                  <X className="w-5 h-5 text-white" />
                </button>
              </div>
              <nav className="flex-1 p-4 space-y-1">
                {menuItems.map((item) => {
                  const isActive = pathname === item.href;
                  return (
                    <button
                      key={item.href}
                      onClick={() => { playClickSound(); router.push(item.href); setMobileOpen(false); }}
                      className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg transition-all ${
                        isActive ? 'bg-[#35577D]/40 text-white' : 'text-gray-400 hover:text-white hover:bg-[#35577D]/20'
                      }`}
                    >
                      <item.icon className="w-5 h-5" />
                      <span className="text-sm font-medium">{item.label}</span>
                    </button>
                  );
                })}
              </nav>
              <div className="p-4 border-t border-[#35577D]/30">
                <button onClick={handleLogout} className="w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-gray-400 hover:text-red-400 transition-all">
                  <LogOut className="w-5 h-5" />
                  <span className="text-sm font-medium">Выход</span>
                </button>
              </div>
            </motion.aside>
          </>
        )}
      </AnimatePresence>

      {/* Main Content */}
      <main className={`flex-1 transition-all duration-300 ${sidebarOpen ? 'lg:ml-64' : 'lg:ml-20'}`}>
        {/* Top Bar */}
        <header className="sticky top-0 z-30 bg-[#1a2740]/90 backdrop-blur-xl border-b border-[#35577D]/30 px-6 py-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-4">
              <button
                onClick={() => setMobileOpen(true)}
                className="lg:hidden p-2 hover:bg-white/5 rounded-lg"
              >
                <Menu className="w-5 h-5" />
              </button>
              <button
                onClick={() => setSidebarOpen(!sidebarOpen)}
                className="hidden lg:block p-2 hover:bg-white/5 rounded-lg"
              >
                <Menu className="w-5 h-5" />
              </button>
            </div>

            <div className="flex items-center gap-4">
            </div>
          </div>
        </header>

        {/* Page Content */}
        <div className="p-6">
          <AnimatePresence mode="wait">
            <motion.div
              key={pathname}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              transition={{ duration: 0.2 }}
            >
              {children}
            </motion.div>
          </AnimatePresence>
        </div>
      </main>
    </div>
  );
}

