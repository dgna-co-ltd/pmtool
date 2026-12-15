'use client';

import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { createPortal } from 'react-dom';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '../../lib/cn';
import { useAimCell } from '../../lib/pointer-aim';

const avatarVariants = cva(
  'inline-flex shrink-0 items-center justify-center rounded-full bg-action-primary font-semibold text-ink-on-primary overflow-hidden',
  {
    variants: {
      size: {
        sm: 'h-8 w-8 text-xs',
        md: 'h-10 w-10 text-sm',
        lg: 'h-14 w-14 text-base',
      },
    },
    defaultVariants: { size: 'md' },
  },
);

const avatarSizes = { sm: 'h-8 w-8', md: 'h-10 w-10', lg: 'h-14 w-14' } as const;

export interface AvatarProps extends VariantProps<typeof avatarVariants> {
  name: string;
  src?: string | null;
  /** Mascot character id (e.g. "fox"). When set it replaces the photo and the initials: every person is shown the same way everywhere. */
  character?: string | null;
  /** When true and `character` is set, the character's eyes follow the cursor (the effect the Gantt timeline's assignee icons use) instead of always facing forward. Opt-in: a page full of avatars all tracking the pointer at once would be noisy, so this is for the handful of places — like a leaderboard — where one or two characters take the spotlight. */
  animated?: boolean;
  /** Hover text, when it should say more than the name (e.g. "Name — Assignee"). Defaults to the name. */
  tooltip?: string;
  className?: string;
}

function initialsFrom(name: string): string {
  const parts = name.trim().split(/\s+/);
  const first = parts[0]?.[0] ?? '';
  const last = parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? '') : '';
  return (first + last).toUpperCase();
}

type TipPosition = { x: number; y: number } | null;

/** Hover handlers that place a name tooltip above the avatar. Touch is left out: a tap should do what the avatar's parent does. */
function useNameTip() {
  const [tip, setTip] = useState<TipPosition>(null);
  const handlers = {
    onPointerEnter: (e: PointerEvent<HTMLElement>) => {
      if (e.pointerType === 'touch') return;
      const box = e.currentTarget.getBoundingClientRect();
      setTip({ x: box.left + box.width / 2, y: box.top });
    },
    onPointerLeave: () => setTip(null),
  };
  return { tip, hide: () => setTip(null), handlers };
}

/** The person's name over the avatar, portaled so a list or card that clips overflow does not cut it off. */
function NameTip({ name, tip, hide }: { name: string; tip: TipPosition; hide: () => void }) {
  useEffect(() => {
    if (!tip) return;
    // The tooltip is fixed to where the avatar was, so it goes away once the page moves.
    window.addEventListener('scroll', hide, true);
    return () => window.removeEventListener('scroll', hide, true);
  }, [tip, hide]);
  if (!tip || typeof document === 'undefined') return null;
  return createPortal(
    <span
      role="tooltip"
      className="pointer-events-none fixed z-[100] -translate-x-1/2 -translate-y-full whitespace-nowrap rounded-md bg-ink-primary px-2 py-1 text-xs font-medium text-surface shadow-lg"
      style={{ left: tip.x, top: tip.y - 6 }}
    >
      {name}
    </span>,
    document.body,
  );
}

function AnimatedCharacter({
  name,
  character,
  size,
  className,
  tipHandlers,
}: {
  name: string;
  character: string;
  size: AvatarProps['size'];
  className?: string;
  tipHandlers: ReturnType<typeof useNameTip>['handlers'];
}) {
  const ref = useRef<HTMLSpanElement>(null);
  const cell = useAimCell(ref);
  return (
    <span
      ref={ref}
      {...tipHandlers}
      role="img"
      aria-label={name}
      className={cn(
        'inline-flex shrink-0 overflow-hidden rounded-full bg-surface-subtle',
        avatarSizes[size ?? 'md'],
        className,
      )}
      style={{
        backgroundImage: `url(/mascots/${character}-directions.webp)`,
        backgroundSize: '300% 300%',
        // background-size 300% makes each sprite cell a clean 0/50/100% step on both axes.
        backgroundPosition: `${(cell % 3) * 50}% ${Math.floor(cell / 3) * 50}%`,
        backgroundRepeat: 'no-repeat',
      }}
    />
  );
}

/** A person's picture: their mascot character, photo or initials. Hovering it shows their name. */
export function Avatar(props: AvatarProps) {
  const { tip, hide, handlers } = useNameTip();
  return (
    <>
      <AvatarFace {...props} tipHandlers={handlers} />
      <NameTip name={props.tooltip ?? props.name} tip={tip} hide={hide} />
    </>
  );
}

function AvatarFace({
  name,
  src,
  character,
  size,
  className,
  animated,
  tipHandlers,
}: AvatarProps & { tipHandlers: ReturnType<typeof useNameTip>['handlers'] }) {
  if (character) {
    if (animated) {
      return (
        <AnimatedCharacter
          name={name}
          character={character}
          size={size}
          className={className}
          tipHandlers={tipHandlers}
        />
      );
    }
    return (
      <span
        {...tipHandlers}
        role="img"
        aria-label={name}
        className={cn(
          'inline-flex shrink-0 overflow-hidden rounded-full bg-surface-subtle',
          avatarSizes[size ?? 'md'],
          className,
        )}
        style={{
          backgroundImage: `url(/mascots/${character}-directions.webp)`,
          // 300% makes each cell of the 3x3 direction sheet a clean 0/50/100% step; 50% 50% is the centre cell, looking straight ahead.
          backgroundSize: '300% 300%',
          backgroundPosition: '50% 50%',
          backgroundRepeat: 'no-repeat',
        }}
      />
    );
  }
  return (
    <span {...tipHandlers} className={cn(avatarVariants({ size }), className)}>
      {src ? (
        <img src={src} alt={name} className="h-full w-full object-cover" />
      ) : (
        <>
          <span aria-hidden="true">{initialsFrom(name)}</span>
          <span className="sr-only">{name}</span>
        </>
      )}
    </span>
  );
}
