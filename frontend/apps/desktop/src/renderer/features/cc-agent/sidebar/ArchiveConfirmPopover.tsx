/**
 * ArchiveConfirmPopover — 归档快捷按钮旁的气泡确认
 * ---------------------------------------------------------------------------
 * 取代全局 ConfirmDialog：点击行内 Archive 按钮后，就在按钮下方弹出气泡，展示归档说明
 * （含 worktree 未提交改动 / 绑定自动化的提醒），确认后通过 onConfirm 触发
 * `onAction(id, 'archive-now')`，父层对 archive-now 不再弹全局确认。
 * 点击气泡外部 / Esc 关闭。
 */
import { useEffect, useState } from 'react';
import type { ReactNode, RefObject } from 'react';

import { Button } from '@/components/ui/button';
import { Popover, PopoverAnchor, PopoverContent } from '@/components/ui/popover';
import { archiveConfirmDescription, loadActiveBoundScheduleNames } from '@/features/scheduler/lib/archiveScheduleWarning';
import { useStableTranslation as useTranslation } from '@/hooks/useStableTranslation';
import { resolveWorktreeRemovalPreflight } from '@/lib/worktreeRemovalWarning';

export function ArchiveConfirmPopover({
  open,
  onOpenChange,
  sessionId,
  deviceLinkDeviceId,
  onConfirm,
  anchorRef,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  sessionId: string;
  deviceLinkDeviceId?: string | null;
  onConfirm: () => void;
  /** 锚点：归档按钮本身。不传 children 时用 anchorRef 作为虚拟锚点(菜单入口)。 */
  children?: ReactNode;
  anchorRef?: RefObject<HTMLElement | null>;
}) {
  const { t } = useTranslation();
  const [description, setDescription] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      setDescription(null);
      return undefined;
    }
    let cancelled = false;
    void (async () => {
      const [preflight, schedules] = await Promise.all([
        resolveWorktreeRemovalPreflight(sessionId, deviceLinkDeviceId),
        loadActiveBoundScheduleNames([{ id: sessionId, deviceLinkDeviceId }]).catch(
          () => new Map<string, string[]>(),
        ),
      ]);
      if (cancelled) return;
      setDescription(
        archiveConfirmDescription(t, {
          dirtyWorktree: preflight === 'dirty',
          scheduleNames: schedules.get(sessionId) ?? [],
        }),
      );
    })();
    return () => {
      cancelled = true;
    };
  }, [open, sessionId, deviceLinkDeviceId, t]);

  // Portal 内的 React 事件会冒泡到行的 onClick / 双击重命名，统一拦掉。
  const stop = (e: { stopPropagation: () => void }) => e.stopPropagation();

  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      {anchorRef ? (
        <PopoverAnchor virtualRef={anchorRef as RefObject<HTMLElement>} />
      ) : (
        <PopoverAnchor asChild>
          <span className="inline-flex">{children}</span>
        </PopoverAnchor>
      )}
      <PopoverContent
        align="end"
        side="bottom"
        sideOffset={6}
        className="w-64 p-3"
        onClick={stop}
        onPointerDown={stop}
        onDoubleClick={stop}
        onKeyDown={stop}
        onOpenAutoFocus={(e) => e.preventDefault()}
        // 从菜单进入时,菜单关闭会把焦点还给触发器,不能因此把气泡关掉;点外部仍会关闭。
        onFocusOutside={(e) => e.preventDefault()}
      >
        <div className="text-13 font-medium">{t('ccAgent.sidebar.confirmArchive.title')}</div>
        <p className="mt-1 min-h-[2.5rem] text-12 leading-snug text-muted-foreground">
          {description ?? t('ccAgent.sidebar.confirmArchive.description')}
        </p>
        <div className="mt-3 flex justify-end gap-2">
          <Button
            variant="secondary"
            size="xs"
            type="button"
            onClick={() => onOpenChange(false)}
          >
            {t('ccAgent.sidebar.confirmArchive.cancel')}
          </Button>
          <Button
            variant="secondary"
            tone="danger-surface"
            size="xs"
            type="button"
            disabled={description === null}
            onClick={() => {
              onOpenChange(false);
              onConfirm();
            }}
          >
            {t('ccAgent.sidebar.confirmArchive.confirm')}
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
