"use client";

import { ArrowUpRight, Globe } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";

import { CropMarks } from "@/components/ui/crop-marks";
import type { Locale } from "@/lib/i18n/config";
import { useLocale } from "@/lib/i18n/context";
import { getContentMessages } from "@/lib/i18n/messages/content";
import { formatSocialHandle, type BlogAuthor } from "@/modules/blog/authors";

function GitHubLogo() {
  return (
    <svg
      viewBox="0 0 24 24"
      width="14"
      height="14"
      fill="currentColor"
      aria-hidden="true"
      className="blog-author-pop__icon"
    >
      <path d="M12 .297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23.96-.267 1.98-.399 3-.405 1.02.006 2.04.138 3 .405 2.28-1.552 3.285-1.23 3.285-1.23.645 1.653.24 2.873.12 3.176.765.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.92.42.36.81 1.096.81 2.22 0 1.606-.015 2.896-.015 3.286 0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12" />
    </svg>
  );
}

function XLogo() {
  return (
    <svg
      viewBox="0 0 24 24"
      width="13"
      height="13"
      fill="currentColor"
      aria-hidden="true"
      className="blog-author-pop__icon"
    >
      <path d="M18.901 1.153h3.68l-8.04 9.19L24 22.846h-7.406l-5.8-7.584-6.638 7.584H.474l8.6-9.83L0 1.154h7.594l5.243 6.932ZM17.61 20.644h2.039L6.486 3.24H4.298Z" />
    </svg>
  );
}

interface SocialItem {
  kind: "github" | "x" | "website";
  label: string;
  handle: string;
  href: string;
}

function collectSocialLinks(author: BlogAuthor, websiteLabel: string): SocialItem[] {
  const links: SocialItem[] = [];
  if (author.github) {
    links.push({
      kind: "github",
      label: "GitHub",
      handle: formatSocialHandle(author.github),
      href: author.github,
    });
  }
  if (author.x) {
    links.push({
      kind: "x",
      label: "X",
      handle: formatSocialHandle(author.x),
      href: author.x,
    });
  }
  if (author.website) {
    links.push({
      kind: "website",
      label: websiteLabel,
      handle: formatSocialHandle(author.website),
      href: author.website,
    });
  }
  return links;
}

function SocialIcon({ kind }: { kind: SocialItem["kind"] }) {
  if (kind === "github") return <GitHubLogo />;
  if (kind === "x") return <XLogo />;
  return <Globe size={13} strokeWidth={1.5} aria-hidden="true" className="blog-author-pop__icon" />;
}

export function BlogAuthorPopover({
  author,
  locale: explicitLocale,
}: {
  author: BlogAuthor;
  locale?: Locale;
}) {
  const contextLocale = useLocale();
  const locale = explicitLocale ?? contextLocale;
  const t = getContentMessages(locale);
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLSpanElement>(null);
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cardId = useId();
  const socials = collectSocialLinks(author, t.blog.authorWebsiteLabel);

  const cancelClose = () => {
    if (closeTimerRef.current) {
      clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  };

  const openNow = () => {
    cancelClose();
    setOpen(true);
  };

  const scheduleClose = () => {
    cancelClose();
    closeTimerRef.current = setTimeout(() => {
      setOpen(false);
      closeTimerRef.current = null;
    }, 150);
  };

  useEffect(() => {
    if (!open) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
      }
    };

    const handlePointerDown = (event: PointerEvent) => {
      if (rootRef.current && (!(event.target instanceof Node) || !rootRef.current.contains(event.target))) {
        setOpen(false);
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    document.addEventListener("pointerdown", handlePointerDown);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      document.removeEventListener("pointerdown", handlePointerDown);
    };
  }, [open]);

  useEffect(() => () => cancelClose(), []);

  return (
    <span
      ref={rootRef}
      className="blog-author-pop"
      data-open={open ? "true" : "false"}
      onMouseEnter={openNow}
      onMouseLeave={scheduleClose}
      onFocus={openNow}
      onBlur={(event) => {
        if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) {
          setOpen(false);
        }
      }}
    >
      <button
        type="button"
        className="blog-author-pop__trigger"
        aria-expanded={open}
        aria-controls={cardId}
        onClick={() => setOpen((prev) => !prev)}
      >
        {author.name}
      </button>

      <div id={cardId} role="region" aria-label={t.blog.authorCardAria} className="blog-author-pop__layer">
        <div className="blog-author-pop__card">
          <CropMarks />

          <div className="blog-author-pop__head">
            <span className="blog-author-pop__name">{author.name}</span>
            {author.role && <span className="blog-author-pop__role">{author.role}</span>}
          </div>

          <p className="blog-author-pop__bio">{author.bio}</p>

          {socials.length > 0 && (
            <ul className="blog-author-pop__links" aria-label={t.blog.authorSocialAria}>
              {socials.map((item) => (
                <li key={item.href}>
                  <a
                    href={item.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="blog-author-pop__link"
                    aria-label={`${item.label} ${item.handle}`}
                  >
                    <SocialIcon kind={item.kind} />
                    <span>{item.handle}</span>
                    <ArrowUpRight size={12} strokeWidth={1.5} aria-hidden="true" />
                    <span className="sr-only">{t.common.opensInNewTabSr}</span>
                  </a>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </span>
  );
}
