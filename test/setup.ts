import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, vi } from "vitest";

// Drafts and recent emoji live in localStorage: each test starts with none.
afterEach(() => localStorage.clear());

// jsdom has no canvas; the emoji font check then shows every emoji (quietly, instead of jsdom's warning).
HTMLCanvasElement.prototype.getContext = () => null;

// jsdom has no confirm box: the person answers yes unless a test says otherwise.
beforeEach(() => void vi.spyOn(window, "confirm").mockReturnValue(true));
