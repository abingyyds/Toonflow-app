import express from "express";
import u from "@/utils";
import { error, success } from "@/lib/responseFormat";
import { validateFields } from "@/middleware/middleware";
import { isEletron } from "@/utils/getPath";
import { getCurrentUserId } from "@/utils/requestContext";
import { z } from "zod";
const router = express.Router();

export default router.post(
  "/",
  validateFields({
    id: z.number(),
    data: z.any(),
  }),
  async (req, res) => {
    const { id, data } = req.body;
    const userId = getCurrentUserId();
    const existing = await u.db("o_flowProject").where("id", id).first();
    if (!existing) return res.status(404).send(error("项目不存在"));
    if (!isEletron() && (!userId || Number(existing.userId) !== userId)) {
      return res.status(403).send(error("无权访问该项目"));
    }
    await u
      .db("o_flowProject")
      .where("id", id)
      .update({
        workFlow: JSON.stringify(data),
      });
    res.status(200).send(success(null, "更新工作流成功"));
  },
);
