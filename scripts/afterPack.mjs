/**
 * Takes out of the packed app what no screen can use. "dxcompiler.dll" compiles shaders of WebGPU, which Hexed never
 * asks for: 26 MB on the disk and 8.5 MB of the download. The software drawing of Chromium (SwiftShader, Vulkan)
 * stays, for computers without a graphics card that works.
 */
import { rm } from "node:fs/promises";
import { join } from "node:path";

// Without "force", so that the build stops and somebody looks when Electron changes its files.
export default ({ appOutDir }) => rm(join(appOutDir, "dxcompiler.dll"));
