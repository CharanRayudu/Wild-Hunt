import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createBrowserRouter, RouterProvider } from "react-router-dom";
import "./index.css";
import Shell from "./shell";
import { AuthProvider, EngagementProvider } from "./lib/auth";
import { LoginPage } from "./pages/LoginPage";
import { SettingsPage } from "./pages/SettingsPage";
import { AuditPage, EngagementsPage, EvidencePage, FindingsPage, KnowledgePage, OverviewPage, ReportsPage, ReviewPage, ScopePage } from "./pages";

const queryClient = new QueryClient({ defaultOptions: { queries: { retry: 1, staleTime: 5000 } } });
const router = createBrowserRouter([
  { path: "/login", element: <LoginPage /> },
  {
    path: "/", element: <Shell />, children: [
      { index: true, element: <OverviewPage /> },
      { path: "engagements", element: <EngagementsPage /> },
      { path: "scope", element: <ScopePage /> },
      { path: "findings", element: <FindingsPage /> },
      { path: "evidence", element: <EvidencePage /> },
      { path: "review", element: <ReviewPage /> },
      { path: "knowledge", element: <KnowledgePage /> },
      { path: "reports", element: <ReportsPage /> },
      { path: "audit", element: <AuditPage /> },
      { path: "settings", element: <SettingsPage /> },
    ],
  },
]);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <AuthProvider><EngagementProvider><RouterProvider router={router} /></EngagementProvider></AuthProvider>
    </QueryClientProvider>
  </StrictMode>,
);
