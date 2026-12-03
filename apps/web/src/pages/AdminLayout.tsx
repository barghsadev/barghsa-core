import { ConfirmProvider } from '@barghsa/ui';
import { Outlet, useRouteContext } from '@tanstack/react-router';
import {
  Activity,
  BadgeCheck,
  Bell,
  BellOff,
  Bot,
  BriefcaseBusiness,
  ContactRound,
  Cpu,
  FileCheck,
  FilePenLine,
  FileText,
  GitCompareArrows,
  HardDrive,
  KeyRound,
  Layers,
  LayoutDashboard,
  Library,
  LifeBuoy,
  MapPin,
  Package,
  Palette,
  Percent,
  Plug,
  ReceiptText,
  ShieldCheck,
  SlidersHorizontal,
  TicketPercent,
  Timer,
  Upload,
  Users,
  UsersRound,
  Wallet,
  Zap,
  Sun,
  MessagesSquare,
} from 'lucide-react';
import { tWorkspace as t } from '@barghsa/i18n/workspace-admin';
import { t as appText } from '@barghsa/i18n/workspace';
import { shellText } from '@barghsa/i18n/shell';
import { TosBanner } from '../components/TosBanner.js';
import { useLocale } from '../hooks/useLocale.js';
import { AppShell, type NavigationGroup } from '../components/AppShell.js';
import { NotificationBell } from '../components/NotificationBell.js';
import { AdminSettingsLayout } from '../components/AdminSettingsLayout.js';
import { AccountUserProvider } from '../hooks/useAccountUser.js';
import { NavigationProvider, useNavigation } from '../hooks/useNavigation.js';
import { permittedNavigation } from '../lib/navigation-config.js';

export function AdminContextLayout() {
  const { userId, navigation, navigationRevision } = useRouteContext({ from: '/admin' });
  return (
    <AccountUserProvider value={userId}>
      <NavigationProvider configuration={navigation} revision={navigationRevision}>
        <ConfirmProvider>
          <AdminLayout />
        </ConfirmProvider>
      </NavigationProvider>
    </AccountUserProvider>
  );
}

