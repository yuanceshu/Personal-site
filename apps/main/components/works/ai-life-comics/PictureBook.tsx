"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import type { ComicBook } from "@/content/projects/ai-life-comics";

export function PictureBook({ book }: { book: ComicBook }) {
  const [isOpen, setIsOpen] = useState(false);
  const [pageIndex, setPageIndex] = useState(0);
  const [fitMode, setFitMode] = useState<"page" | "width">("page");
  const dialogRef = useRef<HTMLDialogElement>(null);
  const canvasRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const page = book.pages[pageIndex];
  const cover = book.pages[0];

  useEffect(() => {
    if (!isOpen) return;
    const dialog = dialogRef.current;
    const originalOverflow = document.body.style.overflow;
    dialog?.showModal();
    document.body.style.overflow = "hidden";
    return () => {
      dialog?.close();
      document.body.style.overflow = originalOverflow;
      triggerRef.current?.focus();
    };
  }, [isOpen]);

  useEffect(() => {
    canvasRef.current?.scrollTo({ top: 0, left: 0 });
  }, [pageIndex, fitMode]);

  function open(trigger: HTMLButtonElement) {
    triggerRef.current = trigger;
    setPageIndex(0);
    setFitMode("page");
    setIsOpen(true);
  }

  function move(direction: -1 | 1) {
    setPageIndex((current) => Math.max(0, Math.min(book.pages.length - 1, current + direction)));
  }

  return (
    <section className="comic-book section-pad page-shell" id={`${book.id}-comic`} aria-labelledby="comic-book-title">
      <div className="section-index">新的一本 · 从单页漫画，到多页故事</div>
      <div className="comic-book__grid">
        <button className="comic-reader__stage comic-book__cover" type="button" onClick={(event) => open(event.currentTarget)} aria-label={`翻开绘本《${book.title}》`}>
          <Image src={cover.image} alt={cover.alt} width={cover.width} height={cover.height} sizes="(max-width: 720px) 80vw, 25rem" />
          <span className="comic-reader__open" aria-hidden="true">翻开绘本 <b>↗</b></span>
        </button>
        <div className="comic-book__copy">
          <p className="eyebrow">08 · 朋友与自己的选择</p>
          <h2 id="comic-book-title">{book.title}</h2>
          <p className="comic-book__format">8 页故事 ＋ 1 页番外</p>
          <p className="prose-large">{book.description}</p>
          <button className="primary-link" type="button" onClick={(event) => open(event.currentTarget)}>翻开绘本 <span aria-hidden="true">↗</span></button>
          <p className="comic-book__hint">从封面开始，一页一页慢慢读。</p>
        </div>
      </div>
      {isOpen && (
        <dialog
          ref={dialogRef}
          className="comic-lightbox comic-book-dialog"
          aria-labelledby="comic-book-dialog-title"
          aria-describedby="comic-book-page-label"
          onCancel={(event) => { event.preventDefault(); setIsOpen(false); }}
          onClick={(event) => { if (event.target === event.currentTarget) setIsOpen(false); }}
          onKeyDown={(event) => {
            if (event.key === "Tab") {
              const controls = Array.from(event.currentTarget.querySelectorAll<HTMLElement>("button:not(:disabled), select, [tabindex='0']"));
              const first = controls[0];
              const last = controls.at(-1);
              if (event.shiftKey && document.activeElement === first) {
                event.preventDefault();
                last?.focus();
              } else if (!event.shiftKey && document.activeElement === last) {
                event.preventDefault();
                first?.focus();
              }
            }
            if (event.target instanceof HTMLSelectElement) return;
            if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
              event.preventDefault();
              move(event.key === "ArrowLeft" ? -1 : 1);
            }
          }}
        >
          <div className="comic-lightbox__inner">
            <div className="comic-lightbox__bar">
              <div>
                <p>一本给女儿的漫画</p>
                <h2 id="comic-book-dialog-title">{book.title}</h2>
              </div>
              <button className="comic-lightbox__close" type="button" autoFocus onClick={() => setIsOpen(false)}>关闭 <span aria-hidden="true">×</span></button>
            </div>
            <div ref={canvasRef} className={`comic-lightbox__canvas comic-lightbox__canvas--${fitMode}`} tabIndex={0} role="region" aria-label="绘本画面，可滚动阅读">
              <Image key={page.id} className="comic-lightbox__image" src={page.image} alt={page.alt} width={page.width} height={page.height} sizes={fitMode === "width" ? "min(96vw, 92rem)" : "(max-width: 720px) 100vw, 50rem"} loading="eager" />
            </div>
            <div className="comic-lightbox__footer">
              <p id="comic-book-page-label" aria-live="polite" aria-atomic="true">{page.label}</p>
              <div className="comic-lightbox__controls comic-book__controls">
                <button type="button" disabled={pageIndex === 0} onClick={() => move(-1)}>← 上一页</button>
                <select aria-label="跳转到绘本页面" value={pageIndex} onChange={(event) => setPageIndex(Number(event.target.value))}>
                  {book.pages.map((item, index) => <option key={item.id} value={index}>{item.label}</option>)}
                </select>
                <button className="comic-lightbox__fit" type="button" onClick={() => setFitMode((current) => current === "page" ? "width" : "page")}>{fitMode === "page" ? "按宽阅读" : "查看整页"}</button>
                <button type="button" disabled={pageIndex === book.pages.length - 1} onClick={() => move(1)}>下一页 →</button>
              </div>
            </div>
          </div>
        </dialog>
      )}
    </section>
  );
}
