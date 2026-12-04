import { useBlocker } from '@tanstack/react-router';

export function RecordCommandGuard({
  blocked,
  warnOnUnload = true,
}: {
  blocked: () => boolean;
  warnOnUnload?: boolean;
}) {
  useBlocker({
    shouldBlockFn: ({ current, next }) => current.pathname !== next.pathname && blocked(),
    enableBeforeUnload: warnOnUnload && blocked,
  });
  return null;
}
