import Image from "next/image";

/**
 * A real screenshot of the product (Playground decision panel: model, cost,
 * saving), captured from demo or synthetic-traffic data, never customer data.
 *
 * PLACEHOLDER: no screenshot has been captured yet, so this renders nothing.
 * To enable it, save an optimised WebP to public/images/ and fill in
 * PRODUCT_SCREENSHOT below (src, intrinsic width/height, descriptive alt).
 */
export const PRODUCT_SCREENSHOT: { src: string; width: number; height: number; alt: string } | null = null;

export default function ProductScreenshot() {
  if (!PRODUCT_SCREENSHOT) return null;
  return (
    <figure className="mx-auto mt-14 max-w-5xl">
      <div className="overflow-hidden rounded-[1.5rem] border border-[var(--color-border)] bg-white shadow-[var(--shadow-lg)]">
        <Image
          src={PRODUCT_SCREENSHOT.src}
          width={PRODUCT_SCREENSHOT.width}
          height={PRODUCT_SCREENSHOT.height}
          alt={PRODUCT_SCREENSHOT.alt}
          sizes="(min-width: 1024px) 1024px, 100vw"
          className="h-auto w-full"
        />
      </div>
      <figcaption className="mt-3 text-center text-xs text-[var(--color-foreground-secondary)]">
        The real Playground: the routing decision, its cost and the saving, for every request.
      </figcaption>
    </figure>
  );
}
