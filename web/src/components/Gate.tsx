import type { ReactNode } from "react";
import { Link, Navigate } from "react-router-dom";
import type { FeatureId } from "@core/types";
import { FEATURES } from "@core/features";
import { useFeatures } from "@/lib/features";
import { Empty } from "./ui";

/** A page that belongs to an optional feature: shown when it is on, else a note that it is off and where to turn it on. */
export function Gate({ feature, children }: { feature: FeatureId; children: ReactNode }) {
  const f = useFeatures();
  if (!f.loaded) return null;
  if (f.on(feature)) return <>{children}</>;
  const label = FEATURES.find((x) => x.id === feature)?.label ?? feature;
  return (
    <div data-feature-off={feature}>
      <Empty title={`${label} is turned off`}>
        Your data is kept. Turn it on in <Link className="text-accent hover:underline" to="/settings#features">Settings &gt; Features</Link>.
      </Empty>
    </div>
  );
}

/** Where a project opens: Today when it is on, else Explore. */
export function ProjectHome() {
  const f = useFeatures();
  if (!f.loaded) return null;
  return <Navigate to={f.on("today") ? "today" : "explore"} replace />;
}
