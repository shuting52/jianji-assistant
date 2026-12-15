# 剪辑助手工具（改造说明）

本仓库由开源项目 Editkin 0.15.0 社区源码版改造而来，遵循 GPL-3.0-or-later，
原版权与许可证声明保留不变。

## 改造内容

1. **界面全简体**：界面文案、弹窗、错误提示、默认轨道名、网页标题全部改为简体中文，
   台湾用词同步换成大陆习惯（项目、视频、文件、导出、界面、默认、跟踪、抠像等）。
   `index.html` 语言标记为 `zh-CN`。
2. **2027 新年皮肤**：深酒红 `#5C0E14` + 中国红 `#C81E1E` + 鎏金 `#D4AF37` + 奶油金 `#FFE9C4`，
   与卡密后台同款配色；顶栏酒红渐变加鎏金细线，登录页带灯笼与 2027 大字水印。
   主题名为 `newyear2027`，为唯一默认主题。
3. **卡密登录**：启动先验证卡密，通过后才进入剪辑界面。
   - 服务端：`https://license.chengshuting.eu.cc`（与卡密后台 kami-admin-build 同一服务端）
   - 首次登录：`POST /activate`，参数 `{ key, machine, app, app_name, version }`，激活并绑定机器码
   - 启动复查：`POST /check`，参数同上；断网且本地授权未到期时允许离线进入并提示离线模式
   - 失败返回 `{ ok: false, error: "卡密无效" }` 等简体提示，直接显示给用户
   - 机器码为本机持久化的随机 UUID；换电脑或重装后提示绑定不符时，
     管理员在卡密后台对该卡执行「强制解绑」后重新登录即可
   - 登录页支持记住卡密、粘贴卡密；进入后右下角显示卡种与到期时间，可退出登录
   - Tauri CSP 已放行卡密服务器域名
4. **软件名与包名**：软件名统一为「剪辑助手工具」，包名 `top.jianji.APP`。
   已同步到网页标题、窗口标题、顶栏品牌、Tauri `productName`/`identifier`、
   Electron 打包名与 Windows 版本信息。内部协议名（EditGraph、插件 schema、环境变量）
   保持不变，以免破坏项目文件兼容。

## 本地运行与构建

```sh
npm ci
npm run dev      # 网页预览 http://127.0.0.1:5173（含卡密登录）
npm run build    # 网页构建到 dist/
npm test         # 单元测试
```

## Windows 桌面版说明

桌面壳有两条路线，配置都已改好名称与包名：

- **Tauri**：`src-tauri/tauri.conf.json`（标识 `top.jianji.APP`），Windows 目标为 NSIS 安装包
  （`src-tauri/tauri.windows.conf.json`）。打包需要 Rust 工具链，以及 `vendor/` 下的
  Node、FFmpeg、Whisper、hao-core 等运行时；这些运行时不在社区源码内，需另行准备。
- **Electron**：`forge.config.cjs`（应用名「剪辑助手工具」，`appBundleId` 为 `top.jianji.APP`）。
  打包需要 `.desktop-resources/` 运行时资源，同样不在社区源码内。

网页版可以导入素材、预览和编辑时间线，但不能渲染导出视频；
完整自动剪辑与视频输出需要带运行时的桌面版。
