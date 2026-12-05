import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { renderMarkdown } from "../src/markdown";

const show = (t: string) => render(<>{renderMarkdown(t)}</>);

it("html in a message is shown as text", () => {
  show('<img src=x onerror="alert(1)"> **b**');
  expect(document.querySelector("img")).toBeNull();
  expect(screen.getByText(/<img src=x/)).toBeTruthy();
  expect(screen.getByText("b").tagName).toBe("STRONG");
});

it("javascript: links are not links", () => {
  show("[x](javascript:alert(1))");
  expect(document.querySelector("a")).toBeNull();
  expect(screen.getByText(/\[x\]/)).toBeTruthy();
});

it("http, https and mailto links open safely in a new tab", () => {
  show("[a](https://x.com) [b](mailto:a@b.com)");
  const links = document.querySelectorAll("a");
  expect(links).toHaveLength(2);
  links.forEach((l) => {
    expect(l).toHaveAttribute("rel", "noopener noreferrer");
    expect(l).toHaveAttribute("target", "_blank");
  });
});

it("renders italic, strike, inline code, quotes and code blocks", () => {
  show("*i* ~~s~~ `c`\n> q\n```\n**not bold**\n```");
  expect(screen.getByText("i").tagName).toBe("EM");
  expect(screen.getByText("s").tagName).toBe("S");
  expect(screen.getByText("c").tagName).toBe("CODE");
  expect(screen.getByText("q").closest("blockquote")).toBeTruthy();
  expect(screen.getByText("**not bold**").closest("pre")).toBeTruthy();
});
