import React, { useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  Terminal,
  Zap,
  BarChart3,
  Blocks,
  Bot,
  CandlestickChart,
  Flame,
  Cpu,
  RotateCcw,
  RefreshCw,
  KeyRound,
  FlaskConical,
  ShieldCheck,
} from 'lucide-react';
import { AccountInfo } from '../types';

export type NavTab =
  | 'terminal'
  | 'tpt'
  | 'aicl'
  | 'autobot'
  | 'analysis'
  | 'builder'
  | 'readybots'
  | 'metatrader';

interface TopNavProps {
  activeTab: NavTab;
  onTabChange: (tab: NavTab) => void;
  account: AccountInfo | null;
  onOpenTokenModal: () => void;
  onRefreshBalance?: () => Promise<void>;
  onResetDemoBalance?: () => Promise<{ balance: number; currency: string }>;
}

const NAV_ITEMS: { id: NavTab; label: string; mobileLabel: string; icon: React.ReactNode }[] = [
  { id: 'terminal', label: 'Terminal', mobileLabel: 'Terminal', icon: <Terminal className="h-4 w-4" /> },
  { id: 'tpt', label: 'TpT', mobileLabel: 'TpT', icon: <Flame className="h-4 w-4" /> },
  { id: 'aicl', label: 'AI.CL', mobileLabel: 'AI.CL', icon: <Cpu className="h-4 w-4" /> },
  { id: 'autobot', label: 'AutoBot', mobileLabel: 'AutoBot', icon: <Zap className="h-4 w-4" /> },
  { id: 'analysis', label: 'Analysis', mobileLabel: 'Analysis', icon: <BarChart3 className="h-4 w-4" /> },
  { id: 'builder', label: 'Bot Builder', mobileLabel: 'Builder', icon: <Blocks className="h-4 w-4" /> },
  { id: 'readybots', label: 'Ready Bots', mobileLabel: 'Ready', icon: <Bot className="h-4 w-4" /> },
  { id: 'metatrader', label: 'MetaTrader', mobileLabel: 'MT5', icon: <CandlestickChart className="h-4 w-4" /> },
];

