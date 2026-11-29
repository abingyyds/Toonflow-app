import express from "express";
import u from "@/utils";
import { z } from "zod";
import { v4 as uuidv4 } from "uuid";
import { error, success } from "@/lib/responseFormat";
import { validateFields } from "@/middleware/middleware";
import { isEletron } from "@/utils/getPath";
import { getCurrentUserId } from "@/utils/requestContext";
const router = express.Router();

export default router.post(
  "/",
  validateFields({
    id: z.number(),
    name: z.string(),
    fileUrl: z.string(),
    prompt: z.string(),
  }),
  async (req, res) => {
    const { id, name, fileUrl, prompt } = req.body;
    const userId = getCurrentUserId();
    const existing = await u.db("o_artStyle").where("id", id).first();
    if (!existing) return res.status(404).send(error("艺术风格不存在"));
    if (!isEletron() && (!userId || existing.userId == null || Number(existing.userId) !== userId)) {
      return res.status(403).send(error("无权修改该艺术风格"));
    }
    const imagePath = `/artStyle/${uuidv4()}.jpg`;
    const matches = fileUrl.match(/^data:image\/\w+;base64,(.+)$/);
    const realBase64 = matches ? matches[1] : fileUrl;
    await u.oss.writeFile(imagePath, Buffer.from(realBase64, "base64"));
    await u
      .db("o_artStyle")
      .update({
        name,
        fileUrl: imagePath,
        label: name,
        prompt,
      })
      .where("id", id);
    res.status(200).send(success("艺术风格编辑成功"));
  },
);
