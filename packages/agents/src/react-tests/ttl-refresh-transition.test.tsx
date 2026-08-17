/**
 * Tests that a query cache TTL refresh does not unmount the UI to the
 * Suspense fallback. The refresh re-runs the async query and re-suspends
 * at `use()`; because the invalidation is marked as a transition, React
 * keeps the current UI up while the fresh query resolves.
 *
 * Related to: https://github.com/cloudflare/agents/issues/1011
 */
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render as _render, cleanup } from "vitest-browser-react";
import { Suspense } from "react";
import { useAgent, _testUtils } from "../react";
import { getTestWorkerHost } from "./test-config";

// Wrap render to disable act() environment after mounting — these integration
// tests have async WebSocket updates that legitimately happen outside act().
const render: typeof _render = async (...args) => {
  const result = await _render(...args);
  // @ts-expect-error - globalThis is not typed
  globalThis.IS_REACT_ACT_ENVIRONMENT = false;
  return result;
};

afterEach(() => {
  cleanup();
});

beforeEach(() => {
  _testUtils.clearCache();
});

function AgentConsumer({
  query,
  cacheTtl,
  name
}: {
  query: () => Promise<Record<string, string>>;
  cacheTtl: number;
  name: string;
}) {
  useAgent({
    agent: "TestStateAgent",
    name,
    ...getTestWorkerHost(),
    query,
    cacheTtl
  });

  return <div data-testid="content">content</div>;
}

describe("TTL refresh does not drop to the Suspense fallback", () => {
  it("keeps the current UI mounted while the query refreshes", async () => {
    let resolveCount = 0;
    // The refreshed query takes a while to resolve, so without the
    // transition the fallback would be visible for the whole delay.
    const query = vi.fn(async () => {
      resolveCount++;
      if (resolveCount > 1) {
        await new Promise((resolve) => setTimeout(resolve, 500));
      }
      return { token: `token-${resolveCount}` };
    });

    const screen = await render(
      <Suspense fallback={<div data-testid="loading">Loading...</div>}>
        <AgentConsumer
          query={query}
          cacheTtl={1000}
          name="ttl-transition-test"
        />
      </Suspense>
    );

    // Initial mount: suspends until the first query resolves.
    await vi.waitFor(() => {
      expect(
        screen.container.querySelector('[data-testid="content"]')
      ).not.toBeNull();
    });

    // Wait for the TTL to expire and the refresh query to start.
    await vi.waitFor(
      () => {
        expect(query.mock.calls.length).toBeGreaterThanOrEqual(2);
      },
      { timeout: 5000 }
    );

    // While the refreshed query is in flight (500ms), the mounted UI must
    // stay up — the fallback must not replace it.
    const deadline = Date.now() + 400;
    while (Date.now() < deadline) {
      expect(
        screen.container.querySelector('[data-testid="loading"]'),
        "Suspense fallback replaced mounted UI during TTL refresh"
      ).toBeNull();
      expect(
        screen.container.querySelector('[data-testid="content"]')
      ).not.toBeNull();
      await new Promise((resolve) => setTimeout(resolve, 50));
    }

    // The refresh completes and the UI is still mounted.
    await vi.waitFor(
      () => {
        expect(resolveCount).toBeGreaterThanOrEqual(2);
        expect(
          screen.container.querySelector('[data-testid="content"]')
        ).not.toBeNull();
      },
      { timeout: 5000 }
    );
  });
});
