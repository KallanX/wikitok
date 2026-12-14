import { describe, expect, it } from "vitest";
import { ambientThumb, isOpaquePhoto } from "../src/lib/thumb";

describe("ambientThumb", () => {
  it("asks Wikimedia for a tiny backdrop", () => {
    expect(
      ambientThumb(
        "https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/Cat.jpg/800px-Cat.jpg"
      )
    ).toBe("https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/Cat.jpg/40px-Cat.jpg");
  });

  it("treats jpeg thumbnails as opaque photos", () => {
    expect(isOpaquePhoto("https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/Cat.jpg/800px-Cat.jpg")).toBe(true);
    expect(isOpaquePhoto("https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/Logo.png/800px-Logo.png")).toBe(false);
  });

  it("keeps a query string", () => {
    expect(ambientThumb("https://example.test/800px-Cat.jpg?utm=1")).toBe(
      "https://example.test/40px-Cat.jpg?utm=1"
    );
  });
});
