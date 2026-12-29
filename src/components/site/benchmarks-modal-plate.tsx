"use client";

import { useEffect, useRef, type MouseEvent, type ReactNode } from "react";

import { CropMarks } from "@/components/ui/crop-marks";
import { cn } from "@/lib/utils";

let activeRootScrollLocks = 0;
let savedRootOverflow = "";

function lockRootScroll(): () => void {
  const root = document.documentElement;
  if (activeRootScrollLocks === 0) {
    savedRootOverflow = root.style.overflow;
    root.style.overflow = "hidden";
  }
  activeRootScrollLocks += 1;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    activeRootScrollLocks = Math.max(0, activeRootScrollLocks - 1);
    if (activeRootScrollLocks === 0) {
      root.style.overflow = savedRootOverflow;
    }
  };
}

interface BenchmarksModalPlateProps {
  open: boolean;
  ariaLabel: string;
  panelClassName: string;
  dataAttr?: "dossier" | "guide";
  onClose: () => void;
  children: ReactNode;
}

export function BenchmarksModalPlate({
  open,
  ariaLabel,
  panelClassName,
  dataAttr,
  onClose,
  children,
}: BenchmarksModalPlateProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const closingFromCleanupRef = useRef(false);
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  });

  useEffect(() => {
    if (!open) return;
    const dialog = dialogRef.current;
    if (!dialog) return;
    const opener =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closingFromCleanupRef.current = false;
    if (!dialog.open) {
      dialog.showModal();
    }
    const releaseScroll = lockRootScroll();

    return () => {
      releaseScroll();
      if (dialog.open) {
        closingFromCleanupRef.current = true;
        dialog.close();
      }
      if (opener && opener.isConnected) {
        opener.focus({ preventScroll: true });
      }
    };
  }, [open]);

  if (!open) return null;

  const requestClose = () => {
    const dialog = dialogRef.current;
    if (dialog?.open) {
      dialog.close();
    } else {
      onCloseRef.current();
    }
  };

  const handleDialogClose = () => {
    if (closingFromCleanupRef.current || dialogRef.current?.open) {
      closingFromCleanupRef.current = false;
      return;
    }
    onCloseRef.current();
  };

  const handleBackdropClick = (event: MouseEvent<HTMLDialogElement>) => {
    if (event.target === event.currentTarget) {
      requestClose();
    }
  };

  return (
    <dialog
      ref={dialogRef}
      aria-label={ariaLabel}
      data-run-dossier-drawer={dataAttr === "dossier" ? "true" : undefined}
      data-inferyard-guide-modal={dataAttr === "guide" ? "true" : undefined}
      onClick={handleBackdropClick}
      onClose={handleDialogClose}
      className="fixed inset-0 m-0 h-dvh max-h-dvh w-screen max-w-screen overflow-hidden overscroll-contain border-0 bg-scrim p-inset-nested-sm text-ink backdrop:bg-transparent open:flex open:items-center open:justify-center sm:p-inset-plate"
    >
      <div
        className={cn(
          "relative flex max-h-full w-full flex-col border border-ink bg-paper",
          panelClassName,
        )}
      >
        <CropMarks />
        {children}
      </div>
    </dialog>
  );
}
