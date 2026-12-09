import SavingsReport from "@/components/insights/SavingsReport";

export default function DashboardSavingsPage() {
  return <SavingsReport endpoint="/api/dashboard/savings-report" />;
}
