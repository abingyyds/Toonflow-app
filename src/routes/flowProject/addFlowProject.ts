import express from "express";
import u from "@/utils";
import { z } from "zod";
import { success } from "@/lib/responseFormat";
import { validateFields } from "@/middleware/middleware";
import { getCurrentUserId } from "@/utils/requestContext";
const router = express.Router();

// 新增项目
export default router.post(
  "/",
  validateFields({
    name: z.string(),
  }),
  async (req, res) => {
    const { name, intro } = req.body;
    const userId = getCurrentUserId();

    const id = Date.now();
    await u.db("o_flowProject").insert({
      id,
      name,
      intro,
      createTime: id,
      userId: userId ?? null,
    });

    res.status(200).send(success({ id, message: "新增项目成功" }));
  },
);
