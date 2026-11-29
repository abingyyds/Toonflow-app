import express from "express";
import { z } from "zod";
import { execFile } from "child_process";
import isPathInside from "is-path-inside";
import { success, error } from "@/lib/responseFormat";
import { validateFields } from "@/middleware/middleware";
import { isEletron } from "@/utils/getPath";
import u from "@/utils";
import path from "path";
const router = express.Router();

export default router.post(
  "/",
  validateFields({
    path: z.string(),
  }),
  async (req, res) => {
    if (!isEletron()) {
      return res.status(400).send(error("仅支持客户端打开文件夹"));
    }
    const { path: folderPath } = req.body;
    const platform = process.platform;
    const dataRoot = path.resolve(u.getPath());
    const target = path.resolve(u.getPath(folderPath));
    if (target !== dataRoot && !isPathInside(target, dataRoot)) {
      return res.status(400).send(error("无效的路径"));
    }
    const cmd = platform === "win32" ? "explorer" : platform === "darwin" ? "open" : "xdg-open";
    execFile(cmd, [target], (err) => {
      if (err) {
        return res.status(200).send(error(err.message));
      }
      res.status(200).send(success("打开文件夹成功"));
    });
  },
);
