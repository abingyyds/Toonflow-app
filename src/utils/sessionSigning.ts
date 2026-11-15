import { randomBytes } from "node:crypto";
import db from "@/utils/db";
import { isEletron } from "@/utils/getPath";

const configuredSecret = process.env.TOONFLOW_SESSION_SECRET;
const hostedSecret = configuredSecret && configuredSecret.length >= 32 ? configuredSecret : randomBytes(32).toString("hex");

export async function getSessionSigningKey(): Promise<string | undefined> {
  // Database backups used to include the desktop signing key. Hosted sessions
  // use a separate secret shared by HTTP login and the agent sockets.
  if (!isEletron()) return hostedSecret;
  const setting = await db("o_setting").where("key", "tokenKey").select("value").first();
  return setting?.value || undefined;
}
