import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { DemoControls } from "./DemoControls";

describe("DemoControls", () => {
  it("uses AProof × Torque demo button labels", () => {
    render(
      <DemoControls
        demoRail="model"
        runTargeted={vi.fn()}
        runFullReset={vi.fn()}
        busy={false}
        pendingKey={null}
      />,
    );
    expect(screen.getByRole("button", { name: "Clean proof" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Run failure proof" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Runtime upgrade" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Reset Torque Demo" })).toBeInTheDocument();
  });
});
