import express from "express";
import { success } from "@/lib/responseFormat";
import u from "@/utils";
import { getEffectiveVendorConfig } from "@/utils/userConfig";
import { ensureSubrouterVendor } from "@/utils/subrouter";
import { INTERNAL_ROUTER_VENDOR_ID, isHiddenBuiltInVendorId } from "@/utils/vendorVisibility";
import { isEletron } from "@/utils/getPath";
const router = express.Router();

export default router.post("/", async (req, res) => {
  await ensureSubrouterVendor();
  const data = (await u.db("o_vendorConfig").select("*")).filter((item) => !isHiddenBuiltInVendorId(item.id) && item.id !== INTERNAL_ROUTER_VENDOR_ID);

  const list = (
    await Promise.all(
      data.map(async (item) => {
        let vendor;
        try {
          vendor = u.vendor.getVendor(item.id!);
        } catch {
          vendor = null;
        }
        if (!vendor) {
          if (isEletron()) await u.db("o_vendorConfig").where("id", item.id).delete();
          return null;
        }
        const effective = await getEffectiveVendorConfig(item.id!);
        return {
          ...item,
          ...(effective ?? {}),
          inputValues: JSON.parse(effective?.inputValues ?? "{}"),
          models: await u.vendor.getModelList(item.id!),
          code: u.vendor.getCode(item.id!),
          description: vendor.description ?? "",
          inputs: vendor.inputs,
          author: vendor.author,
          name: vendor.name,
          version: vendor.version ?? "1.0",
        };
      }),
    )
  ).filter((i) => Boolean(i));

  res.status(200).send(success(list));
});
