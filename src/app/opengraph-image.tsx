import { ImageResponse } from "next/og";

import { BENCHMARK_RUN, HEADLINE } from "@/lib/marketing/benchmark";

export const alt = `Attentra: top-model answers, up to ${HEADLINE.vsSonnetPct}% lower cost`;
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";
export const runtime = "edge";

export default function OpengraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: "72px 80px",
          background: "linear-gradient(160deg, #fbe8dc 0%, #fffaf4 55%, #ffffff 100%)",
          color: "#191715",
          fontFamily: "sans-serif",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 16, fontSize: 30, fontWeight: 700 }}>
          <div style={{ width: 44, height: 44, borderRadius: 12, background: "#d97745" }} />
          Attentra
        </div>
        <div style={{ display: "flex", flexDirection: "column" }}>
          <div style={{ fontSize: 76, fontWeight: 700, letterSpacing: -2, lineHeight: 1.02 }}>Top-model answers.</div>
          <div style={{ fontSize: 76, fontWeight: 700, letterSpacing: -2, lineHeight: 1.02, color: "#d97745" }}>
            {`Up to ${HEADLINE.vsSonnetPct}% lower cost.`}
          </div>
          <div style={{ marginTop: 28, fontSize: 30, color: "#4a4f4c" }}>One API · many models · smarter routing</div>
        </div>
        <div style={{ display: "flex", justifyContent: "space-between", gap: 32, fontSize: 22, color: "#6b706d" }}>
          <span>OpenAI · Anthropic · Google</span>
          <span>{`Benchmark: ${HEADLINE.vsSonnetPct}% cheaper than always Claude Sonnet 5 · ${BENCHMARK_RUN.measuredOnLabel}`}</span>
        </div>
      </div>
    ),
    size,
  );
}
