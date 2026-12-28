import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Empty, ErrorView, RoleRestricted } from "./StateViews";
import { PaginationBar } from "./PaginationBar";
import { ApiError } from "../lib/types";

describe("state views and pagination completeness", () => {
  it("renders an honest empty state", () => {
    render(<Empty title="No findings" hint="Nothing is fabricated" />);
    expect(screen.getByText("No findings")).toBeInTheDocument();
    expect(screen.getByText("Nothing is fabricated")).toBeInTheDocument();
  });

  it("distinguishes permission denied, authentication required, and offline", () => {
    const { rerender } = render(<ErrorView error={new ApiError(403, "role operator may not ReadAudit")} />);
    expect(screen.getByText("Permission denied")).toBeInTheDocument();

    rerender(<ErrorView error={new ApiError(403, "invalid bearer token")} />);
    expect(screen.getByText("Authentication required")).toBeInTheDocument();

    rerender(<ErrorView error={new ApiError(0, "Backend service is unreachable.")} />);
    expect(screen.getByText("Backend offline")).toBeInTheDocument();
  });

  it("renders role-restricted explanation", () => {
    render(<RoleRestricted area="Audit History" requiredRoles="security_architect, supervisor" currentRole="operator" />);
    expect(screen.getByText("Audit History is restricted by role")).toBeInTheDocument();
    expect(screen.getByText(/operator/)).toBeInTheDocument();
  });

  it("displays explicit truncation vs complete record indicators", () => {
    const { rerender } = render(
      <PaginationBar total={128} count={50} limit={50} offset={0} hasMore={true} truncated={true} onOffsetChange={() => {}} noun="observations" />
    );
    expect(screen.getByText(/78 additional observations not shown/)).toBeInTheDocument();

    rerender(
      <PaginationBar total={12} count={12} limit={50} offset={0} hasMore={false} truncated={false} onOffsetChange={() => {}} noun="observations" />
    );
    expect(screen.getByText(/Showing all/)).toBeInTheDocument();
    expect(screen.getByText(/\(complete\)/)).toBeInTheDocument();
  });
});
