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

it("lines starting with - or 1. become lists; *bold* at a line start does not", () => {
  const { container } = show("Plan:\n- one\n- **two**\n3. three\n4. four\n*just italic*");
  expect([...container.querySelectorAll("ul li")].map((l) => l.textContent)).toEqual(["one", "two"]);
  expect(container.querySelector("ol")?.getAttribute("start")).toBe("3");
  expect([...container.querySelectorAll("ol li")].map((l) => l.textContent)).toEqual(["three", "four"]);
  expect(screen.getByText("just italic").tagName).toBe("EM");
});

it("a bare address keeps a closing bracket that belongs to it", () => {
  const { container } = show("(see https://en.wikipedia.org/wiki/Mercury_(planet)).");
  expect(container.querySelector("a")?.getAttribute("href")).toBe("https://en.wikipedia.org/wiki/Mercury_(planet)");
  expect(container.textContent).toBe("(see https://en.wikipedia.org/wiki/Mercury_(planet)).");
});

it("bare web addresses become links, without the sentence's full stop", () => {
  const { container } = show("See https://example.com/a?b=1. Or javascript:alert(1)");
  const a = container.querySelector("a")!;
  expect(a.getAttribute("href")).toBe("https://example.com/a?b=1");
  expect(a.getAttribute("rel")).toContain("noopener");
  expect(container.querySelectorAll("a")).toHaveLength(1);
  expect(container.textContent).toBe("See https://example.com/a?b=1. Or javascript:alert(1)");
});

it("formats can be combined: bold+italic, one inside another, with strike, and in either order", () => {
  const html = (t: string) => render(<>{renderMarkdown(t)}</>).container.innerHTML;
  expect(html("***x***")).toBe("<p><strong><em>x</em></strong></p>");
  expect(html("**b *i***")).toBe("<p><strong>b <em>i</em></strong></p>");
  expect(html("*i **b***")).toBe("<p><em>i <strong>b</strong></em></p>");
  expect(html("*i **b** t*")).toBe("<p><em>i <strong>b</strong> t</em></p>");
  expect(html("~~**x**~~")).toBe("<p><s><strong>x</strong></s></p>");
  expect(html("**~~x~~** and *y*")).toBe("<p><strong><s>x</s></strong> and <em>y</em></p>");
});
