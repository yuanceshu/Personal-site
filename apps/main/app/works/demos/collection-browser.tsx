"use client";

import Image from "next/image";
import Link from "next/link";
import { useMemo, useState } from "react";
import { collectionDemos as demos } from "./collection-data";

const allCategory = "全部";

export function CollectionBrowser() {
  const [activeCategory, setActiveCategory] = useState(allCategory);
  const visibleDemos = useMemo(
    () => activeCategory === allCategory ? demos : demos.filter((demo) => demo.collection.category === activeCategory),
    [activeCategory],
  );

  const selectCategory = (category: string) => {
    setActiveCategory(category);
    window.history.replaceState(null, "", category === allCategory ? "#demo-grid" : `#demo-${demos.find((demo) => demo.collection.category === category)?.id ?? "grid"}`);
  };

  return (
    <>
      <nav className="collection-nav" aria-label="Demo 场景导航">
        {[allCategory, ...demos.map((demo) => demo.collection.category)].map((category) => (
          <a
            className={activeCategory === category ? "is-active" : ""}
            href={category === allCategory ? "#demo-grid" : `#demo-${demos.find((demo) => demo.collection.category === category)?.id}`}
            aria-current={activeCategory === category ? "page" : undefined}
            key={category}
            onClick={(event) => { event.preventDefault(); selectCategory(category); }}
          >
            {category}
          </a>
        ))}
      </nav>

      <div className="collection-section-head">
        <div>
          <p className="eyebrow">行业应用 Demo</p>
          <h2>{"这是我遇到的一些行业场景   看看 AI 如何赋能吧"}</h2>
        </div>
        <p>{activeCategory === allCategory ? "在线体验 · 模拟数据" : `${activeCategory} · ${visibleDemos.length} 个场景`}</p>
      </div>

      <section id="demo-grid" key={activeCategory} className="collection-grid" aria-label="行业 Demo 入口" aria-live="polite">
        {visibleDemos.map((demo) => {
          const index = demos.findIndex((item) => item.id === demo.id);
          return (
            <article className="demo-card" id={`demo-${demo.id}`} key={demo.id}>
              <Link prefetch={demo.id === "retail-analysis" ? false : undefined} className="demo-card-link" href={demo.href} aria-label={`${demo.entryLabel}：${demo.title}`}>
                <div className="demo-card-image">
                  <Image src={demo.collection.image} alt={`${demo.title} 场景示意`} fill sizes="(max-width: 800px) 100vw, 50vw" />
                </div>
                <div className="demo-card-content">
                  <p className="demo-card-kicker"><span>{String(index + 1).padStart(2, "0")}</span><span aria-hidden="true">·</span><span className="demo-card-category">{demo.collection.category}</span></p>
                  <h3>{demo.title}</h3>
                  <p className="demo-card-description">{demo.collection.description}</p>
                  <div className="demo-card-features">
                    <p>{demo.featuresLabel}</p>
                    <ul>{demo.collection.features.map((feature) => <li key={feature}>{feature}</li>)}</ul>
                  </div>
                  <span className="demo-card-cta">{demo.entryLabel} <span aria-hidden="true">→</span></span>
                </div>
              </Link>
            </article>
          );
        })}
      </section>
    </>
  );
}
