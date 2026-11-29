import express from "express";
import u from "@/utils";
import { success } from "@/lib/responseFormat";
import { isEletron } from "@/utils/getPath";
import { getCurrentUserId } from "@/utils/requestContext";
const router = express.Router();

// 获取项目
export default router.post("/", async (req, res) => {
  const userId = getCurrentUserId();
  const query = u.db("o_flowProject").select("id", "createTime", "intro", "name");
  if (!isEletron() || userId) {
    query.where("userId", userId ?? -1);
  }
  const data = await query;
  res.status(200).send(success(data));
});
