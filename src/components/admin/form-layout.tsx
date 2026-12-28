import type { ReactNode } from "react";

import { SectionHeading } from "@/components/ui/section-heading";
import { cn } from "@/lib/utils";

export function EditLayout({ form, side }: { form: ReactNode; side: ReactNode }) {
  return (
    <div className="grid items-start gap-12 lg:grid-cols-[minmax(0,1fr)_20rem] lg:gap-rel-section">
      <div className="min-w-0 space-y-9">{form}</div>
      <aside className="space-y-8 border-t border-rule pt-rel-section lg:sticky lg:top-[var(--layout-sticky-top)] lg:border-t-0 lg:border-s lg:ps-rel-section lg:pt-0">
        {side}
      </aside>
    </div>
  );
}

interface EditHeaderContextProps {
  meta?: ReactNode;
  breadcrumb?: ReactNode;
}

interface EditHeaderActionsProps {
  actions?: ReactNode;
  links?: ReactNode;
}

interface EditHeaderProps extends EditHeaderContextProps, EditHeaderActionsProps {
  title: ReactNode;
}

export function EditHeader({ title, meta, actions, links, breadcrumb }: EditHeaderProps) {
  const trailing = links || actions;

  return (
    <header className="mb-8 flex flex-col gap-rel-cluster border-b border-rule-strong pb-6 sm:flex-row sm:items-start sm:justify-between">
      <div className="min-w-0">
        {breadcrumb && (
          <div className="mb-rel-tight font-mono text-xs leading-5 tracking-[0.06em] text-ink-3">
            {breadcrumb}
          </div>
        )}
        <h1 className="font-display text-[32px] leading-[1.15] font-semibold tracking-[-0.015em] text-balance">
          {title}
        </h1>
        {meta && <p className="mt-2 font-mono text-[13px] leading-6 text-ink-3">{meta}</p>}
      </div>
      {trailing && (
        <div className="flex shrink-0 flex-wrap items-center gap-rel-tight sm:justify-end">
          {links}
          {actions}
        </div>
      )}
    </header>
  );
}

export function EditStickyFooter({
  children,
  leading,
  className,
}: {
  children: ReactNode;
  leading?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "sticky bottom-0 z-10 flex items-center gap-rel-group border-t border-rule bg-paper py-3",
        leading ? "justify-between" : "justify-end",
        className,
      )}
    >
      {leading && <div className="min-w-0 text-xs text-ink-3">{leading}</div>}
      <div className="flex shrink-0 items-center gap-rel-group">{children}</div>
    </div>
  );
}

export function PageTitle({ title, note, actions }: { title: ReactNode; note?: ReactNode; actions?: ReactNode }) {
  return <SectionHeading as="h1" compact title={title} note={note} actions={actions} />;
}
