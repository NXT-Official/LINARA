import { usePublicMotion } from "@/lib/motion/public-motion";

import { ChatCompare } from "./chat-compare";
import { Contact } from "./contact";
import { DayWalkthrough } from "./day-walkthrough";
import { Faq, FinalCall } from "./faq";
import { Features } from "./features";
import { Hero } from "./hero";
import { Pricing } from "./pricing";
import { Reviews } from "./reviews";
import { SiteFooter } from "./site-footer";
import { SiteNav } from "./site-nav";
import { TaskDemo } from "./task-demo";
import { TwoSides } from "./two-sides";
import { SupportChat } from "@/features/support/components/support-chat";

/**
 * The public home page, built from marketing's landing document of 2026-12-07
 * (one drawing for computers, one for phones; they swap at `lg`). It follows
 * that document, not DESIGN.md.
 */
export function LandingPage() {
  const motion = usePublicMotion("landing");
  return (
    <div
      {...motion}
      className="landing min-h-screen overflow-x-clip bg-ln-page font-sans leading-[1.26] text-ln-ink antialiased"
    >
      <SiteNav />
      <SupportChat />
      <main>
        <Hero />
        <ChatCompare />
        <TaskDemo />
        <Features />
        <DayWalkthrough />
        <TwoSides />
        <Reviews />
        <Pricing />
        <FinalCall />
        <Faq />
        <Contact />
      </main>
      <SiteFooter />
    </div>
  );
}
