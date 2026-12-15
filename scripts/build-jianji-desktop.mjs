// 剪辑助手工具原生版桌面组件构建：service / mcp / remote（不含官方发布清单步骤）
import { build } from "esbuild";
import { buildMaterialColorBundle } from "./lib/material-color-bundle-identity.mjs";

const production = { minify: true, sourcemap: false, legalComments: "none" };

await buildMaterialColorBundle({
  entryPoints: ["src/mcp/server.ts"],
  bundle: true,
  platform: "node",
  target: "node22",
  format: "esm",
  outfile: "desktop-dist/mcp.mjs",
  ...production,
});

await build({
  entryPoints: ["src/service/cli.ts"],
  bundle: true,
  platform: "node",
  target: "node22",
  format: "esm",
  outfile: "desktop-dist/service.mjs",
  define: {
    __EDITKIN_AUTO_ROTO_SERVICE_ARTIFACT_KIND__: JSON.stringify("product"),
  },
  ...production,
});

await build({
  entryPoints: ["src/remote/server.ts"],
  bundle: true,
  platform: "node",
  target: "node22",
  format: "esm",
  outfile: "desktop-dist/remote.mjs",
  ...production,
});

console.log("jianji desktop bundles ok");