export const TopNav: React.FC<TopNavProps> = ({
  activeTab,
  onTabChange,
  account,
  onOpenTokenModal,
  onRefreshBalance,
  onResetDemoBalance,
}) => {
  const [logoFailed, setLogoFailed] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [resettingDemo, setResettingDemo] = useState(false);
  const [refreshingBal, setRefreshingBal] = useState(false);
  const [menuFeedback, setMenuFeedback] = useState<{
    tone: 'success' | 'error';
    text: string;
  } | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const handleOutsideClick = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [menuOpen]);

  const handleResetDemoClick = async () => {
    if (!onResetDemoBalance || resettingDemo) return;
    setResettingDemo(true);
    setMenuFeedback(null);
    try {
      const result = await onResetDemoBalance();
      setMenuFeedback({
        tone: 'success',
        text: `Demo balance reset to ${result.balance.toLocaleString(undefined, {
          minimumFractionDigits: 2,
          maximumFractionDigits: 2,
        })} ${result.currency}.`,
      });
    } catch (err: any) {
      setMenuFeedback({
        tone: 'error',
        text: err?.message || 'Could not reset Deriv demo account.',
      });
    } finally {
      setResettingDemo(false);
    }
  };

  const handleRefreshClick = async () => {
    if (!onRefreshBalance || refreshingBal) return;
    setRefreshingBal(true);
    setMenuFeedback(null);
    try {
      await onRefreshBalance();
    } catch (err: any) {
      setMenuFeedback({
        tone: 'error',
        text: err?.message || 'Could not refresh balance.',
      });
    } finally {
      setRefreshingBal(false);
    }
  };

  return (
    <>
      <header className="sticky top-0 z-30 border-b border-[#1F2937] bg-[#0B0F17]/95 backdrop-blur-sm">
        <div className="flex h-16 w-full items-center justify-between gap-3 sm:gap-6 px-3 sm:px-6 lg:px-8">
          {/* Zone 1: Brand Logo + OTIVO AI CLOUD */}
          <button
            type="button"
            onClick={() => onTabChange('terminal')}
            className="flex items-center gap-2 text-left text-sm sm:text-lg font-bold tracking-tight text-slate-100 whitespace-nowrap shrink-0 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#ff444f] rounded"
          >
            {!logoFailed ? (
              <img
                src="/logo.png"
                alt="OTIVO AI CLOUD logo"
                referrerPolicy="no-referrer"
                onError={() => setLogoFailed(true)}
                className="h-7 w-7 sm:h-8 sm:w-8 rounded-md object-contain shrink-0"
              />
            ) : (
              <span
                className="flex h-7 w-7 sm:h-8 sm:w-8 items-center justify-center rounded-md border border-[#1F2937] bg-[#111827] font-mono text-xs font-bold text-[#ff444f] shrink-0"
                aria-hidden="true"
              >
                OA
              </span>
            )}
            <span>OTIVO AI CLOUD</span>
          </button>

          {/* Zone 2: Clean single-line text navigation links */}
          <nav className="hidden md:flex items-center gap-6 lg:gap-7" aria-label="Main navigation">
            {NAV_ITEMS.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onTabChange(item.id)}
                  className={`relative py-1 text-sm font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 rounded ${
                    active ? 'text-white' : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {item.label}
                  {active && (
                    <span className="absolute inset-x-0 -bottom-[21px] h-[2px] bg-[#ff444f]" />
                  )}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Navigation Corner — Live Account Balance & Real/Demo Detection OR Single Red Connect Button */}
          <div className="relative flex items-center gap-2 shrink-0" ref={menuRef}>
            {account && account.connected ? (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setMenuFeedback(null);
                    setMenuOpen((prev) => !prev);
                  }}
                  aria-expanded={menuOpen}
                  aria-haspopup="menu"
                  className="flex flex-col items-end rounded-lg px-2.5 py-1 text-right transition-colors hover:bg-[#111827] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                  title={`Connected ${account.accountType} (${account.loginId}) — Click for account options`}
                >
                  <span className="flex items-center gap-1 whitespace-nowrap">
                    <span
                      className={`text-xs font-semibold leading-tight ${
                        account.isVirtual ? 'text-[#f59e0b]' : 'text-[#00a79e]'
                      }`}
                    >
                      {account.isVirtual ? 'Demo account' : 'Real account'}
                    </span>
                    <ChevronDown
                      className={`h-3.5 w-3.5 text-slate-400 transition-transform ${
                        menuOpen ? 'rotate-180' : ''
                      }`}
                      aria-hidden="true"
                    />
                  </span>
                  <span className="font-mono text-xs sm:text-sm font-bold text-white tabular-nums whitespace-nowrap leading-tight mt-0.5">
                    {account.balance.toLocaleString(undefined, {
                      minimumFractionDigits: 2,
                      maximumFractionDigits: 2,
                    })}{' '}
                    {account.currency}
                  </span>
                </button>

                {menuOpen && (
                  <div
                    role="menu"
                    className="absolute right-0 top-full mt-2 w-72 rounded-xl border border-[#1F2937] bg-[#111827] p-3.5 shadow-xl z-50 space-y-3"
                  >
                    <div className="flex items-center justify-between gap-2 border-b border-[#1F2937] pb-2.5">
                      <div className="flex items-center gap-1.5 min-w-0">
                        {account.isVirtual ? (
                          <FlaskConical className="h-4 w-4 text-amber-400 shrink-0" />
                        ) : (
                          <ShieldCheck className="h-4 w-4 text-[#00a79e] shrink-0" />
                        )}
                        <span
                          className={`text-xs font-semibold truncate ${
                            account.isVirtual ? 'text-amber-400' : 'text-[#00a79e]'
                          }`}
                        >
                          {account.isVirtual ? 'Deriv Demo Account' : 'Deriv Real Account'}
                        </span>
                      </div>
                      <span className="font-mono text-[11px] text-slate-400 shrink-0">
                        {account.loginId}
                      </span>
                    </div>

                    <div className="flex items-baseline justify-between">
                      <span className="text-xs text-slate-400">Available Balance</span>
                      <span className="font-mono text-base font-bold text-white tabular-nums">
                        {account.balance.toLocaleString(undefined, {
                          minimumFractionDigits: 2,
                          maximumFractionDigits: 2,
                        })}{' '}
                        <span className="text-xs font-normal text-slate-400">
                          {account.currency}
                        </span>
                      </span>
                    </div>

                    {menuFeedback && (
                      <p
                        className={`rounded-lg border px-2.5 py-2 text-[11px] leading-snug ${
                          menuFeedback.tone === 'success'
                            ? 'border-[#00a79e]/40 bg-[#00a79e]/10 text-[#00a79e]'
                            : 'border-[#ff444f]/40 bg-[#ff444f]/10 text-[#ff444f]'
                        }`}
                      >
                        {menuFeedback.text}
                      </p>
                    )}

                    <div className="space-y-2 pt-0.5">
                      {account.isVirtual && onResetDemoBalance && (
                        <button
                          type="button"
                          onClick={handleResetDemoClick}
                          disabled={resettingDemo}
                          className="w-full flex items-center justify-center gap-2 rounded-lg bg-[#ff444f] px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#e63a44] disabled:opacity-50 whitespace-nowrap"
                        >
                          <RotateCcw
                            className={`h-3.5 w-3.5 ${resettingDemo ? 'animate-spin' : ''}`}
                          />
                          <span>{resettingDemo ? 'Resetting Demo...' : 'Deriv Reset Demo'}</span>
                        </button>
                      )}

                      <div className="grid grid-cols-2 gap-2">
                        {onRefreshBalance && (
                          <button
                            type="button"
                            onClick={handleRefreshClick}
                            disabled={refreshingBal || resettingDemo}
                            className="flex items-center justify-center gap-1.5 rounded-lg border border-[#1F2937] bg-[#0B0F17] px-2.5 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:bg-[#1F2937] disabled:opacity-50 whitespace-nowrap"
                          >
                            <RefreshCw
                              className={`h-3.5 w-3.5 ${refreshingBal ? 'animate-spin' : ''}`}
                            />
                            <span>Refresh</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setMenuOpen(false);
                            onOpenTokenModal();
                          }}
                          className={`flex items-center justify-center gap-1.5 rounded-lg border border-[#1F2937] bg-[#0B0F17] px-2.5 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:bg-[#1F2937] whitespace-nowrap ${
                            onRefreshBalance ? '' : 'col-span-2'
                          }`}
                        >
                          <KeyRound className="h-3.5 w-3.5" />
                          <span>Manage Account</span>
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </>
            ) : (
              <button
                type="button"
                onClick={onOpenTokenModal}
                className="rounded-lg bg-[#ff444f] px-3.5 sm:px-4 py-2 text-xs sm:text-sm font-semibold text-white transition-colors hover:bg-[#e63a44] active:scale-[0.99] whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#ff444f]"
              >
                Connect API Token
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Mobile Fixed Bottom Navigation Bar */}
      <nav
        className="fixed bottom-0 inset-x-0 z-40 grid h-[58px] grid-cols-8 border-t border-[#1F2937] bg-[#0B0F17]/95 backdrop-blur-md md:hidden"
        aria-label="Mobile navigation"
      >
        {NAV_ITEMS.map((item) => {
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onTabChange(item.id)}
              className={`flex flex-col items-center justify-center gap-1 h-full text-[11px] font-medium transition-colors ${
                active ? 'text-[#ff444f]' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {item.icon}
              <span className="truncate max-w-full px-1">{item.mobileLabel}</span>
            </button>
          );
        })}
      </nav>
    </>
  );
};