export default function AdminLayout() {
  const locale = useLocale();
  const navigation = useNavigation();
  type NavigationItem = NavigationGroup['items'][number];
  function item(
    to: NavigationItem['to'],
    key: Parameters<typeof t>[0],
    icon: NavigationItem['icon']
  ): NavigationItem {
    return { to, label: t(key, locale), icon };
  }

  const candidates: NavigationGroup[] = [
    {
      label: shellText('overview', locale),
      disclosure: { id: 'overview', icon: LayoutDashboard },
      items: [
        item('/app', 'admin.nav.dashboard', LayoutDashboard),
        { to: '/admin/inbox', label: appText('notifications.nav', locale), icon: Bell },
      ],
    },
    {
      label: shellText('operations', locale),
      disclosure: { id: 'operations', icon: BriefcaseBusiness },
      items: [
        item('/admin/tickets', 'tickets.staffTitle', LifeBuoy),
        item('/admin/contracts', 'admin.nav.contracts', FileText),
        item('/admin/electricity-orders', 'admin.electricityOrders.title', Zap),
        item('/admin/saving-orders', 'admin.nav.saving', Package),
        item('/admin/solar-requests', 'admin.nav.solarDocuments', Sun),
        item('/admin/consultations', 'admin.nav.consultations', MessagesSquare),
        {
          ...item('/admin/solar-postal', 'admin.nav.solarPostal', Package),
          activePath: /^\/admin\/solar-requests\/[^/]+\/postal(?:\/|$)/,
        },
        {
          ...item('/admin/solar-construction', 'admin.nav.solarConstruction', Sun),
          activePath: /^\/admin\/solar-requests\/[^/]+\/construction(?:\/|$)/,
        },
        item('/admin/electricity-increases', 'admin.electricityIncreases.title', Zap),
        item('/admin/electricity-price-adjustments', 'admin.electricityPrice.title', Zap),
        item('/admin/documents', 'admin.nav.documents', FileText),
        item('/admin/reconciliation', 'admin.reconciliation.title', GitCompareArrows),
        item('/admin/service-targets', 'admin.targets.title', Timer),
        item('/admin/staff-teams', 'admin.teams.title', Users),
        item('/admin/failed-notifications', 'admin.notifications.deadLetter.title', BellOff),
        item('/admin/failed-jobs', 'admin.jobs.title', Activity),
        item('/admin/maintenance', 'admin.nav.maintenance', SlidersHorizontal),
        item('/admin/operational-retention', 'admin.retention.title', HardDrive),
      ],
    },
    {
      label: shellText('finance', locale),
      disclosure: { id: 'finance', icon: Wallet },
      items: [
        item('/admin/catalogue', 'admin.catalogue.title', Package),
        item('/admin/invoices', 'admin.nav.invoices', ReceiptText),
        item('/admin/wallet-receipts', 'admin.walletReceipts.nav', Wallet),
        item('/admin/approval-requests', 'admin.approvals.title', BadgeCheck),
        item('/admin/gift-codes', 'admin.gifts.title', TicketPercent),
        item('/admin/vat', 'admin.vat.title', Percent),
        item('/admin/contract-templates', 'admin.templates.title', FileText),
        item('/admin/document-templates', 'admin.nav.documentTemplates', FileText),
        item('/admin/contract-limits', 'admin.contractLimits.title', SlidersHorizontal),
        item('/admin/electricity-rules', 'admin.green.title', Zap),
      ],
    },
    {
      label: shellText('intelligence', locale),
      disclosure: { id: 'intelligence', icon: Bot },
      items: [
        item('/admin/agents', 'admin.agents.title', Bot),
        item('/admin/ai-models', 'admin.aiModels.title', Cpu),
        item('/admin/knowledge-bases', 'admin.kb.title', Library),
        item('/admin/policies', 'admin.policies.title', ShieldCheck),
        item('/admin/agent-slots', 'admin.slots.title', Layers),
      ],
    },
    {
      label: shellText('customers', locale),
      disclosure: { id: 'customers', icon: ContactRound },
      items: [
        item('/admin/crm', 'admin.nav.crmProfiles', ContactRound),
        item('/admin/crm/corrections', 'crm.corrections.title', FilePenLine),
        item('/admin/users', 'admin.staff.title', UsersRound),
        item('/admin/roles', 'admin.nav.roles', KeyRound),
      ],
    },
    {
      label: shellText('configuration', locale),
      disclosure: { id: 'configuration', icon: SlidersHorizontal },
      items: [
        item('/admin/branding', 'admin.nav.branding', Palette),
        item('/admin/geography', 'admin.nav.geography', MapPin),
        item('/admin/tos', 'admin.nav.tos', FileCheck),
        item('/admin/verification', 'admin.nav.verification', ShieldCheck),
        item('/admin/authorization-audit', 'admin.audit.authorization.title', ShieldCheck),
        item('/admin/notifications', 'admin.nav.notifications', Bell),
        item('/admin/providers', 'admin.nav.providers', Plug),
        item('/admin/upload-policies', 'admin.uploadPolicies.title', Upload),
        item('/admin/storage', 'admin.nav.storage', HardDrive),
      ],
    },
  ];
  const groups = permittedNavigation(candidates, navigation, 'staff');
  return (
    <AppShell
      area="admin"
      locale={locale}
      groups={groups}
      navigationUnavailable={!navigation || navigation.area !== 'staff' || !navigation.paths.length}
      actions={<NotificationBell operatingContext="staff" />}
      banners={<TosBanner locale={locale} />}
    >
      <AdminSettingsLayout groups={groups} locale={locale}>
        <Outlet />
      </AdminSettingsLayout>
    </AppShell>
  );
}
