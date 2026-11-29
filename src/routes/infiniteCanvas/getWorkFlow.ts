import express from "express";
import u from "@/utils";
import { error, success } from "@/lib/responseFormat";
import { validateFields } from "@/middleware/middleware";
import { isEletron } from "@/utils/getPath";
import { getCurrentUserId } from "@/utils/requestContext";
import { z } from "zod";
const router = express.Router();

// 获取项目
export default router.post(
  "/",
  validateFields({
    id: z.number(),
  }),
  async (req, res) => {
    const { id } = req.body;
    const userId = getCurrentUserId();
    const flowData = await u.db("o_flowProject").where("id", id).select("*").first();
    if (!flowData) return res.status(404).send(error("项目不存在"));
    if (!isEletron() && (!userId || Number(flowData.userId) !== userId)) {
      return res.status(403).send(error("无权访问该项目"));
    }
    if (!flowData.workFlow) return res.status(200).send();
    const workFlow = JSON.parse(flowData.workFlow);
    res.status(200).send(success(workFlow));
  },
);
