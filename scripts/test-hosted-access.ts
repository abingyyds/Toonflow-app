import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import jwt from "jsonwebtoken";
import knex from "knex";

const desktopRoutes = [
  ["GET", "/setting/dbConfig/exportData"],
  ["GET", "/setting/dbConfig/dbInfo"],
  ["POST", "/setting/dbConfig/importData"],
  ["GET", "/setting/dbConfig/clearData"],
  ["POST", "/setting/dbConfig/clearTable"],
  ["POST", "/other/deleteAllData"],
  ["POST", "/setting/vendorConfig/addVendor"],
  ["POST", "/setting/vendorConfig/updateCode"],
  ["POST", "/setting/vendorConfig/deleteVendor"],
  ["POST", "/setting/vendorConfig/getCodeByLink"],
  ["GET", "/setting/loginConfig/getUser"],
  ["POST", "/setting/loginConfig/updateUserPwd"],
  ["POST", "/setting/pluginConfig/addPlugin"],
  ["POST", "/plugin/tRPC"],
  ["POST", "/plugin/ai"],
  ["POST", "/plugin/file"],
];

async function main() {
  const dataDir = await mkdtemp(join(tmpdir(), "toonflow-hosted-access-"));
  const fixtureSigningKey = "local-hosted-regression-fixture-only-key";
  const fixtureGateway = createServer((req, res) => {
    res.setHeader("content-type", "application/json");
    if (req.method === "POST" && req.url === "/api/user/login") {
      res.setHeader("set-cookie", "session=local-regression-fixture; Path=/");
      res.end(JSON.stringify({ success: true, data: { id: 101, username: "test-user" } }));
    } else if (req.url === "/api/token/") {
      res.end(JSON.stringify({ data: { items: [{ id: 123, name: "toonflow-auto-fixture", key: "local-qa-key" }] } }));
    } else if (req.url === "/api/user/self/subrouter/models") {
      res.end(JSON.stringify({ data: [{ model_name: "fixture-text-model" }] }));
    } else {
      res.writeHead(404).end();
    }
  });
  await once(fixtureGateway.listen(0, "127.0.0.1"), "listening");
  const gatewayUrl = `http://127.0.0.1:${(fixtureGateway.address() as AddressInfo).port}`;
  const portReservation = createServer();
  await once(portReservation.listen(0, "127.0.0.1"), "listening");
  const { port } = portReservation.address() as AddressInfo;
  await new Promise<void>((resolve) => portReservation.close(() => resolve()));
  const url = `http://127.0.0.1:${port}`;
  const server = spawn(process.execPath, ["data/serve/app.js"], {
    env: {
      ...process.env, NODE_ENV: "prod", PORT: String(port), TOONFLOW_DATA_DIR: dataDir,
      TOONFLOW_SESSION_SECRET: fixtureSigningKey, TOONFLOW_SUBROUTER_LOGIN_PROVIDERS: `subrouterai=${gatewayUrl}`,
    },
    stdio: ["ignore", "ignore", "pipe"],
  });
  const exited = once(server, "exit");
  let startupErrors = "";
  server.stderr.on("data", (chunk) => { startupErrors = (startupErrors + chunk).slice(-4096); });
  try {
    for (let attempt = 0; ; attempt++) {
      if (server.exitCode !== null || attempt === 100) throw new Error(`Test server failed to start\n${startupErrors}`);
      const health = await fetch(`${url}/healthz`).catch(() => null);
      if (health?.ok) break;
      await delay(100);
    }

    const fixtureDb = knex({ client: "better-sqlite3", connection: { filename: join(dataDir, "db2.sqlite"), options: { readonly: true } }, useNullAsDefault: true });
    let legacyKey: string | undefined;
    try {
      for (let attempt = 0; attempt < 100; attempt++) {
        const ready = await fixtureDb.schema.hasTable("o_subrouterAccount");
        if (ready) {
          legacyKey = (await fixtureDb("o_setting").where("key", "tokenKey").first())?.value;
          break;
        }
        await delay(100);
      }
    } finally {
      await fixtureDb.destroy();
    }
    assert.ok(legacyKey, "the local fixture must have a legacy signing key");

    const login = await fetch(`${url}/api/model-service/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ provider: "subrouterai", baseUrl: gatewayUrl, username: "test-user", password: "test-password" }),
    });
    assert.equal(login.status, 200, "login through the configured gateway must remain available");
    const { data: user } = await login.json() as { data: { token: string; id: number; name: string } };
    const authorization = user.token;
    const sessionCheck = await fetch(`${url}/api/model-service/status`, { method: "POST", headers: { authorization } });
    assert.equal(sessionCheck.status, 200, "ordinary authenticated requests must remain available");
    const legacySession = jwt.sign({ id: user.id, name: user.name }, legacyKey);
    const rejectedSession = await fetch(`${url}/api/other/getVersion`, { headers: { authorization: `Bearer ${legacySession}` } });
    assert.equal(rejectedSession.status, 401, "hosted HTTP must reject sessions signed with the desktop database key");

    for (const prefix of ["/api", ""]) {
      for (const [method, route] of desktopRoutes) {
        const response = await fetch(`${url}${prefix}${route}`, { method, headers: { authorization, "x-forwarded-for": "127.0.0.1" } });
        assert.equal(response.status, 403, `${method} ${prefix}${route}`);
      }
    }

    const unconfiguredLogin = await fetch(`${url}/api/model-service/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ provider: "subrouterai", baseUrl: "http://127.0.0.1:1", username: "fixture", password: "fixture" }),
    });
    assert.equal(unconfiguredLogin.status, 400);
    assert.match(await unconfiguredLogin.text(), /托管版仅支持平台配置的模型账号登录/);
    console.log(`${desktopRoutes.length * 2} hosted route checks, session checks, and the gateway login check passed`);
  } finally {
    server.kill();
    await exited;
    await new Promise<void>((resolve) => fixtureGateway.close(() => resolve()));
    await rm(dataDir, { recursive: true, force: true });
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
