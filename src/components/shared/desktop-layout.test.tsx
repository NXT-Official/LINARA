// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { Col, PageColumns, Stack } from "./desktop-layout";

afterEach(cleanup);

// jsdom has no layout: which grid a class produces is checked on screen. What a
// unit test can hold is that the children are all there, in order, in one tree.
describe("desktop layout helpers", () => {
  it("render every child once, in order, with no extra landmarks", () => {
    render(
      <PageColumns>
        <Col span={5}>
          <p>one</p>
          <p>two</p>
        </Col>
        <Col span={7}>
          <Stack>
            <p>three</p>
            <p>four</p>
          </Stack>
        </Col>
      </PageColumns>,
    );
    expect(screen.getAllByText(/^(one|two|three|four)$/).map((n) => n.textContent)).toEqual([
      "one",
      "two",
      "three",
      "four",
    ]);
    expect(screen.queryAllByRole("region")).toHaveLength(0);
  });

  it("render nothing for no children and accept a class", () => {
    const { container } = render(
      <PageColumns className="mine">
        <Col />
        <Stack />
      </PageColumns>,
    );
    expect(container.firstElementChild!.className).toContain("mine");
    expect(container.querySelectorAll("p")).toHaveLength(0);
  });

  it("Col defaults to the full width and takes a span and a start for lg", () => {
    const { container } = render(
      <PageColumns>
        <Col>a</Col>
        <Col span={5} start={8}>
          b
        </Col>
      </PageColumns>,
    );
    const [a, b] = Array.from(container.firstElementChild!.children);
    expect(a.className).toContain("lg:col-span-12");
    expect(b.className).toContain("lg:col-span-5");
    expect(b.className).toContain("lg:col-start-8");
  });
});
