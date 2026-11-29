import express from "express";
import { success, error } from "@/lib/responseFormat";
import { validateFields } from "@/middleware/middleware";
import u from "@/utils";
import { z } from "zod";
import { getCurrentUserId } from "@/utils/requestContext";
import { getEffectiveVendorConfig, upsertUserVendorConfig } from "@/utils/userConfig";
import { isEletron } from "@/utils/getPath";
import { isSafePublicHttpUrl } from "@/utils/outboundUrl";
const router = express.Router();

export default router.post(
  "/",
  validateFields({
    id: z.string(),
    inputValues: z.record(z.string(), z.string()),
  }),
  async (req, res) => {
    const { id, inputValues } = req.body;
    if (!isEletron()) {
      for (const [key, value] of Object.entries(inputValues as Record<string, string>)) {
        const trimmed = value.trim();
        if (!trimmed) continue;
        if (/url/i.test(key) || /^https?:\/\//i.test(trimmed)) {
          const candidates = trimmed.split(/[\s,]+/).filter(Boolean);
          if (candidates.some((candidate) => !isSafePublicHttpUrl(candidate))) {
            return res.status(400).send(error("托管版不允许配置内网或非法地址"));
          }
        }
      }
    }
    const userId = getCurrentUserId();

    if (userId) {
      const effective = await getEffectiveVendorConfig(id);
      await upsertUserVendorConfig(userId, id, {
        inputValues,
        models: JSON.parse(effective?.models ?? "[]"),
        enable: effective?.enable ?? 0,
      });
    } else {
      await u
        .db("o_vendorConfig")
        .where("id", id)
        .update({
          inputValues: JSON.stringify(inputValues),
        });
    }
    res.status(200).send(success("更新成功"));
  },
);
