import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

describe("S6-10 — Client NotificationBell & Navbar Wiring", () => {
  it("wires NotificationBell endpoints, unread badge, read-all, deep link, loading/empty/error states into DashboardNavbar", () => {
    const bellSrc = fs.readFileSync(
      path.resolve(__dirname, "../src/common/components/NotificationBell.jsx"),
      "utf8",
    );
    const navSrc = fs.readFileSync(
      path.resolve(__dirname, "../src/common/components/DashboardNavbar.jsx"),
      "utf8",
    );

    assert.match(bellSrc, /\/notifications\?limit=(15|20)/);
    assert.match(bellSrc, /\/notifications\/unread-count/);
    assert.match(bellSrc, /\/notifications\/\$\{notification\._id\}\/read/);
    assert.match(bellSrc, /\/notifications\/read-all/);
    assert.match(bellSrc, /Loading notifications\.\.\./);
    assert.match(bellSrc, /No notifications (yet|in this view)\./);
    assert.match(bellSrc, /Unable to load notifications\./);
    assert.match(bellSrc, /notification\.deep_link/);
    assert.match(navSrc, /NotificationBell/);
  });
});
