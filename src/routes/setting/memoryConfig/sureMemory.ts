import express from "express";
import { z } from "zod";
import { error, success } from "@/lib/responseFormat";
import { validateFields } from "@/middleware/middleware";
import { setUserSettings } from "@/utils/userConfig";
import { isEletron } from "@/utils/getPath";
const router = express.Router();

const DEFAULT_MODEL_ONNX_FILE = ["all-MiniLM-L6-v2", "onnx", "model_fp16.onnx"];
const DEFAULT_MODEL_DTYPE = "fp16";

// 获取用户
export default router.post(
  "/",
  validateFields({
    messagesPerSummary: z.number(),
    shortTermLimit: z.number(),
    summaryMaxLength: z.number(),
    summaryLimit: z.number(),
    ragLimit: z.number(),
    deepRetrieveSummaryLimit: z.number(),
    modelOnnxFile: z.array(z.string()),
    modelDtype: z.string(),
  }),
  async (req, res) => {
    const { messagesPerSummary, shortTermLimit, summaryMaxLength, summaryLimit, ragLimit, deepRetrieveSummaryLimit, modelOnnxFile, modelDtype } =
      req.body;

    if (
      isEletron() &&
      modelOnnxFile.some((seg: string) => !seg || seg === "." || seg === ".." || seg.includes("/") || seg.includes("\\"))
    ) {
      return res.status(400).send(error("无效的模型路径"));
    }

    const safeModelOnnxFile = isEletron() ? modelOnnxFile : DEFAULT_MODEL_ONNX_FILE;
    const safeModelDtype = isEletron() ? modelDtype : DEFAULT_MODEL_DTYPE;

    await setUserSettings({
      messagesPerSummary: String(messagesPerSummary),
      shortTermLimit: String(shortTermLimit),
      summaryMaxLength: String(summaryMaxLength),
      summaryLimit: String(summaryLimit),
      ragLimit: String(ragLimit),
      deepRetrieveSummaryLimit: String(deepRetrieveSummaryLimit),
      modelOnnxFile: JSON.stringify(safeModelOnnxFile),
      modelDtype: safeModelDtype,
    });

    res.status(200).send(success("保存设置成功"));
  },
);
