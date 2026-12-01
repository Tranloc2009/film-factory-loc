import {profileGuidelines} from './schema.ts';
import type {ProductionManifest, ProductionProfile, Scene, Story} from './schema.ts';

export interface DirectionFinding {
  severity: 'error' | 'warning' | 'info';
  sceneId?: string;
  code: string;
  message: string;
}

export interface StoryQCResult {
  pass: boolean;
  checks: {
    hasHook: boolean;
    hasEnding: boolean;
    minScenes: boolean;
    uniqueSceneIds: boolean;
    validTwists: boolean;
    hasSpokenContent: boolean;
    noRepeatedNarration: boolean;
    shotVariety: boolean;
    durationWithinProfile: boolean;
    allDialogueHaveSpeakers: boolean;
  };
  totalEstimatedSeconds: number;
  profileRange: {min: number; max: number};
  findings: DirectionFinding[];
  humanReviewRequired: string[];
}

export function analyzeStoryDirection(
  story: Story,
  profile: ProductionProfile = 'tiktok-discovery',
  manifest?: ProductionManifest,
): StoryQCResult {
  const findings: DirectionFinding[] = [];
  const guide = profileGuidelines[profile];
  const ids = story.scenes.map(s => s.id);
  const uniqueSceneIds = new Set(ids).size === ids.length;
  const hasHook = story.scenes[0]?.beat === 'hook';
  const hasEnding = story.scenes.at(-1)?.beat === 'ending';
  const minScenes = story.scenes.length >= 2;

  if (!hasHook) {
    findings.push({severity: 'warning', sceneId: story.scenes[0]?.id, code: 'missing-hook', message: 'Cảnh đầu chưa đặt beat = "hook". Nên mở đầu câu chuyện ngay trong 1–3 giây đầu.'});
  } else if (story.scenes[0].seconds > 5.5) {
    findings.push({severity: 'info', sceneId: story.scenes[0].id, code: 'slow-hook', message: `Cảnh mở đầu đang dài ${story.scenes[0].seconds.toFixed(1)}s; với TikTok nên giữ hook gọn khoảng 1.5–4 giây.`});
  }
  if (!hasEnding) {
    findings.push({severity: 'warning', sceneId: story.scenes.at(-1)?.id, code: 'missing-ending', message: 'Cảnh cuối chưa đặt beat = "ending".'});
  }

  // Twist & clue validation
  let validTwists = true;
  for (const [idx, twist] of story.twists.entries()) {
    const pos = ids.indexOf(twist.scene);
    if (pos < 1 || twist.clueScenes.some(c => !ids.slice(0, pos).includes(c))) {
      validTwists = false;
      findings.push({severity: 'error', sceneId: twist.scene, code: 'invalid-twist-order', message: `Cú twist ${idx + 1} tham chiếu cảnh hoặc manh mối sai thứ tự thời gian.`});
    }
  }

  // Spoken content & repeated narration
  let spokenCount = 0;
  let noRepeatedNarration = true;
  let allDialogueHaveSpeakers = true;
  const seenNarrations = new Set<string>();
  for (const scene of story.scenes) {
    const norm = scene.narration.trim().toLowerCase();
    if (norm || scene.dialogue.length) spokenCount++;
    else {
      findings.push({severity: 'warning', sceneId: scene.id, code: 'empty-narration', message: `Cảnh ${scene.id} chưa có lời kể hay lời thoại.`});
    }
    if (norm && norm.length > 16) {
      if (seenNarrations.has(norm)) {
        noRepeatedNarration = false;
        findings.push({severity: 'warning', sceneId: scene.id, code: 'repeated-narration', message: `Cảnh ${scene.id} lặp lại nguyên văn lời kể của cảnh trước.`});
      }
      seenNarrations.add(norm);
    }
    if (scene.seconds > 16) {
      findings.push({severity: 'info', sceneId: scene.id, code: 'long-scene', message: `Cảnh ${scene.id} dài ${scene.seconds.toFixed(1)}s; cân nhắc tách nhịp để tránh đứng hình.`});
    }
    for (const d of scene.dialogue) {
      if (!d.speaker) allDialogueHaveSpeakers = false;
    }
  }

  // Shot & camera move variety check
  let consecutiveShot = 1;
  let consecutiveMove = 1;
  let repetitiveShots = false;
  for (let i = 1; i < story.scenes.length; i++) {
    const prev = story.scenes[i - 1];
    const curr = story.scenes[i];
    if (curr.shot === prev.shot) {
      consecutiveShot++;
      if (consecutiveShot >= 3) {
        repetitiveShots = true;
        findings.push({severity: 'warning', sceneId: curr.id, code: 'repetitive-shot', message: `Cảnh ${curr.id}: lặp góc máy "${curr.shot}" ${consecutiveShot} cảnh liên tiếp.`});
      }
    } else consecutiveShot = 1;

    if (curr.move === prev.move && curr.move !== 'hold') {
      consecutiveMove++;
      if (consecutiveMove >= 3) {
        findings.push({severity: 'info', sceneId: curr.id, code: 'repetitive-move', message: `Cảnh ${curr.id}: chuyển động "${curr.move}" lặp ${consecutiveMove} cảnh liên tiếp.`});
      }
    } else consecutiveMove = 1;

    // Screen direction continuity check for same lead character
    const prevLead = prev.actors[0];
    const currLead = curr.actors[0];
    if (prevLead && currLead && prevLead.id === currLead.id && prev.location === curr.location && prevLead.facing !== currLead.facing && prevLead.action !== 'turn' && currLead.action !== 'turn') {
      findings.push({severity: 'info', sceneId: curr.id, code: 'axis-flip', message: `Cảnh ${curr.id}: nhân vật ${currLead.id} đổi hướng mặt đột ngột trong cùng bối cảnh "${curr.location}".`});
    }
  }

  const uniqueShots = new Set(story.scenes.map(s => s.shot)).size;
  const shotVariety = !repetitiveShots && (story.scenes.length < 3 || uniqueShots >= 2);
  const totalEstimatedSeconds = Number(story.scenes.reduce((n, s) => n + s.seconds, 0).toFixed(1));
  const durationWithinProfile = totalEstimatedSeconds >= guide.minSeconds * 0.75 && totalEstimatedSeconds <= guide.maxSeconds * 1.15;
  if (!durationWithinProfile) {
    findings.push({
      severity: 'info',
      code: 'profile-duration',
      message: `Tổng thời lượng ước tính (${totalEstimatedSeconds}s) nằm ngoài dải gợi ý ${guide.minSeconds}–${guide.maxSeconds}s của hồ sơ ${guide.nameVi}.`,
    });
  }

  // Check asset coverage if manifest is present
  if (manifest && manifest.production.visualMode !== 'procedural') {
    const withBg = manifest.production.scenes.filter(s => s.backgroundAssetId).length;
    if (withBg === 0 && manifest.production.visualMode === 'artwork') {
      findings.push({severity: 'warning', code: 'no-scene-artwork', message: 'Chế độ Ảnh cảnh nhập (Artwork) chưa gắn ảnh nền cho cảnh nào; hệ thống sẽ dùng nền SVG dự phòng.'});
    }
  }

  const checks = {
    hasHook,
    hasEnding,
    minScenes,
    uniqueSceneIds,
    validTwists,
    hasSpokenContent: spokenCount > 0,
    noRepeatedNarration,
    shotVariety,
    durationWithinProfile,
    allDialogueHaveSpeakers,
  };

  const pass = minScenes && uniqueSceneIds && validTwists && checks.hasSpokenContent && allDialogueHaveSpeakers;

  return {
    pass,
    checks,
    totalEstimatedSeconds,
    profileRange: {min: guide.minSeconds, max: guide.maxSeconds},
    findings,
    humanReviewRequired: [
      'Đánh giá sức nặng cảm xúc và tính bất ngờ thật sự của cú twist (máy không thể chấm chất lượng nghệ thuật).',
      'Kiểm tra đọc rõ phụ đề tiếng Việt, dấu thanh và khoảng trống vùng an toàn TikTok.',
      'Xác nhận giấy phép tài nguyên hình ảnh/âm thanh và khai báo nội dung AI khi đăng tải.',
    ],
  };
}

