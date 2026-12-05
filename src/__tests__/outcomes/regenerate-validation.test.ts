import { describe, expect, it } from "vitest";

import { validateChatRequest } from "@/app/api/v1/chat/completions/validation";

const messages = [{ role: "user", content: "hi" }];

describe("chat completions: regenerate_of", () => {
  it("accepts a request id", () => {
    const r = validateChatRequest({ messages, regenerate_of: "req_123_abc" });
    expect(r.valid).toBe(true);
    if (r.valid) expect(r.data.regenerateOf).toBe("req_123_abc");
  });

  it("is absent by default", () => {
    const r = validateChatRequest({ messages });
    expect(r.valid && r.data.regenerateOf).toBeUndefined();
  });

  it("rejects non-strings and oversized ids", () => {
    expect(validateChatRequest({ messages, regenerate_of: 42 }).valid).toBe(false);
    expect(validateChatRequest({ messages, regenerate_of: "x".repeat(101) }).valid).toBe(false);
  });
});
