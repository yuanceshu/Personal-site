import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { SiteHeader } from "@/components/SiteHeader";
import { experimentDirectory } from "@/content/experiments";
import { getWork } from "@/content/projects/catalog";
import "@/styles/experiments.css";

const title = "AI × 实验";
const intro = "把好奇心做成一些可以试、可以看的小作品。";

export const metadata: Metadata = { title, description: intro };

export default function ExperimentsPage() {
  return (
    <>
      <SiteHeader projectLabel={title} />
      <main className="experiments-page narrow-shell">
        <header className="experiments-page__intro">
          <Link className="experiments-page__back" href="/#experiments">
            <span aria-hidden="true">←</span> 回到首页实验区
          </Link>
          <h1>{title}</h1>
          <p>{intro}</p>
        </header>

        <ul className="experiments-directory" aria-label="实验作品">
          {experimentDirectory.map(({ workId, title, description, image }) => (
            <li key={workId}>
              <Link
                className="experiments-directory__link"
                href={getWork(workId).href}
                aria-labelledby={`${workId}-title`}
                aria-describedby={`${workId}-description`}
              >
                {image && (
                  <div className="experiments-directory__preview">
                    <Image src={image.src} alt={image.alt} fill sizes="(max-width: 640px) 20vw, 8rem" />
                  </div>
                )}
                <div className="experiments-directory__copy">
                  <h2 id={`${workId}-title`}>{title}</h2>
                  <p id={`${workId}-description`}>{description}</p>
                </div>
                <span className="experiments-directory__arrow" aria-hidden="true">→</span>
              </Link>
            </li>
          ))}
        </ul>
      </main>
    </>
  );
}
