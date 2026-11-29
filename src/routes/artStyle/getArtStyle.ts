import express from "express";
import u from "@/utils";
import { success } from "@/lib/responseFormat";
import { isEletron } from "@/utils/getPath";
import { getCurrentUserId } from "@/utils/requestContext";
const router = express.Router();

export default router.post("/", async (req, res) => {
  const userId = getCurrentUserId();
  const query = u.db("o_artStyle").select("*");
  if (!isEletron() && userId) {
    query.whereNull("userId").orWhere("userId", userId);
  }
  const list = await query;
  const data = await Promise.all(
    list.map(async (item: any) => {
      const fileUrl = await u.oss.getSmallImageUrl(item.fileUrl);
      return { ...item, fileUrl };
    }),
  );
  res.status(200).send(success(data));
});
