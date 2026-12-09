"use client";

import dynamic from "next/dynamic";
import { useEffect, useRef, useState, type ComponentType } from "react";

/*
 * Sections under the first screen load their code and mount only when they
 * come within ~one screen of the viewport. Until then a placeholder of about
 * the same height (carrying the anchor id) keeps the page length stable.
 */

function LazyMount({
  id,
  minHeight,
  margin = 300,
  Section,
}: {
  id?: string;
  minHeight: number;
  /** Mount this many px before the placeholder scrolls into view (negative: only once clearly visible). */
  margin?: number;
  Section: ComponentType;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el || mounted) return;
    // Anchor links and old browsers: mount straight away.
    if (typeof IntersectionObserver === "undefined" || (id && window.location.hash === `#${id}`)) {
      setMounted(true);
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setMounted(true);
          io.disconnect();
        }
      },
      { rootMargin: `${margin}px 0px` },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [id, margin, mounted]);

  if (mounted) return <Section />;
  return <div ref={ref} id={id} aria-hidden style={{ minHeight }} />;
}

const RoutingEngineSection = dynamic(() => import("./RoutingEngine"), { ssr: false });
const MeasuredResultsSection = dynamic(() => import("./MeasuredResults"), { ssr: false });
const ModelFragmentationSection = dynamic(() => import("./ModelFragmentation"), { ssr: false });
const HowItWorksSection = dynamic(() => import("./HowItWorks"), { ssr: false });
const ProductDemoSection = dynamic(() => import("./ProductDemo"), { ssr: false });
const WhyAttentraSection = dynamic(() => import("./WhyAttentra"), { ssr: false });
const DeveloperIntegrationSection = dynamic(() => import("./DeveloperIntegration"), { ssr: false });
const PricingSection = dynamic(() => import("./Pricing"), { ssr: false });
const FinalCTASection = dynamic(() => import("./FinalCTA"), { ssr: false });

export const LazyRoutingEngine = () => <LazyMount id="engine" minHeight={900} margin={-80} Section={RoutingEngineSection} />;
export const LazyMeasuredResults = () => <LazyMount id="results" minHeight={760} Section={MeasuredResultsSection} />;
export const LazyModelFragmentation = () => <LazyMount minHeight={700} Section={ModelFragmentationSection} />;
export const LazyHowItWorks = () => <LazyMount id="how-it-works" minHeight={800} Section={HowItWorksSection} />;
export const LazyProductDemo = () => <LazyMount id="product-demo" minHeight={900} Section={ProductDemoSection} />;
export const LazyWhyAttentra = () => <LazyMount minHeight={700} Section={WhyAttentraSection} />;
export const LazyDeveloperIntegration = () => <LazyMount minHeight={800} Section={DeveloperIntegrationSection} />;
export const LazyPricing = () => <LazyMount minHeight={900} Section={PricingSection} />;
export const LazyFinalCTA = () => <LazyMount minHeight={500} Section={FinalCTASection} />;
