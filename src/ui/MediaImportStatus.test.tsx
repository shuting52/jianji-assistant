import {describe,it,expect} from "vitest";
import {renderToStaticMarkup} from "react-dom/server";
import {MediaImportStatus} from "./MediaImportStatus";
describe("visible import state",()=>{
 it("shows preparation without claiming timeline import complete",()=>{const html=renderToStaticMarkup(<MediaImportStatus state={{phase:"preparing",total:3,completed:1,failed:0,message:""}} onRetry={()=>{}}/>);expect(html).toContain("正在准备预览 1/3");expect(html).toContain("准备好后才会加入时间轴");expect(html).not.toContain("重试失败项目");});
 it("states that a listed library asset is placed while verification continues",()=>{const html=renderToStaticMarkup(<MediaImportStatus state={{phase:"preparing",total:1,completed:0,failed:0,message:"",timelineCommitted:true}} onRetry={()=>{}}/>);expect(html).toContain("正在验证并优化 0/1");expect(html).toContain("片段已先放入时间轴");expect(html).not.toContain("准备好后才会加入时间轴");});
 it("retries source verification without pretending a provisional clip is playable",()=>{const html=renderToStaticMarkup(<MediaImportStatus state={{phase:"failed",total:1,completed:1,failed:1,message:"proxy failed",timelineCommitted:true}} onRetry={()=>{}}/>);expect(html).toContain("1 份来源验证／预览尚未完成");expect(html).toContain("重试来源验证");expect(html).toContain("不会假装可播放");expect(html).not.toContain("失败项目没有加入时间轴");});
 it("exposes partial failure and retry separately from expandable detail",()=>{const html=renderToStaticMarkup(<MediaImportStatus state={{phase:"partial",total:3,completed:3,failed:1,message:"fixture encoder failure"}} onRetry={()=>{}}/>);expect(html).toContain("1 份素材尚未完成导入");expect(html).toContain("重试失败项目");expect(html).toContain("<details>");expect(html).toContain("fixture encoder failure");expect(html).not.toContain("原项目保留不变");});
});
