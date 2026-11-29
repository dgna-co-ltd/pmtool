'use client';

import { useTranslations } from 'next-intl';
import { Button } from '@pmtool/ui';
import { Link, usePathname } from '../../i18n/navigation';
import { BackHomeLinksWidget } from '../shell/back-home-links-widget';
import { useHr } from './use-hr';

export function HrShell({ orgSlug, children }: { orgSlug: string; children: React.ReactNode }) {
  const t = useTranslations('hr');
  const pathname = usePathname();
  const { myRecord } = useHr(orgSlug);
  const base = `/${orgSlug}/people`;
  const tabs = [
    { href: base, label: t('tabs.chart') },
    { href: `${base}/employees`, label: t('tabs.employees') },
    { href: `${base}/departments`, label: t('tabs.departments') },
  ];

  return (
    <div>
      <BackHomeLinksWidget homeHref={`/${orgSlug}/dashboard`} className="mb-3 print:hidden" />
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold text-ink-primary">{t('title')}</h1>
          <p className="text-sm text-ink-secondary">{t('subtitle')}</p>
        </div>
        {myRecord && (
          <Link href={`${base}/employees/${myRecord.id}`}>
            <Button variant="outline" size="sm">
              {t('myProfile')}
            </Button>
          </Link>
        )}
      </div>
      <nav
        aria-label={t('title')}
        className="mb-6 flex gap-1 overflow-x-auto border-b border-line print:hidden"
      >
        {tabs.map((tab) => {
          const active = tab.href === base ? pathname === base : pathname.startsWith(tab.href);
          return (
            <Link
              key={tab.href}
              href={tab.href}
              aria-current={active ? 'page' : undefined}
              className={
                active
                  ? 'shrink-0 whitespace-nowrap border-b-2 border-action-primary px-3 py-2 text-sm font-medium text-ink-primary'
                  : 'shrink-0 whitespace-nowrap border-b-2 border-transparent px-3 py-2 text-sm font-medium text-ink-secondary hover:text-ink-primary'
              }
            >
              {tab.label}
            </Link>
          );
        })}
      </nav>
      {children}
    </div>
  );
}
