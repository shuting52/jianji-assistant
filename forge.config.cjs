const pfxFile = process.env.HAO_WINDOWS_CERTIFICATE_FILE;
const pfxPassword = process.env.HAO_WINDOWS_CERTIFICATE_PASSWORD;
const signToolPath = process.env.HAO_WINDOWS_SIGNTOOL_PATH;
const signWithParams = process.env.HAO_WINDOWS_SIGN_PARAMS;

if ((pfxFile && !pfxPassword) || (!pfxFile && pfxPassword)) throw new Error("HAO Windows PFX 签名需要 certificate file 与 password 同时存在");
if ((signToolPath && !signWithParams) || (!signToolPath && signWithParams)) throw new Error("HAO 自定义／云端签名需要 signtool path 与 params 同时存在");
if (pfxFile && signToolPath) throw new Error("PFX 与自定义签名模式不可同时启用");

const windowsSign = signToolPath ? {
  signToolPath,
  signWithParams,
  timestampServer: process.env.HAO_WINDOWS_TIMESTAMP_URL ?? "http://timestamp.acs.microsoft.com",
  hashes: ["sha256"],
} : undefined;
const squirrelSigning = pfxFile ? { certificateFile: pfxFile, certificatePassword: pfxPassword } : windowsSign ? { windowsSign } : {};

module.exports = {
  packagerConfig: {
    asar: true,
    name: "剪辑助手工具",
    executableName: "剪辑助手工具",
    appBundleId: "top.jianji.APP",
    win32metadata: {
      CompanyName: "剪辑助手工具",
      FileDescription: "剪辑助手工具",
      ProductName: "剪辑助手工具",
      InternalName: "top.jianji.APP",
      OriginalFilename: "剪辑助手工具.exe",
    },
    ...(windowsSign ? { windowsSign } : {}),
    extraResource: [".desktop-resources/runtime", ".desktop-resources/creative-packs", ".desktop-resources/personal-packs", ".desktop-resources/font-packs", ".desktop-resources/color", ".desktop-resources/plugins"],
    ignore: [
      /^\/src($|\/)/,
      /^\/electron($|\/)/,
      /^\/scripts($|\/)/,
      /^\/public($|\/)/,
      /^\/native\/hao-core($|\/)/,
      /^\/reports($|\/)/,
      /^\/vendor($|\/)/,
      /^\/spikes($|\/)/,
      /^\/\.desktop-resources($|\/)/,
      /^\/\.desktop-product-release-candidates($|\/)/,
      /^\/dev-server/,
    ],
  },
  makers: [
    { name: "@electron-forge/maker-squirrel", config: { name: "top.jianji.APP", authors: "剪辑助手工具", description: "剪辑助手工具：本地优先的自动剪辑工作台（2027新年皮肤，卡密登录）", ...squirrelSigning } },
    { name: "@electron-forge/maker-zip", platforms: ["win32"] },
  ],
};
