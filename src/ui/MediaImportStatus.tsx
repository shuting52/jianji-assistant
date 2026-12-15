import type {MediaImportState} from "../desktop/useCreativeLibrary";
import "./mediaImportStatus.css";
export function MediaImportStatus({state,onRetry}:{state:MediaImportState;onRetry:()=>void}){
 const background=state.timelineCommitted===true;
 const title=state.phase==="preparing"
  ? `${background?"正在验证并优化":"正在准备预览"} ${state.completed}/${state.total}`
  : state.failed
   ? `${state.failed} 份${background?"来源验证／预览尚未完成":"素材尚未完成导入"}`
   : "素材导入未完成";
 const detail=background
  ? state.phase==="preparing"
    ? "片段已先放入时间轴；来源验证、代理档与缩略图会在背景完成。"
    : "片段占位会保留，但来源验证成功前不会假装可播放；输出仍会重新验证。"
  : state.phase==="preparing"
   ? "准备好后才会加入时间轴，请稍候。"
   : "失败项目没有加入时间轴；其他已完成的剪辑不会回退。";
 return <section className="media-import-status" aria-live="polite" aria-atomic="true" data-testid="media-import-status"><div><strong>{title}</strong><span>{detail}</span></div>{state.failed>0&&state.phase!=="preparing"?<button type="button" onClick={onRetry}>{background?"重试来源验证":"重试失败项目"}</button>:null}{state.phase!=="preparing"?<details><summary>查看原因</summary><p>{state.message}</p></details>:null}</section>;
}
