import { SmoothScroll } from '@/components/ui/SmoothScroll';
import { Navbar }  from '@/components/layout/Navbar';
import Footer from '@/components/layout/Footer';
import {
  LazyRoutingEngine,
  LazyMeasuredResults,
  LazyModelFragmentation,
  LazyHowItWorks,
  LazyProductDemo,
  LazyWhyAttentra,
  LazyDeveloperIntegration,
  LazyPricing,
  LazyFinalCTA,
} from '@/components/sections/BelowFold';
import  Hero  from '@/components/sections/Hero';

/*
 * Narrative — one job per section:
 *   Hero (what is it) → RoutingEngine (see it work) → MeasuredResults (proof) → ModelFragmentation (why) → HowItWorks (how) →
 *   ProductDemo (example) → WhyAttentra (benefits) →
 *   DeveloperIntegration (try it) → Pricing (business model) → FinalCTA.
 */
export default function Home() {
  return (
    <SmoothScroll>
      <main className="min-h-screen bg-[var(--color-background)] text-[var(--color-foreground)]">
        <Navbar />
        <Hero />
        <LazyRoutingEngine />
        <LazyMeasuredResults />
        <LazyModelFragmentation />
        <LazyHowItWorks />
        <LazyProductDemo />
        <LazyWhyAttentra />
        <LazyDeveloperIntegration />
        <LazyPricing />
        <LazyFinalCTA />
        <Footer />
      </main>
    </SmoothScroll>
  );
}
