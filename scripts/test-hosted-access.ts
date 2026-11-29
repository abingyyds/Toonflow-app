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
  ["POST", "/setting/skillManagement/saveSkillContent"],
  ["GET", "/setting/logViewer/getLogs"],
  ["POST", "/setting/fileManagement/openFolder"],
  ["POST", "/plugin/tRPC"],
  ["POST", "/plugin/ai"],
  ["POST", "/plugin/file"],
];

async function main() {
  const dataDir = await mkdtemp(join(tmpdir(), "toonflow-hosted-access-"));
  const fixtureSigningKey = "local-hosted-regression-fixture-only-key";
  let seenTurnstileQuery: string | null = null;
  const fixtureGateway = createServer((req, res) => {
    res.setHeader("content-type", "application/json");
    const parsedUrl = new URL(req.url || "/", "http://127.0.0.1");
    if (req.method === "GET" && parsedUrl.pathname === "/api/status") {
      res.end(JSON.stringify({ success: true, data: { turnstile_check: true, turnstile_site_key: "fixture-turnstile-site-key" } }));
    } else if (req.method === "POST" && parsedUrl.pathname === "/api/user/login") {
      seenTurnstileQuery = parsedUrl.searchParams.get("turnstile");
      let body = "";
      req.on("data", (chunk) => { body += chunk; });
      req.on("end", () => {
        const parsed = body ? JSON.parse(body) as { username?: string } : {};
        const isSecondUser = parsed.username === "other-user";
        res.setHeader("set-cookie", "session=local-regression-fixture; Path=/");
        res.end(JSON.stringify({ success: true, data: { id: isSecondUser ? 102 : 101, username: isSecondUser ? "other-user" : "test-user" } }));
      });
    } else if (parsedUrl.pathname === "/api/token/") {
      res.end(JSON.stringify({ data: { items: [{ id: 123, name: "toonflow-auto-fixture", key: "local-qa-key" }] } }));
    } else if (parsedUrl.pathname === "/api/user/self/subrouter/models") {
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

    const tsConfigRes = await fetch(`${url}/api/login/turnstile-config`);
    assert.equal(tsConfigRes.status, 200, "turnstile-config must be accessible without auth");
    const tsConfigJson = await tsConfigRes.json() as { data: { enabled: boolean; siteKey: string } };
    assert.deepEqual(tsConfigJson.data, { enabled: true, siteKey: "fixture-turnstile-site-key" });

    const login = await fetch(`${url}/api/model-service/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ provider: "subrouterai", baseUrl: gatewayUrl, username: "test-user", password: "test-password", turnstileToken: "fixture-ts-token" }),
    });
    assert.equal(login.status, 200, "login through the configured gateway must remain available");
    assert.equal(seenTurnstileQuery, "fixture-ts-token", "turnstileToken must be forwarded as ?turnstile= query param");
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

    // Log in as a second hosted user to verify cross-tenant isolation
    const loginOther = await fetch(`${url}/api/model-service/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ provider: "subrouterai", baseUrl: gatewayUrl, username: "other-user", password: "test-password" }),
    });
    assert.equal(loginOther.status, 200);
    const { data: otherUser } = await loginOther.json() as { data: { token: string; id: number; name: string } };
    const otherAuth = otherUser.token;

    // 1. assertProjectAccess must not be bypassed by casing or trailing slash
    const createProject = await fetch(`${url}/api/project/addProject`, {
      method: "POST",
      headers: { authorization, "content-type": "application/json" },
      body: JSON.stringify({
        projectType: "short",
        name: "user-a-project",
        intro: "secret",
        type: "漫剧",
        artStyle: "default",
        directorManual: "manual",
        videoRatio: "16:9",
        imageModel: "subrouter:fixture-image",
        videoModel: "subrouter:fixture-video",
        imageQuality: "1K",
        mode: "auto",
      }),
    });
    assert.equal(createProject.status, 200);
    const projectListRes = await fetch(`${url}/api/project/getProject`, {
      method: "POST",
      headers: { authorization, "content-type": "application/json" },
      body: JSON.stringify({}),
    });
    const projectListJson = await projectListRes.json() as { data: Array<{ id: number; name: string }> };
    const projectId = projectListJson.data.find((p) => p.name === "user-a-project")?.id;
    assert.ok(projectId, "created project id should be found");

    for (const bypassPath of [
      "/api/general/getSingleProject/",
      "/api/General/getSingleProject",
      "/api/project/delProject/",
      "/api/PROJECT/delProject",
    ]) {
      const bypassRes: globalThis.Response = await fetch(`${url}${bypassPath}`, {
        method: "POST",
        headers: { authorization: otherAuth, "content-type": "application/json" },
        body: JSON.stringify({ id: projectId }),
      });
      assert.equal(bypassRes.status, 403, `cross-tenant access must be rejected on ${bypassPath}`);
    }

    // Ensure o_flowProject and memories exist in the minimal test fixture DB (initDB aborts at o_skillList when ONNX models aren't in tmpdir)
    const setupDb = knex({ client: "better-sqlite3", connection: { filename: join(dataDir, "db2.sqlite") }, useNullAsDefault: true });
    try {
      if (!(await setupDb.schema.hasTable("o_flowProject"))) {
        await setupDb.schema.createTable("o_flowProject", (table) => {
          table.increments("id").notNullable();
          table.text("name");
          table.text("intro");
          table.text("workFlow");
          table.integer("userId");
          table.integer("createTime").notNullable();
        });
      }
      if (!(await setupDb.schema.hasTable("memories"))) {
        await setupDb.schema.createTable("memories", (table) => {
          table.text("id").primary();
          table.text("isolationKey").notNullable();
          table.text("role");
          table.text("name");
          table.text("content").notNullable();
          table.text("type").notNullable();
          table.integer("summarized").defaultTo(0);
          table.text("relatedMessageIds");
          table.text("embedding");
          table.integer("createTime").notNullable();
        });
      }
    } finally {
      await setupDb.destroy();
    }

    // 2. flowProject & infiniteCanvas isolation
    const createFlow = await fetch(`${url}/api/flowProject/addFlowProject`, {
      method: "POST",
      headers: { authorization, "content-type": "application/json" },
      body: JSON.stringify({ name: "user-a-flow", intro: "private" }),
    });
    assert.equal(createFlow.status, 200, await createFlow.clone().text());
    const { data: createdFlow } = await createFlow.json() as { data: { id: number } };
    assert.ok(createdFlow.id, "created flowProject id should be returned");

    const otherFlowList = await fetch(`${url}/api/flowProject/getFlowProject`, {
      method: "POST",
      headers: { authorization: otherAuth, "content-type": "application/json" },
      body: JSON.stringify({}),
    });
    const otherFlowJson = await otherFlowList.json() as { data: Array<{ id: number }> };
    assert.ok(!otherFlowJson.data.some((f) => f.id === createdFlow.id), "other user must not list user A flowProject");

    const otherReadFlow = await fetch(`${url}/api/infiniteCanvas/getWorkFlow`, {
      method: "POST",
      headers: { authorization: otherAuth, "content-type": "application/json" },
      body: JSON.stringify({ id: createdFlow.id }),
    });
    assert.equal(otherReadFlow.status, 403, "other user must not read user A workflow");

    const otherDelFlow = await fetch(`${url}/api/flowProject/delProject`, {
      method: "POST",
      headers: { authorization: otherAuth, "content-type": "application/json" },
      body: JSON.stringify({ id: createdFlow.id }),
    });
    assert.equal(otherDelFlow.status, 403, "other user must not delete user A flowProject");

    // 3. OSS thumbnail path traversal & size bounds
    const ossTraversal = await fetch(`${url}/oss/..%2f..%2fetc/passwd?size=20`);
    assert.equal(ossTraversal.status, 403, "OSS thumbnail path traversal must return 403");
    const ossOversized = await fetch(`${url}/oss/nonexistent.png?size=99999x99999`);
    assert.equal(ossOversized.status, 400, "OSS oversized thumbnail request must return 400");

    // 4. SSRF check on updateVendorInputs
    for (const badUrl of ["http://127.0.0.1:8080", "http://subrouter.railway.internal:8080", "http://169.254.169.254/latest/meta-data"]) {
      const ssrfRes = await fetch(`${url}/api/setting/vendorConfig/updateVendorInputs`, {
        method: "POST",
        headers: { authorization, "content-type": "application/json" },
        body: JSON.stringify({ id: "openai", inputValues: { baseUrl: badUrl } }),
      });
      assert.equal(ssrfRes.status, 400, `SSRF baseUrl ${badUrl} must be rejected`);
    }

    // 5. delAllMemory must only clear current user's memories
    const rwDb = knex({ client: "better-sqlite3", connection: { filename: join(dataDir, "db2.sqlite") }, useNullAsDefault: true });
    try {
      await rwDb("memories").insert([
        { id: "m-user-a", isolationKey: `u${user.id}:p${projectId}:scriptAgent`, role: "user", content: "secret-a", type: "message", createTime: Date.now() },
        { id: "m-user-b", isolationKey: `u${otherUser.id}:p999:scriptAgent`, role: "user", content: "secret-b", type: "message", createTime: Date.now() },
      ]);
      const clearB = await fetch(`${url}/api/setting/memoryConfig/delAllMemory`, {
        method: "POST",
        headers: { authorization: otherAuth },
      });
      assert.equal(clearB.status, 200);
      const remaining = await rwDb("memories").select("id");
      assert.deepEqual(remaining.map((r: any) => r.id), ["m-user-a"], "delAllMemory must not delete other users' memories");

      // 6. sureMemory must not allow overriding modelOnnxFile on hosted
      const sureMemRes = await fetch(`${url}/api/setting/memoryConfig/sureMemory`, {
        method: "POST",
        headers: { authorization: otherAuth, "content-type": "application/json" },
        body: JSON.stringify({
          messagesPerSummary: 10,
          shortTermLimit: 5,
          summaryMaxLength: 500,
          summaryLimit: 10,
          ragLimit: 3,
          deepRetrieveSummaryLimit: 5,
          modelOnnxFile: ["..", "oss", "evil.onnx"],
          modelDtype: "fp32",
        }),
      });
      assert.equal(sureMemRes.status, 200);
      const savedModelOnnx = await rwDb("o_userSetting").where({ userId: otherUser.id, key: "modelOnnxFile" }).first();
      assert.equal(savedModelOnnx?.value, JSON.stringify(["all-MiniLM-L6-v2", "onnx", "model_fp16.onnx"]));
    } finally {
      await rwDb.destroy();
    }

    console.log(`${desktopRoutes.length * 2} hosted route checks, session checks, isolation/SSRF/OSS/memory checks, and gateway login checks passed`);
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
