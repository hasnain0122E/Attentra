import { prisma } from "@/lib/prisma";
import SettingsForm from "@/components/admin/SettingsForm";
import { PageHeader, Section, Table } from "@/components/admin/ui";
import { requireAdminPage } from "@/lib/admin/request";
import { loadSettingsContext } from "@/lib/admin/settings-context";
import { READ_ONLY_SETTINGS, SECRET_ENV_NAMES, SETTINGS } from "@/lib/settings/registry";
import { effectiveSettings, refreshSettings } from "@/lib/settings/store";

export const dynamic = "force-dynamic";
export const metadata = { title: "Routing settings" };

export default async function AdminSettingsPage() {
  await requireAdminPage();
  await refreshSettings(prisma, { force: true });
  const [context, effective] = [await loadSettingsContext(prisma), effectiveSettings()];

  return (
    <div className="space-y-5">
      <PageHeader
        title="Routing settings"
        description="Console values override env vars on every server within 30 seconds (immediately on this one). Reset returns a setting to its env var, or the code default when the env var is unset."
      />
      <SettingsForm
        definitions={SETTINGS}
        effective={effective}
        models={context.models}
        providers={context.providerNames}
      />
      <div className="grid gap-5 xl:grid-cols-2">
        <Section title="Read-only settings" note="Change these in the deployment environment.">
          <Table
            head={["Setting", "Value"]}
            rows={READ_ONLY_SETTINGS.map((k) => [k, process.env[k]?.trim() || "(code default)"])}
            empty=""
          />
        </Section>
        <Section title="Secrets" note="Only whether each one is set. Values are never shown or editable here.">
          <Table
            head={["Secret", "Set"]}
            rows={SECRET_ENV_NAMES.map((k) => [k, process.env[k]?.trim() ? "yes" : "no"])}
            empty=""
          />
        </Section>
      </div>
    </div>
  );
}
