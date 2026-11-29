import * as ONNX_WEB from "onnxruntime-web";
import { pipeline, env as transformersEnv, FeatureExtractionPipeline } from "@huggingface/transformers";
import path from "path";
import fs from "fs";
import isPathInside from "is-path-inside";
import getPath, { isEletron } from "@/utils/getPath";
import { getUserSettings } from "@/utils/userConfig";

// ── 模型配置 ──
const DEFAULT_MODEL_ONNX_FILE = ["all-MiniLM-L6-v2", "onnx", "model_fp16.onnx"];
const DEFAULT_MODEL_DTYPE = "fp16" as const;
let extractor: FeatureExtractionPipeline | null = null;
let extractorConfigKey = "";

export async function initEmbedding(): Promise<void> {
  const modelObj = isEletron()
    ? await getUserSettings({
        modelOnnxFile: JSON.stringify(DEFAULT_MODEL_ONNX_FILE),
        modelDtype: DEFAULT_MODEL_DTYPE,
      })
    : {
        modelOnnxFile: JSON.stringify(DEFAULT_MODEL_ONNX_FILE),
        modelDtype: DEFAULT_MODEL_DTYPE,
      };
  const currentConfigKey = `${modelObj.modelOnnxFile}:${modelObj.modelDtype}`;
  if (extractor && extractorConfigKey === currentConfigKey) return;
  if (extractor) await disposeEmbedding();

  const rawModelOnnxFile = modelObj.modelOnnxFile ? JSON.parse(modelObj.modelOnnxFile) : DEFAULT_MODEL_ONNX_FILE;
  const modelOnnxFile: string[] = Array.isArray(rawModelOnnxFile) ? rawModelOnnxFile.map(String) : DEFAULT_MODEL_ONNX_FILE;
  const modelDtype = modelObj.modelDtype ?? DEFAULT_MODEL_DTYPE;
  const modelsRoot = path.resolve(getPath("models"));
  const onnxPath = path.resolve(modelsRoot, ...modelOnnxFile);
  if (
    !modelOnnxFile.length ||
    modelOnnxFile.some((seg) => !seg || seg === "." || seg === ".." || seg.includes("/") || seg.includes("\\")) ||
    !isPathInside(onnxPath, modelsRoot)
  ) {
    throw new Error("无效的 Embedding 模型路径");
  }
  if (!fs.existsSync(onnxPath)) {
    throw new Error(`Embedding 模型文件不存在: ${onnxPath}`);
  }

  transformersEnv.allowRemoteModels = false;
  transformersEnv.allowLocalModels = true;
  transformersEnv.localModelPath = getPath("models").replace(/\\/g, "/") + "/";

  const modelFolder = modelOnnxFile[0];
  // @ts-ignore - pipeline 重载联合类型过于复杂
  extractor = await pipeline("feature-extraction", modelFolder, { dtype: modelDtype });
  extractorConfigKey = currentConfigKey;
}

export async function getEmbedding(text: string): Promise<number[]> {
  if (!extractor) await initEmbedding();
  const output = await extractor!(text, { pooling: "mean", normalize: true });
  return Array.from(output.data as Float32Array);
}

export function cosineSimilarity(a: number[], b: number[]): number {
  return a.reduce((dot, v, i) => dot + v * b[i], 0);
}

export async function disposeEmbedding(): Promise<void> {
  await extractor?.dispose?.();
  extractor = null;
  extractorConfigKey = "";
}
