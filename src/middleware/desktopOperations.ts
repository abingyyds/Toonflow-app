import type { Express } from "express";
import { error } from "@/lib/responseFormat";
import { isEletron } from "@/utils/getPath";

const desktopOperations = [
  "/setting/dbConfig",
  "/other/deleteAllData",
  "/setting/loginConfig",
  "/setting/vendorConfig/addVendor",
  "/setting/vendorConfig/updateCode",
  "/setting/vendorConfig/deleteVendor",
  "/setting/vendorConfig/getCodeByLink",
  "/setting/pluginConfig",
  "/setting/skillManagement/saveSkillContent",
  "/setting/logViewer/getLogs",
  "/setting/fileManagement/openFolder",
  "/plugin",
];

export function restrictDesktopOperations(app: Express, desktop = isEletron()) {
  // Match both URL forms registered by the generated router. The guard also
  // runs before static serving, including files installed by desktop plugins.
  const paths = desktopOperations.flatMap((path) => [`/api${path}`, path]);
  app.use(paths, (req, res, next) => {
    const peer = req.socket.remoteAddress;
    if (desktop && (peer === "127.0.0.1" || peer === "::1" || peer === "::ffff:127.0.0.1")) {
      return next();
    }
    res.status(403).send(error("该操作仅支持本机桌面端"));
  });
}
