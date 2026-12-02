'use client';

import { forwardRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { ApiError, useCreateTask } from '@pmtool/api-client';

/**
 * One line to create tasks: type a title, Enter, type the next one. The box clears as soon as a title
 * is sent so a list can be typed out without waiting on the server; a title the server refuses comes
 * back into the box with the reason. Escape (or leaving it empty) hands control back via `onDone`.
 */
export const QuickAddTask = forwardRef<
  HTMLInputElement,
  {
    orgSlug: string;
    projectKey: string;
    parentTaskId?: string;
    /** Creates each task as an action item of this meeting. */
    meetingId?: string;
    placeholder: string;
    autoFocus?: boolean;
    /** Called on Escape, or on blur while empty — used to close a subtask box. */
    onDone?: () => void;
    className?: string;
    style?: React.CSSProperties;
  }
>(function QuickAddTask(
  { orgSlug, projectKey, parentTaskId, meetingId, placeholder, autoFocus, onDone, className, style },
  ref,
) {
  const t = useTranslations('tasks.list');
  const createTask = useCreateTask(orgSlug, projectKey);
  const [title, setTitle] = useState('');
  const [pending, setPending] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    const value = title.trim();
    if (!value) return;
    setTitle('');
    setError(null);
    setPending((n) => n + 1);
    try {
      await createTask.mutateAsync({ title: value.slice(0, 300), parentTaskId, meetingId });
    } catch (err) {
      setTitle((current) => current || value);
      setError(err instanceof ApiError ? err.message : t('createError'));
    } finally {
      setPending((n) => n - 1);
    }
  };

  return (
    <div className={className} style={style}>
      <div className="flex items-center gap-2">
        <span
          aria-hidden="true"
          className="flex h-6 w-6 shrink-0 items-center justify-center text-ink-muted"
        >
          +
        </span>
        <input
          ref={ref}
          autoFocus={autoFocus}
          value={title}
          maxLength={300}
          aria-label={placeholder}
          placeholder={placeholder}
          aria-invalid={error ? true : undefined}
          onChange={(e) => {
            setTitle(e.target.value);
            if (error) setError(null);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
              e.preventDefault();
              void submit();
            }
            if (e.key === 'Escape') {
              setTitle('');
              setError(null);
              e.currentTarget.blur();
              onDone?.();
            }
          }}
          onBlur={() => {
            if (!title.trim()) onDone?.();
          }}
          className="h-8 min-w-0 flex-1 bg-transparent text-sm text-ink-primary outline-none placeholder:text-ink-muted"
        />
        {pending > 0 ? (
          <span role="status" className="shrink-0 text-xs text-ink-muted">
            {t('adding')}
          </span>
        ) : (
          title.trim() && <kbd className="shrink-0 text-xs text-ink-muted">Enter ↵</kbd>
        )}
      </div>
      {error && (
        <p role="alert" className="ml-8 mt-0.5 text-xs text-danger">
          {error}
        </p>
      )}
    </div>
  );
});
