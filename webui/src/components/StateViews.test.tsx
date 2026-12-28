import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Empty, ErrorView } from "./StateViews";
import { ApiError } from "../lib/types";

describe("state views", () => {
  it("renders an honest empty state", () => {
    render(<Empty title="No findings" hint="Nothing is fabricated" />);
    expect(screen.getByText("No findings")).toBeInTheDocument();
    expect(screen.getByText("Nothing is fabricated")).toBeInTheDocument();
  });
  it("distinguishes permission denied from offline", () => {
    const { rerender } = render(<ErrorView error={new ApiError(403, "denied")} />);
    expect(screen.getByText("Permission denied")).toBeInTheDocument();
    rerender(<ErrorView error={new ApiError(0, "Backend unreachable")} />);
    expect(screen.getByText("Backend offline")).toBeInTheDocument();
  });
  it("labels authentication required separately", () => {
    render(<ErrorView error={new ApiError(401, "token required")} />);
    expect(screen.getByText("Authentication required")).toBeInTheDocument();
  });
});
