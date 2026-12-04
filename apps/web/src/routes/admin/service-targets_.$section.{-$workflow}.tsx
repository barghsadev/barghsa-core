import { createFileRoute, lazyRouteComponent } from '@tanstack/react-router';
import { SERVICE_WORKFLOW_KEYS } from '@barghsa/shared/admin';
import { RouteErrorBoundary, RouteNotFound } from '../../components/RouteErrorBoundary.js';
import { RouteSkeleton } from '../../components/RouteSkeleton.js';

const Page = lazyRouteComponent(() => import('../../pages/AdminServiceTargetsPage.js'));

function ServiceTargetSection() {
  const { section, workflow: workflowParam } = Route.useParams();
  if (section === 'workflows') {
    const workflow = SERVICE_WORKFLOW_KEYS.find((key) => key === workflowParam);
    if (workflowParam && !workflow) return <RouteNotFound />;
    return <Page key={workflow ?? section} view={section} {...(workflow && { workflow })} />;
  }
  if (section !== 'response-times' && section !== 'escalation') return <RouteNotFound />;
  if (workflowParam && workflowParam !== 'edit' && workflowParam !== 'history')
    return <RouteNotFound />;
  const settingsView = workflowParam ?? 'overview';
  return <Page key={`${section}/${settingsView}`} view={section} settingsView={settingsView} />;
}

export const Route = createFileRoute('/admin/service-targets_/$section/{-$workflow}')({
  component: ServiceTargetSection,
  pendingComponent: () => <RouteSkeleton layout="admin" />,
  errorComponent: RouteErrorBoundary,
});
