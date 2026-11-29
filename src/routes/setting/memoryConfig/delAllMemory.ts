import express from "express";
import { error, success } from "@/lib/responseFormat";
import u from "@/utils";
import { isEletron } from "@/utils/getPath";
import { getCurrentUserId } from "@/utils/requestContext";
const router = express.Router();

export default router.post("/", async (req, res) => {
  if (!isEletron()) {
    const userId = getCurrentUserId();
    if (!userId) return res.status(401).send(error("未登录"));
    await u.db("memories").where("isolationKey", "like", `u${userId}:%`).del();
    return res.status(200).send(success(true));
  }
  await u.db("memories").del();
  res.status(200).send(success(true));
});