/**
 * Deterministic optional shot & movement balancer (only runs when explicitly clicked by user).
 * Preserves 100% of narration, dialogue, actors, locations, and plot events.
 */
export function balanceShotSequence(story: Story): Story {
  const shotPoolByBeat: Record<Scene['beat'], Scene['shot'][]> = {
    hook: ['close', 'pov', 'low-angle'],
    setup: ['establishing', 'wide', 'medium'],
    escalation: ['medium', 'over-shoulder', 'profile', 'high-angle', 'insert'],
    reveal: ['close', 'dutch-angle', 'reaction', 'extreme'],
    ending: ['wide', 'medium', 'low-angle'],
  };
  const movePoolByBeat: Record<Scene['beat'], Scene['move'][]> = {
    hook: ['dolly-in', 'focus', 'slow-zoom'],
    setup: ['pan', 'track', 'hold'],
    escalation: ['track', 'dolly-in', 'pan', 'tilt'],
    reveal: ['reveal', 'dolly-out', 'focus', 'dutch'],
    ending: ['dolly-out', 'slow-zoom', 'hold'],
  };

  let prevShot = '';
  let prevMove = '';
  const scenes = story.scenes.map((scene, idx) => {
    const shotCandidates = shotPoolByBeat[scene.beat];
    const moveCandidates = movePoolByBeat[scene.beat];
    const shot = scene.shot === prevShot
      ? (shotCandidates.find(s => s !== prevShot) ?? scene.shot)
      : scene.shot;
    const move = scene.move === prevMove
      ? (moveCandidates.find(m => m !== prevMove) ?? moveCandidates[idx % moveCandidates.length])
      : scene.move;
    prevShot = shot;
    prevMove = move;
    return {...scene, shot, move};
  });
  return {...story, scenes};
}
