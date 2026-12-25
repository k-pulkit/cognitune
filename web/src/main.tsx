import "@fontsource-variable/jetbrains-mono";
import "@fontsource-variable/source-serif-4/opsz.css";
import "@fontsource-variable/source-serif-4/opsz-italic.css";
import { applyReadingFont } from "./lib/theme";
import "./index.css";
import { lazy, StrictMode, Suspense, useEffect } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { HelpPage } from "@/pages/Help";
import { createBrowserRouter, isRouteErrorResponse, Navigate, Outlet, RouterProvider, useParams, useRouteError } from "react-router-dom";
import { Shell } from "./components/Shell";
import { Empty, Button } from "./components/ui";
import { EmbedBridge } from "./lib/embed";
import { reportError, reportUncaught } from "./lib/report";
import { AskBar } from "@/components/AskBar";
import { ProjectProvider } from "./lib/project";
import { Gate, ProjectHome } from "./components/Gate";
import { ProjectsPage } from "./pages/Projects";
import { ExplorePage } from "./pages/Explore";
import { ChangesPage } from "./pages/Changes";
import { LibraryPage } from "./pages/Library";
import { LensPage } from "./pages/Lens";
import { QuizPage } from "./pages/Quiz";
import { ProgressPage } from "./pages/Progress";
import { SettingsPage } from "./pages/Settings";
import { TodayPage } from "./pages/Today";
import { ReviewPage } from "./pages/Review";
import { TeachPage } from "./pages/Teach";
import { TutorPage } from "./pages/Tutor";
import { WalkPage } from "./pages/Walk";
import { HuntPage } from "./pages/Hunt";
import { PathPage, PathsPage } from "./pages/Paths";
import { GuideOpenPage } from "./pages/GuideOpen";

// The map pulls in d3-force; load it only when opened.
const MapPage = lazy(() => import("./pages/Map").then((m) => ({ default: m.MapPage })));

// The editor (CodeMirror + languages) is big; load it only on the practice page.
const PracticePage = lazy(() => import("./pages/Practice").then((m) => ({ default: m.PracticePage })));

applyReadingFont();
reportUncaught();

const qc = new QueryClient({ defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: false } } });

function NotFound() {
  return (
    <Empty title="Project not found" action={<Button onClick={() => (location.href = "/")}>Back to projects</Button>}>
      It may have been removed from the list. Open its folder again.
    </Empty>
  );
}

function ProjectRoute() {
  const { pid = "" } = useParams();
  return (
    <ProjectProvider key={pid} pid={pid} fallback={<NotFound />}>
      <Outlet />
      <AskBar />
    </ProjectProvider>
  );
}

/** A page that threw while drawing: say so, send it to the server log, and offer a reload. */
function PageError() {
  const error = useRouteError();
  const message = isRouteErrorResponse(error) ? `${error.status} ${error.statusText}` : error instanceof Error ? error.message : String(error);
  useEffect(() => reportError("page", error), [error]);
  return (
    <Empty title="This page broke" action={<Button onClick={() => location.reload()}>Reload</Button>}>
      <span className="break-words font-mono text-xs">{message}</span>
      <br />
      The error is in the server log (in VS Code: Output, then cognitune).
    </Empty>
  );
}

const router = createBrowserRouter([
  {
    element: <><Shell /><EmbedBridge /></>,
    errorElement: <PageError />, // the shell itself broke
    children: [{
      errorElement: <PageError />, // a page broke: keep the shell around it
      children: [
        { path: "/", element: <ProjectsPage /> },
        { path: "/settings", element: <SettingsPage /> },
        { path: "/help", element: <HelpPage /> },
        {
          path: "/p/:pid",
          element: <ProjectRoute />,
          children: [
            { index: true, element: <ProjectHome /> },
            { path: "today", element: <Gate feature="today"><TodayPage /></Gate> },
            { path: "explore", element: <ExplorePage /> },
            { path: "review", element: <Gate feature="review"><ReviewPage /></Gate> },
            { path: "map", element: <Gate feature="map"><Suspense fallback={null}><MapPage /></Suspense></Gate> },
            { path: "paths", element: <Gate feature="paths"><PathsPage /></Gate> },
            { path: "paths/:id", element: <Gate feature="paths"><PathPage /></Gate> },
            { path: "teach/:id", element: <Gate feature="teach"><TeachPage /></Gate> },
            { path: "tutor/:id", element: <Gate feature="tutor"><TutorPage /></Gate> },
            { path: "walk/:id", element: <Gate feature="walk"><WalkPage /></Gate> },
            { path: "hunt/:id", element: <Gate feature="hunt"><HuntPage /></Gate> },
            { path: "changes", element: <ChangesPage /> },
            { path: "library", element: <LibraryPage /> },
            { path: "progress", element: <Gate feature="progress"><ProgressPage /></Gate> },
            { path: "lens/:id", element: <LensPage /> },
            { path: "guide/:id", element: <GuideOpenPage /> },
            { path: "quiz/:id", element: <Gate feature="quiz"><QuizPage /></Gate> },
            { path: "practice/:id", element: <Gate feature="practice"><Suspense fallback={null}><PracticePage /></Suspense></Gate> },
          ],
        },
        { path: "*", element: <Empty title="Page not found" /> },
      ],
    }],
  },
]);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={qc}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  </StrictMode>,
);
