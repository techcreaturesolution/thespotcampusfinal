import dotenv from "dotenv";
import mongoose from "mongoose";
import fs from "fs";
import path from "path";
import crypto from "crypto";
import { fileURLToPath, pathToFileURL } from "url";
import MigrationHistory from "./migration.model.js";

dotenv.config();

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const LOCK_ID = "__MIGRATION_LOCK__";

const MIGRATION_FILE_PATTERN = /^(?:\d{3}|\d{8}_\d{3})_.*\.js$/;

export async function loadMigrations(migrationsDir = __dirname, onlyId = null) {
  let files = fs
    .readdirSync(migrationsDir)
    .filter((f) => MIGRATION_FILE_PATTERN.test(f))
    .sort((a, b) => {
      const aDate = /^\d{8}_/.test(a);
      const bDate = /^\d{8}_/.test(b);
      if (aDate !== bDate) return aDate ? 1 : -1;
      return a.localeCompare(b);
    });

  if (onlyId) {
    const cleanOnly = String(onlyId).trim();
    const matchedFiles = files.filter(
      (f) => f === cleanOnly || f.replace(/\.js$/, "") === cleanOnly,
    );
    if (matchedFiles.length > 0) {
      files = matchedFiles;
    }
  }

  const migrations = [];
  const seenIds = new Set();
  for (const file of files) {
    const fullPath = path.join(migrationsDir, file);
    const content = fs.readFileSync(fullPath, "utf8");
    const checksum = crypto.createHash("sha256").update(content).digest("hex").slice(0, 16);
    const mod = await import(pathToFileURL(fullPath).href);
    const id = mod.id || file.replace(/\.js$/, "");
    if (seenIds.has(id)) {
      throw new Error(`Duplicate migration ID detected: ${id}`);
    }
    seenIds.add(id);
    const name = mod.name || mod.description || id;
    migrations.push({ file, checksum, ...mod, id, name });
  }
  return migrations;
}

export async function acquireLock(staleTtlMs = 10 * 60 * 1000) {
  const staleCutoff = new Date(Date.now() - staleTtlMs);
  try {
    return await MigrationHistory.findOneAndUpdate(
      {
        migrationId: LOCK_ID,
        $or: [
          { status: { $ne: "running" } },
          { updatedAt: { $lt: staleCutoff } },
        ],
      },
      {
        $set: {
          migrationId: LOCK_ID,
          name: "Execution Lock",
          status: "running",
          error: null,
        },
      },
      { upsert: true, new: true },
    );
  } catch (err) {
    if (err?.code === 11000) {
      throw new Error("Migration lock already active (concurrent execution blocked)");
    }
    throw err;
  }
}

async function releaseLock() {
  await MigrationHistory.findOneAndUpdate(
    { migrationId: LOCK_ID },
    { status: "applied" }
  ).catch(() => {});
}

export async function runMigrations(command = "status", options = {}) {
  const onlyId = options?.only ? String(options.only).trim() : null;
  const allMigrations = await loadMigrations(__dirname, onlyId);
  const migrations = onlyId
    ? allMigrations.filter((m) => m.id === onlyId || m.file === onlyId)
    : allMigrations;
  if (onlyId && migrations.length === 0) {
    throw new Error(`Migration not found for --only=${onlyId}`);
  }
  const db = mongoose.connection.db;

  if (command === "status") {
    const history = await MigrationHistory.find({ migrationId: { $ne: LOCK_ID } }).lean();
    const map = new Map(history.map((h) => [h.migrationId, h]));
    return migrations.map((m) => ({
      id: m.id,
      name: m.name,
      status: map.get(m.id)?.status || "pending",
      appliedAt: map.get(m.id)?.appliedAt || null,
    }));
  }

  if (command === "dry-run") {
    const report = [];
    for (const m of migrations) {
      const existing = await MigrationHistory.findOne({ migrationId: m.id });
      if (existing?.status === "applied") {
        report.push({ id: m.id, status: "already_applied" });
        continue;
      }
      const pre = m.precondition ? await m.precondition(db) : { ok: true };
      const sim = await m.up(db, { dryRun: true });
      report.push({ id: m.id, status: "would_apply", precondition: pre, simulation: sim });
    }
    return report;
  }

  if (command === "up") {
    await acquireLock();
    const results = [];
    try {
      for (const m of migrations) {
        const existing = await MigrationHistory.findOne({ migrationId: m.id });
        if (existing?.status === "applied") {
          results.push({ id: m.id, status: "skipped_applied" });
          continue;
        }
        await MigrationHistory.findOneAndUpdate(
          { migrationId: m.id },
          { migrationId: m.id, name: m.name, status: "running", checksum: m.checksum },
          { upsert: true }
        );
        try {
          const res = await m.up(db, { dryRun: false });
          await MigrationHistory.findOneAndUpdate(
            { migrationId: m.id },
            { status: "applied", appliedAt: new Date(), error: null }
          );
          results.push({ id: m.id, status: "applied", result: res });
        } catch (err) {
          await MigrationHistory.findOneAndUpdate(
            { migrationId: m.id },
            { status: "failed", error: err.message }
          );
          throw err;
        }
      }
    } finally {
      await releaseLock();
    }
    return results;
  }

  if (command === "rollback") {
    await acquireLock();
    try {
      const rollbackFilter = {
        migrationId: onlyId ? onlyId : { $ne: LOCK_ID },
        status: "applied",
      };
      const lastApplied = await MigrationHistory.findOne(rollbackFilter).sort("-appliedAt");
      if (!lastApplied) return { status: "nothing_to_rollback" };
      const mod = migrations.find((m) => m.id === lastApplied.migrationId);
      if (!mod || !mod.down) throw new Error(`No rollback handler for ${lastApplied.migrationId}`);
      const res = await mod.down(db);
      await MigrationHistory.findOneAndUpdate(
        { migrationId: lastApplied.migrationId },
        { status: "rolled_back", rolledBackAt: new Date() }
      );
      return { id: lastApplied.migrationId, status: "rolled_back", result: res };
    } finally {
      await releaseLock();
    }
  }

  throw new Error(`Unknown migration command: ${command}`);
}

const isCli = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isCli) {
  const cmd = process.argv[2] || "status";
  const onlyArg = process.argv.find((a) => a.startsWith("--only="));
  const only = onlyArg ? onlyArg.slice("--only=".length) : null;
  if (!process.env.MONGO_URL) {
    console.error("MONGO_URL not set");
    process.exit(1);
  }
  await mongoose.connect(process.env.MONGO_URL, {
    serverSelectionTimeoutMS: 5000,
    autoCreate: false,
    autoIndex: false,
  });
  const out = await runMigrations(cmd, { only });
  console.log(JSON.stringify(out, null, 2));
  await mongoose.disconnect();
  process.exit(0);
}
