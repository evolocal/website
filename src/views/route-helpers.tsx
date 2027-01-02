import type { ReactNode } from "react";

export function bindPageProps<P extends object>(
  View: (props: P) => ReactNode | Promise<ReactNode>,
  props: NoInfer<P>,
) {
  return function BoundPage() {
    return <View {...props} />;
  };
}
