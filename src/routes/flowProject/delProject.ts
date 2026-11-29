import express from "express";
import u from "@/utils";
import { z } from "zod";
import { error, success } from "@/lib/responseFormat";
import { validateFields } from "@/middleware/middleware";
import { isEletron } from "@/utils/getPath";
import { getCurrentUserId } from "@/utils/requestContext";
const router = express.Router();

// 删除项目
export default router.post(
  "/",
  validateFields({
    id: z.number(),
  }),
  async (req, res) => {
    const { id } = req.body;
    const userId = getCurrentUserId();
    const existing = await u.db("o_flowProject").where("id", id).first();
    if (!existing) return res.status(404).send(error("项目不存在"));
    if (!isEletron() && (!userId || Number(existing.userId) !== userId)) {
      return res.status(403).send(error("无权访问该项目"));
    }
    //删除项目
    await u.db("o_flowProject").where("id", id).delete();

    res.status(200).send(success({ message: "删除项目成功" }));
  },
);
