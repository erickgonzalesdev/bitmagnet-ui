import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { Busy, Button, Empty, ErrorMessage, Input, Message, Row, Toolbar } from "../src";

afterEach(cleanup);

describe("DOM primitives", () => {
  it("renders buttons and respects disabled state", () => {
    render(<Button disabled>Launch</Button>);
    const button = screen.getByRole("button", { name: "Launch" });
    expect(button.hasAttribute("disabled")).toBe(true);
    expect(button.className).toContain("ui-control");
  });

  it("exposes row selection and current state", () => {
    render(
      <Row selected current>
        Row label
      </Row>,
    );
    const row = screen.getByRole("button", { name: "Row label" });
    expect(row.getAttribute("aria-selected")).toBe("true");
    expect(row.getAttribute("aria-current")).toBe("true");
    expect(row.hasAttribute("data-nav")).toBe(true);
  });

  it("announces loading, empty, message, and error states", () => {
    const { container } = render(
      <>
        <Busy />
        <Empty>Nothing here</Empty>
        <Message>Saved</Message>
        <ErrorMessage>Failed</ErrorMessage>
        <Toolbar aria-label="Actions">
          <Input aria-label="Filter" />
        </Toolbar>
      </>,
    );
    expect(container.querySelector('[aria-busy="true"]')).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toBe("Failed");
    expect(screen.getByText("Nothing here")).toBeTruthy();
    expect(screen.getByText("Saved")).toBeTruthy();
    expect(screen.getByRole("textbox", { name: "Filter" })).toBeTruthy();
  });
});
