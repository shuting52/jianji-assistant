export type SemanticHighlightRole = "method" | "evidence" | "problem" | "payoff" | "specific" | "housekeeping" | "invalidated";

export interface SemanticHighlightSignals {
  roles: SemanticHighlightRole[];
  bonus: number;
  penalty: number;
  reasons: string[];
}

const HOUSEKEEPING = /(按赞|订阅|信息栏|置顶留言|抽奖|课程链接|产品价格|赞助|折扣码|社群贴文|公告|谢谢大家|\bsponsor(?:ed)?\b|\bsubscribe\b|description|link below|pinned comment|giveaway|course link|community post|announcements?|discount|prices?)/iu;
const METHOD = /(方法|步骤|先框|再把|不要硬猜|手动修正|修正暖机|重跑|清空缓存|关掉|放进|移出|移到|重建|保留|应用|\bmethod\b|\bstep\b|\bdraw\b|\bthen\b|\bmove\b|\bput\b|\bdisable\b|\bstop\b|\bkeep\b|\bclear(?:ing)?\b|\brebuild(?:ing)?\b|manual correction|instead of guessing)/iu;
const EVIDENCE = /(实测|测试|重跑|中位数|平均|掉帧|哈希|完整回来|恢复|从.{0,18}(?:降|升|变成)|(?:一|两|二|三|四|五|六|七|八|九|十|百|千|万|百分之|\d).{0,5}(?:秒|次|倍|分钟|%)|\bmedian\b|\bacross\b|\bhash\b|\brestor(?:e|ed|ing)\b|dropped frames|\bfrom\b.{0,28}\bto\b|\b(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|eighteen|forty seven|\d+)\b.{0,8}\b(?:seconds?|times?|minutes?|percent)\b)/iu;
const PROBLEM = /(突然|打不开|空白|坏|跑错|遮住|遮挡|漂走|卡住|但是|可是|直到|才发现|不是视频|\bbut\b|would not open|looked empty|\bbroken\b|\bhidden\b|occlusion|\bdrift\b|\bstall|only after|\brealize\b)/iu;
const PAYOFF = /(这样|真正有效|真正的|完整回来|不会.{0,12}(?:漂|卡)|能保持|只延迟|差异不是|结果是|\buseful change\b|\bnow\b|\btherefore\b|\brestored\b|\bsurvives\b|\bstays readable\b|the difference came from|delayed.{0,12}\bonly\b)/iu;
const SPECIFIC = /(GPU|CPU|四 ?K|4 ?K|缓存|解码|队列|线程|来源档|索引|自动备份|低信心|分析范围|镜头切换|tracking region|scene cut|confidence frames|decode queue|interface thread|background task|source hash|index|backup|cache)/iu;
const STRONGLY_INVALIDATED = /(完全无效|不能拿来当结论|不能代表结论|刚才那个.{0,12}结果|not the (?:real )?result|must not be used as the conclusion|cannot be used as the conclusion)/iu;
const INVALID_DISCOVERY = /(看似|看起来|跑错|缓存.{0,8}(?:没|没有)清|忘了|\blooked\b.{0,24}\bbut\b|first result.{0,24}\bbut\b|forgot(?:ten)?|warm cache.{0,12}invalid)/iu;

export function analyzeSemanticHighlightSignals(text: string): SemanticHighlightSignals {
  const normalized = text.normalize("NFKC");
  const roles: SemanticHighlightRole[] = [];
  const reasons: string[] = [];
  let bonus = 0; let penalty = 0;
  const add = (role: SemanticHighlightRole, value: number, reason: string) => { roles.push(role); bonus += value; reasons.push(reason); };
  if (METHOD.test(normalized)) add("method", .25, "包含可运行方法");
  if (EVIDENCE.test(normalized)) add("evidence", .25, "包含可验证证据");
  if (PROBLEM.test(normalized)) add("problem", .18, "创建问题或转折");
  if (PAYOFF.test(normalized)) add("payoff", .22, "交付结果或解法");
  if (SPECIFIC.test(normalized)) add("specific", .16, "包含具体技术细节");
  if (HOUSEKEEPING.test(normalized)) { roles.push("housekeeping"); penalty += .72; reasons.push("宣传或流程性口播"); }
  if (STRONGLY_INVALIDATED.test(normalized)) { roles.push("invalidated"); penalty += .68; reasons.push("内容明示为无效结果"); }
  else if (INVALID_DISCOVERY.test(normalized)) { roles.push("invalidated"); penalty += .4; reasons.push("包含尚未校正的结果"); }
  return { roles: [...new Set(roles)], bonus, penalty, reasons };
}
