"use strict";

const fs = require("node:fs/promises");
const { createHash, randomUUID } = require("node:crypto");
const os = require("node:os");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const projectId = createHash("sha256").update(root).digest("hex").slice(0, 8);
const qualityDirectory = path.join(os.tmpdir(), `local-web-quality-${projectId}`);

async function acquireLock(label) {
  await fs.mkdir(qualityDirectory, { recursive: true });
  const lockPath = path.join(qualityDirectory, "validation.lock");
  const token = randomUUID();
  let handle;
  try {
    handle = await fs.open(lockPath, "wx");
  } catch (error) {
    if (error.code !== "EEXIST") throw error;
    const owner = await fs.readFile(lockPath, "utf8");
    throw new Error(`Another validation owns ${lockPath}: ${owner}. Wait for it to finish. If interrupted, verify that PID has exited before removing this lock.`, { cause: error });
  }
  await handle.writeFile(JSON.stringify({ label, pid: process.pid, token, startedAt: new Date().toISOString() }));
  let released = false;
  return async () => {
    if (released) return;
    released = true;
    await handle.close();
    const owner = JSON.parse(await fs.readFile(lockPath, "utf8"));
    if (owner.token !== token) throw new Error("Validation lock ownership changed; refusing to delete it.");
    await fs.unlink(lockPath);
  };
}

// Playwright calls this once and invokes the returned function after its tests.
module.exports = async () => acquireLock("e2e");
module.exports.acquireLock = acquireLock;
module.exports.qualityDirectory = qualityDirectory;
