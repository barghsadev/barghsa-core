import { createFileRoute, notFound } from '@tanstack/react-router';
import { ElectricityOrderDetailsPage } from '../../../pages/ElectricityOrderDetailsPage.js';
import { RouteSkeleton } from '../../../components/RouteSkeleton.js';
import { RouteErrorBoundary } from '../../../components/RouteErrorBoundary.js';

export const Route = createFileRoute('/_app/electricity/orders/$orderId_/increases/$action')({
  beforeLoad: ({ params }) => {
    if (params.action !== 'new' && params.action !== 'sign') throw notFound();
  },
  component: OrderIncreaseRoute,
  pendingComponent: () => <RouteSkeleton />,
  errorComponent: RouteErrorBoundary,
});

function OrderIncreaseRoute() {
  const { orderId, action } = Route.useParams();
  const navigate = Route.useNavigate();
  if (action === 'sign')
    return <ElectricityOrderDetailsPage key={action} orderId={orderId} increaseSigning />;
  return (
    <ElectricityOrderDetailsPage
      key={action}
      orderId={orderId}
      onIncreaseRequestComplete={() => {
        void navigate({ to: '/electricity/orders/$orderId', params: { orderId }, replace: true });
      }}
    />
  );
}
