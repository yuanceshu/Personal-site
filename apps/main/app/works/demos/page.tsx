import type { Metadata } from "next";
import Link from "next/link";
import { SiteHeader } from "@/components/SiteHeader";
import { CollectionBrowser } from "./collection-browser";
import "@/styles/projects/demos/collection.css";

export const metadata: Metadata = {
  title: "行业 Demo 集",
  description: "按真实任务找到合适的行业 Demo，或前往 AI 工作台创建自己的场景。",
};

export default function DemosPage() {
  return (
    <div className="demo-collection">
      <SiteHeader projectLabel="作品 / 行业 Demo 集" />
      <main id="main-content" className="collection-shell">
        <CollectionBrowser />

        <section className="workbench-callout" aria-labelledby="workbench-title">
          <div className="workbench-callout-copy">
            <p className="eyebrow">还没有找到合适的场景？</p>
            <h2 id="workbench-title">去 AI 工作台，做一个属于你的 Demo。</h2>
            <p>描述你想优化的工作或服务，系统会帮你梳理需求、判断 AI 适配性，生成可继续迭代的方案草稿。</p>
          </div>
          <Link className="workbench-link" href="/works/ai-solution-lab">
            打开 AI 工作台 <span aria-hidden="true">↗</span>
          </Link>
        </section>

        <aside className="collection-note">
          <strong>动手试过，方知深浅</strong>
          <p>所有 Demo 均保留完整的输入、推理、判断与人工确认链路；页面内所有业务数据、金额与交易均为模拟。</p>
        </aside>
      </main>
      <footer className="collection-footer collection-shell">
        <span>PERSONAL LAB / 持续试验，持续留下作品。</span>
        <Link href="/">回到个人作品站 <span aria-hidden="true">↗</span></Link>
      </footer>
    </div>
  );
}
