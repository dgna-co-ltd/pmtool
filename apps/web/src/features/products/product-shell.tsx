'use client';

import { useTranslations } from 'next-intl';
import { useProduct } from '@pmtool/api-client';
import { Badge } from '@pmtool/ui';
import { Link, usePathname } from '../../i18n/navigation';
import { BackHomeLinksWidget } from '../shell/back-home-links-widget';

const STATUS_VARIANT = {
  ACTIVE: 'success',
  ARCHIVED: 'neutral',
} as const;

export function ProductShell({
  orgSlug,
  productKey,
  children,
}: {
  orgSlug: string;
  productKey: string;
  children: React.ReactNode;
}) {
  const { data: product } = useProduct(orgSlug, productKey);
  const tStatus = useTranslations('products.status');
  const tTabs = useTranslations('products.tabs');
  const pathname = usePathname();
  const base = `/${orgSlug}/products/${productKey}`;

  const tabs = [
    { href: base, label: tTabs('overview') },
    { href: `${base}/research`, label: tTabs('research') },
    { href: `${base}/projects`, label: tTabs('projects') },
  ];

  return (
    <div>
      <BackHomeLinksWidget homeHref={`/${orgSlug}/dashboard`} className="mb-3 print:hidden" />
      {product && (
        <div className="mb-4 flex flex-wrap items-center gap-3">
          <span className="font-mono text-xs font-semibold text-ink-muted">{product.key}</span>
          <h1 className="text-lg font-semibold text-ink-primary">{product.name}</h1>
          <Badge variant={STATUS_VARIANT[product.status]}>{tStatus(product.status)}</Badge>
        </div>
      )}
      <nav
        aria-label={tTabs('overview')}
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
