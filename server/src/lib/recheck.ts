import type { PrivacyBox } from '../image.js';

export type AiVerdict = 'fixed' | 'not_fixed' | 'uncertain';

export type AiCompareResult = {
  accept: boolean;
  reason: string;
  sameScene: boolean;
  verdict: AiVerdict;
  confidence: number;
  summary: string;
  privacyBoxes: PrivacyBox[];
};

export type RecheckDecisionInput = {
  type: 'reported' | 'fixed' | 'recheck';
  currentStatus: 'pending' | 'reported' | 'fixed';
  isGuest: boolean;
  isOwnerOrAdmin: boolean;
  priorFormalClaims: number;
  priorAiVerifiedClaim?: boolean;
  aiCompare?: AiCompareResult;
};

export type RecheckDecision =
  | { accepted: false; httpStatus: 400; error: string }
  | {
      accepted: true;
      storedType: 'reported' | 'fixed' | 'fixed_claim' | 'recheck';
      nextStatus: 'pending' | 'reported' | 'fixed';
      markAiVerified: boolean;
      aiVerifyNote: string;
      message: string;
    };

/**
 * 复查与 AI 前后对比核验的核心策略模块（纯函数，无 I/O）：
 * 1. 过滤不相关图片、非同一场景、以及 AI 确认障碍仍在的刷分请求
 * 2. 正式市民 + AI 高置信度核验清理 => 立即标为「已整改」并授予「AI 核验已整改」徽章
 * 3. AI 结论不确定（如弱光/角度偏差/模拟同图）=> 平滑回退到「发布者/管理员或 2 位正式市民确认」
 * 4. 访客严禁触发自动结案，保持分层防刷安全边界
 */
export function decideRecheckOutcome(input: RecheckDecisionInput): RecheckDecision {
  const { type, currentStatus, isGuest, isOwnerOrAdmin, priorFormalClaims, priorAiVerifiedClaim, aiCompare } = input;

  if (type === 'reported') {
    return {
      accepted: true,
      storedType: 'reported',
      nextStatus: currentStatus === 'pending' ? 'reported' : currentStatus,
      markAiVerified: false,
      aiVerifyNote: '',
      message: isGuest
        ? '已记录反映进度（已累计 +5 公益分，升级正式账号后入榜并永久保存）'
        : '已记录，积分 +5',
    };
  }

  if (type === 'recheck') {
    return {
      accepted: true,
      storedType: 'recheck',
      nextStatus: currentStatus,
      markAiVerified: false,
      aiVerifyNote: '',
      message: isGuest
        ? '已记录现场复查（已累计 +20 公益分，升级正式账号后永久保存）'
        : '感谢复查，积分 +20',
    };
  }

  // type === 'fixed'
  if (aiCompare) {
    if (!aiCompare.accept) {
      return {
        accepted: false,
        httpStatus: 400,
        error: aiCompare.reason || '请上传真实的现场环境照片',
      };
    }
    if (!aiCompare.sameScene && aiCompare.confidence >= 70) {
      return {
        accepted: false,
        httpStatus: 400,
        error: aiCompare.summary
          ? `AI 对比发现复查照与原场景不符（${aiCompare.summary}），请在同一位置现场重拍`
          : 'AI 对比发现复查照与原问题点场景差异较大，请在同一路段/设施现场重拍',
      };
    }
    if (aiCompare.verdict === 'not_fixed' && aiCompare.confidence >= 70) {
      return {
        accepted: false,
        httpStatus: 400,
        error: aiCompare.summary
          ? `AI 对比原图发现障碍尚未清理（${aiCompare.summary}），暂不能标为已整改；如问题仍在请点「还是老样子」`
          : 'AI 对比原图发现障碍可能尚未清理，暂不能标为已整改；如问题仍在请点「还是老样子」',
      };
    }
  }

  const aiConfirmedFixed =
    !!aiCompare && aiCompare.verdict === 'fixed' && aiCompare.sameScene && aiCompare.confidence >= 75;

  if (isGuest) {
    return {
      accepted: true,
      storedType: 'fixed_claim',
      nextStatus: currentStatus,
      markAiVerified: false,
      aiVerifyNote: '',
      message: aiConfirmedFixed
        ? 'AI 前后对比初步确认障碍已清理！但访客暂不计入自动结案权重，升级正式账号后即可生效'
        : '已记录整改复查凭证！访客暂不计入自动结案权重，升级正式账号后即可参与结案确认',
    };
  }

  if (aiConfirmedFixed) {
    return {
      accepted: true,
      storedType: 'fixed',
      nextStatus: 'fixed',
      markAiVerified: true,
      aiVerifyNote: aiCompare.summary || 'AI 对比原图与复查照，确认原障碍已清理恢复通行',
      message: 'AI 前后对比验真通过！已打上「AI 核验已整改」标记，积分 +20',
    };
  }

  if (isOwnerOrAdmin || priorFormalClaims >= 1) {
    return {
      accepted: true,
      storedType: 'fixed',
      nextStatus: 'fixed',
      markAiVerified: !!priorAiVerifiedClaim,
      aiVerifyNote: priorAiVerifiedClaim ? aiCompare?.summary || '经复查确认已整改完成' : '',
      message: '已核实整改完成，积分 +20',
    };
  }

  return {
    accepted: true,
    storedType: 'fixed_claim',
    nextStatus: currentStatus,
    markAiVerified: false,
    aiVerifyNote: '',
    message:
      '已记录整改复查凭证（积分 +20），AI 建议人工二次复核，再有 1 位正式市民或发布者确认后将正式标为「已整改」',
  };
}
