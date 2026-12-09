import { parseInsightRange, type InsightRange } from "@/lib/insights/queries";
import { parseSyntheticFilter, type SyntheticFilter } from "@/lib/synthetic";

type SearchParams = Record<string, string | string[] | undefined>;

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

/** Range (?days=7|30|90, default 30) and traffic filter (default real only). */
export function pageRange(searchParams: SearchParams): {
  range: InsightRange;
  days: string;
  synthetic: SyntheticFilter;
  query: string;
} {
  const days = ["7", "30", "90"].includes(one(searchParams.days) ?? "") ? one(searchParams.days)! : "30";
  const parsed = parseInsightRange(new URLSearchParams({ days }));
  const range = parsed.success ? parsed.range : { from: new Date(Date.now() - 30 * 86_400_000), to: new Date() };
  const synthetic = parseSyntheticFilter(one(searchParams.synthetic), "exclude");
  return { range, days, synthetic, query: `days=${days}&synthetic=${synthetic}` };
}
