import { describe, it, expect, vi } from "vitest";
import { createKeyedOnce, createKeyedQueue } from "../src/lib/utils/keyedOnce";

describe("createKeyedOnce (issue #298)", () => {
  it("shares one in-flight task per key", async () => {
    const once = createKeyedOnce<string>();
    let resolve!: (v: string) => void;
    const task = vi.fn(() => new Promise<string>((r) => (resolve = r)));
    const first = once.run("h", task);
    const second = once.run("h", task);
    resolve("sub");
    expect(await first).toBe("sub");
    expect(await second).toBe("sub");
    expect(task).toHaveBeenCalledTimes(1);
  });

  it("runs another key on its own", async () => {
    const once = createKeyedOnce<string>();
    const task = vi.fn(async () => "x");
    await Promise.all([once.run("a", task), once.run("b", task)]);
    expect(task).toHaveBeenCalledTimes(2);
  });

  it("retries a key after its task failed", async () => {
    const once = createKeyedOnce<string>();
    await expect(once.run("h", async () => Promise.reject(new Error("offline")))).rejects.toThrow("offline");
    await expect(once.run("h", async () => "sub")).resolves.toBe("sub");
  });
});

describe("createKeyedQueue (#461)", () => {
  it("runs one key's tasks in call order, even when the first is slow or fails", async () => {
    const queue = createKeyedQueue();
    const order: string[] = [];
    let failFirst!: (err: Error) => void;
    const first = queue.run("s", () => new Promise<void>((_r, reject) => (failFirst = reject)).finally(() => order.push("a")));
    const second = queue.run("s", async () => { order.push("b"); });
    const other = queue.run("t", async () => { order.push("t"); });
    await other;
    expect(order).toEqual(["t"]);
    failFirst(new Error("slow"));
    await expect(first).rejects.toThrow("slow");
    await second;
    expect(order).toEqual(["t", "a", "b"]);
  });
});

describe("createKeyedOnce keepLast (#461)", () => {
  it("hands a settled read of the newest key to a later caller", async () => {
    const once = createKeyedOnce<string>({ keepLast: true });
    const task = vi.fn(async () => "layer");
    await once.run("s1", task);
    expect(await once.run("s1", task)).toBe("layer");
    expect(task).toHaveBeenCalledTimes(1);
  });

  it("reads again after another key ran, after forget() and after a failure", async () => {
    const once = createKeyedOnce<string>({ keepLast: true });
    const task = vi.fn(async () => "layer");
    await once.run("s1", task);
    await once.run("s2", task);
    await once.run("s1", task);
    expect(task).toHaveBeenCalledTimes(3);
    once.forget();
    await once.run("s1", task);
    expect(task).toHaveBeenCalledTimes(4);
    const failing = createKeyedOnce<string>({ keepLast: true });
    await expect(failing.run("s1", async () => Promise.reject(new Error("offline")))).rejects.toThrow("offline");
    await expect(failing.run("s1", async () => "ok")).resolves.toBe("ok");
  });
});
