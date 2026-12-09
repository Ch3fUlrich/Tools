"use client";

/* global HTMLDivElement, HTMLDetailsElement, getComputedStyle, Element, ResizeObserver, KeyboardEvent, MouseEvent, Node */
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import React, { useEffect, useRef } from 'react';
import UserControls from '@/components/layout/UserControls';
import { useAuth } from '@/components/auth/AuthContext';
import { useTranslation } from '@/components/i18n/LanguageProvider';

export default function Header() {
  const siteRef = useRef<HTMLDivElement | null>(null);
  const leftRef = useRef<HTMLDivElement | null>(null);
  const brandRef = useRef<HTMLDivElement | null>(null);
  const navRef = useRef<HTMLElement | null>(null);
  const rightRef = useRef<HTMLDivElement | null>(null);
  const dropdownRef = useRef<HTMLDetailsElement | null>(null);
  const { isAuthenticated } = useAuth();
  const { t } = useTranslation();
  // Marks the current page for assistive tech; without it every nav item sounds
  // identical no matter where you are.
  const pathname = usePathname();

  const closeDropdown = () => dropdownRef.current?.removeAttribute('open');

  // Close the mobile dropdown on outside click or Escape — <details> keeps
  // itself open otherwise, even after navigating.
  useEffect(() => {
    const onPointerDown = (e: MouseEvent) => {
      if (dropdownRef.current?.open && !dropdownRef.current.contains(e.target as Node)) {
        closeDropdown();
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeDropdown();
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  useEffect(() => {
    function compute() {
      if (!siteRef.current || !navRef.current || !brandRef.current || !rightRef.current) return;
      const containerWidth = siteRef.current.clientWidth;
      const brandW = brandRef.current.offsetWidth || 0;
      const rightW = rightRef.current.offsetWidth || 0;
      const navItems = Array.from(navRef.current.querySelectorAll('.nav-item')) as HTMLElement[];

      // compute gap size from computed style
      const navStyle = getComputedStyle(navRef.current as Element);
      const gapValue = navStyle.gap || navStyle.columnGap || '16px';
      const gapSize = parseFloat(gapValue) || 16;
      const totalGaps = gapSize * Math.max(0, navItems.length - 1);

      // approximate emoji width from first item if available
      let emojiW = 40;
      const firstEmoji = navRef.current.querySelector('.nav-emoji') as HTMLElement | null;
      if (firstEmoji) {
        emojiW = firstEmoji.offsetWidth || emojiW;
      }

      const navExtra = 48; // breathing room
      const totalNeededEmoji = brandW + rightW + totalGaps + navItems.length * emojiW + navExtra;

      // Keep the measured collapse point available to CSS/diagnostics.
      try {
        document.documentElement.style.setProperty('--collapse-threshold', `${Math.ceil(totalNeededEmoji)}px`);
      } catch {
        // ignore if not allowed
      }

      // Per-button: decide if the label fits in available per-item width
      const availableForNav = containerWidth - brandW - rightW - totalGaps;
      const availablePerItem = navItems.length > 0 ? availableForNav / navItems.length : 0;

      navItems.forEach((item) => {
        const label = item.querySelector('.nav-label') as HTMLElement | null;
        if (!label) return;
        // include emoji width + label + horizontal padding allowance when deciding
        const needed = (label.scrollWidth || 0) + emojiW + 24; // padding allowance
        if (availablePerItem < needed) {
          item.setAttribute('data-collapse', 'true');
        } else {
          item.removeAttribute('data-collapse');
        }
      });
    }

    // initial compute
    compute();

    // re-run compute shortly after mount to let fonts and layout settle
    const t1 = window.setTimeout(compute, 50);
    const t2 = window.setTimeout(compute, 250);

    const ro = new ResizeObserver(() => compute());
    if (siteRef.current) ro.observe(siteRef.current);
    if (navRef.current) ro.observe(navRef.current);
    if (rightRef.current) ro.observe(rightRef.current);
    if (brandRef.current) ro.observe(brandRef.current);

    window.addEventListener('resize', compute);
    return () => {
      ro.disconnect();
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      window.removeEventListener('resize', compute);
    };
  }, []);

  return (
    <header
      className="w-full backdrop-blur-md animate-fade-in-down"
      style={{
        background: 'var(--header-bg)',
        borderBottom: '1px solid var(--header-border)',
        boxShadow: 'var(--header-shadow)',
      }}
    >
      <div ref={siteRef} className="header-container flex items-center justify-between gap-4 py-0 h-14">
        <div ref={leftRef} className="flex items-center gap-4 flex-1 min-w-0">
          <Link href="/" className="flex items-center gap-3 no-underline hover:shadow-lg transition-all duration-300 h-full group">
            <div ref={brandRef} className="btn-brand group-hover:rotate-12 transition-transform duration-300" aria-hidden>
              <span className="inline-block text-2xl leading-none align-middle -tracking-tighter">🧰</span>
            </div>
          </Link>

          <nav ref={navRef} className="nav-responsive desktop-only flex-1 items-stretch gap-4 min-w-0 h-full">
            <Link
              aria-current={pathname === "/tools/dice" ? "page" : undefined} 
              href="/tools/dice" 
              className={`nav-item inline-flex items-center justify-center flex-1 h-full px-4 btn-nav text-sm no-underline group`} 
              aria-label="Dice"
            >
              <span className="nav-emoji group-hover:animate-bounce-subtle transition-transform duration-300">🎲</span>
              <span className="nav-label truncate">{t('nav.dice')}</span>
            </Link>
            <Link
              aria-current={pathname === "/tools/fat-loss" ? "page" : undefined} 
              href="/tools/fat-loss" 
              className={`nav-item inline-flex items-center justify-center flex-1 h-full px-4 btn-nav text-sm no-underline group`} 
              aria-label="Fat"
            >
              <span className="nav-emoji group-hover:animate-bounce-subtle transition-transform duration-300">🏋️</span>
              <span className="nav-label truncate">{t('nav.fatLoss')}</span>
            </Link>
            <Link
              aria-current={pathname === "/tools/n26" ? "page" : undefined}
              href="/tools/n26"
              className={`nav-item inline-flex items-center justify-center flex-1 h-full px-4 btn-nav text-sm no-underline group`}
              aria-label="N26"
            >
              <span className="nav-emoji group-hover:animate-bounce-subtle transition-transform duration-300">🏦</span>
              <span className="nav-label truncate">{t('nav.n26')}</span>
            </Link>
            <Link
              aria-current={pathname === "/tools/bloodlevel" ? "page" : undefined} 
              href="/tools/bloodlevel" 
              className={`nav-item inline-flex items-center justify-center flex-1 h-full px-4 btn-nav text-sm no-underline group`} 
              aria-label="Blood Level"
            >
              <span className="nav-emoji group-hover:animate-bounce-subtle transition-transform duration-300">🧪</span>
              <span className="nav-label truncate">{t('nav.bloodLevel')}</span>
            </Link>
            <Link
              aria-current={pathname === "/tools/timeline" ? "page" : undefined}
              href="/tools/timeline"
              className={`nav-item inline-flex items-center justify-center flex-1 h-full px-4 btn-nav text-sm no-underline group`}
              aria-label="Timeline Builder"
            >
              <span className="nav-emoji group-hover:animate-bounce-subtle transition-transform duration-300">🧭</span>
              <span className="nav-label truncate">{t('nav.timeline')}</span>
            </Link>
            <Link
              aria-current={pathname === "/tools/training" ? "page" : undefined}
              href="/tools/training"
              className={`nav-item inline-flex items-center justify-center flex-1 h-full px-4 btn-nav text-sm no-underline group`}
              aria-label="Training Tracker"
            >
              <span className="nav-emoji group-hover:animate-bounce-subtle transition-transform duration-300">💪</span>
              <span className="nav-label truncate">{t('nav.training')}</span>
            </Link>
            <Link
              aria-current={pathname === "/tools/elterngeld" ? "page" : undefined}
              href="/tools/elterngeld"
              className={`nav-item inline-flex items-center justify-center flex-1 h-full px-4 btn-nav text-sm no-underline group`}
              aria-label="Elterngeld Optimizer"
            >
              <span className="nav-emoji group-hover:animate-bounce-subtle transition-transform duration-300">🍼</span>
              <span className="nav-label truncate">{t('nav.elterngeld')}</span>
            </Link>
            <Link
              aria-current={pathname === "/tools/ebay-seller" ? "page" : undefined}
              href="/tools/ebay-seller"
              className={`nav-item inline-flex items-center justify-center flex-1 h-full px-4 btn-nav text-sm no-underline group`}
              aria-label="eBay Seller Studio"
            >
              <span className="nav-emoji group-hover:animate-bounce-subtle transition-transform duration-300">🏷️</span>
              <span className="nav-label truncate">{t('nav.ebaySeller')}</span>
            </Link>
          </nav>
        </div>

        <div ref={rightRef} className="flex items-center gap-3">
          {/* UserControls handles theme toggle and sign-in/profile swapping on the client */}
          <UserControls />

          {/* Enhanced mobile overflow: dropdown */}
          <div className="mobile-dropdown mobile-only" style={{position:'relative'}}>
            <details ref={dropdownRef}>
              <summary
                className="list-none rounded-lg transition-colors duration-200 cursor-pointer"
                style={{padding:'0.5rem 0.75rem', display:'block'}}
                aria-haspopup="true"
                aria-label={t('common.openMenu')}
              >
                <svg aria-hidden="true" width="20" height="20" fill="none" stroke="currentColor" viewBox="0 0 24 24" style={{width:20,height:20,color:'var(--fg)'}}>
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 12h16M4 18h16" />
                </svg>
              </summary>
              <div className="popup-panel animate-scale-in" style={{position:'absolute', right:0, top:'calc(100% + 0.5rem)', width:240, padding:'0.5rem', zIndex:100}}>
                <div className="uppercase tracking-wider" style={{padding:'0.5rem 0.75rem', fontSize:'0.75rem', fontWeight:700, color:'var(--muted)'}}>
                  {t('common.tools')}
                </div>
                <Link href="/tools/dice" onClick={closeDropdown} className="btn-ghost block w-full text-left no-underline rounded-lg transition-colors duration-200" style={{padding:'0.625rem 0.75rem', fontSize:'0.875rem', color:'var(--fg)'}}>
                  <span className="mr-3">🎲</span>{t('tools.dice.title')}
                </Link>
                <Link href="/tools/fat-loss" onClick={closeDropdown} className="btn-ghost block w-full text-left no-underline rounded-lg transition-colors duration-200" style={{padding:'0.625rem 0.75rem', fontSize:'0.875rem', color:'var(--fg)'}}>
                  <span className="mr-3">🏋️</span>{t('tools.fatLoss.title')}
                </Link>
                <Link href="/tools/n26" onClick={closeDropdown} className="btn-ghost block w-full text-left no-underline rounded-lg transition-colors duration-200" style={{padding:'0.625rem 0.75rem', fontSize:'0.875rem', color:'var(--fg)'}}>
                  <span className="mr-3">🏦</span>{t('tools.n26.title')}
                </Link>
                <Link href="/tools/bloodlevel" onClick={closeDropdown} className="btn-ghost block w-full text-left no-underline rounded-lg transition-colors duration-200" style={{padding:'0.625rem 0.75rem', fontSize:'0.875rem', color:'var(--fg)'}}>
                  <span className="mr-3">🧪</span>{t('tools.bloodLevel.title')}
                </Link>
                <Link href="/tools/timeline" onClick={closeDropdown} className="btn-ghost block w-full text-left no-underline rounded-lg transition-colors duration-200" style={{padding:'0.625rem 0.75rem', fontSize:'0.875rem', color:'var(--fg)'}}>
                  <span className="mr-3">🧭</span>{t('tools.timeline.title')}
                </Link>
                <Link href="/tools/training" onClick={closeDropdown} className="btn-ghost block w-full text-left no-underline rounded-lg transition-colors duration-200" style={{padding:'0.625rem 0.75rem', fontSize:'0.875rem', color:'var(--fg)'}}>
                  <span className="mr-3">💪</span>{t('tools.training.title')}
                </Link>
                <Link href="/tools/elterngeld" onClick={closeDropdown} className="btn-ghost block w-full text-left no-underline rounded-lg transition-colors duration-200" style={{padding:'0.625rem 0.75rem', fontSize:'0.875rem', color:'var(--fg)'}}>
                  <span className="mr-3">🍼</span>{t('tools.elterngeld.title')}
                </Link>
                <Link href="/tools/ebay-seller" onClick={closeDropdown} className="btn-ghost block w-full text-left no-underline rounded-lg transition-colors duration-200" style={{padding:'0.625rem 0.75rem', fontSize:'0.875rem', color:'var(--fg)'}}>
                  <span className="mr-3">🏷️</span>{t('tools.ebaySeller.title')}
                </Link>
                <div style={{margin:'0.5rem 0', borderTop:'1px solid var(--card-border)'}}></div>
                <Link href="/auth" onClick={closeDropdown} className="btn-ghost block w-full text-left no-underline rounded-lg transition-colors duration-200" style={{padding:'0.625rem 0.75rem', fontSize:'0.875rem', color:'var(--fg)'}}>
                  <span className="mr-3">{isAuthenticated ? '👤' : '🔐'}</span>
                  {isAuthenticated ? t('common.profile') : t('common.signIn')}
                </Link>
              </div>
            </details>
          </div>
        </div>
      </div>
    </header>
  );
}
