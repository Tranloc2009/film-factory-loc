import {z} from 'zod';
import {
  actions, emotions, locations, moves, people, profiles, props,
  shots, sounds, storySchema, styles, subtitleStyles, themes, transitions,
  profileGuidelines,
} from './schema.ts';
import type {ProductionProfile} from './schema.ts';
import {castLibrary, locationsLibrary} from './assets.ts';

export type ToolkitProfile = ProductionProfile | 'psychological-thriller';

const toolkitProfileSpec: Record<ToolkitProfile, {
  labelVi: string;
  labelEn: string;
  durationRange: string;
  sceneCount: string;
  guidanceVi: string;
}> = {
  'tiktok-discovery': {
    labelVi: 'TikTok Khám phá (30–60 giây)',
    labelEn: 'TikTok Discovery (30–60s)',
    durationRange: '35–55 giây',
    sceneCount: '5–7 cảnh',
    guidanceVi: profileGuidelines['tiktok-discovery'].summaryVi,
  },
  'tiktok-story': {
    labelVi: 'TikTok Kể chuyện (65–90 giây)',
    labelEn: 'TikTok Story (65–90s)',
    durationRange: '65–90 giây',
    sceneCount: '7–10 cảnh',
    guidanceVi: profileGuidelines['tiktok-story'].summaryVi,
  },
  'creator-rewards': {
    labelVi: 'Ứng viên Creator Rewards (65–120 giây)',
    labelEn: 'Creator Rewards Candidate (65–120s)',
    durationRange: '70–105 giây',
    sceneCount: '8–12 cảnh',
    guidanceVi: profileGuidelines['creator-rewards'].summaryVi + ' Lưu ý: hồ sơ chỉ hướng dẫn cấu trúc thời lượng và tính nguyên bản, không khẳng định điều kiện tài khoản.',
  },
  'serialized-mystery': {
    labelVi: 'Bí ẩn nhiều tập (60–120 giây)',
    labelEn: 'Serialized Mystery (60–120s)',
    durationRange: '65–100 giây',
    sceneCount: '7–11 cảnh',
    guidanceVi: profileGuidelines['serialized-mystery'].summaryVi,
  },
  'psychological-thriller': {
    labelVi: 'Kinh dị tâm lý nhiều lớp twist',
    labelEn: 'Psychological Thriller',
    durationRange: '60–90 giây',
    sceneCount: '6–10 cảnh',
    guidanceVi: 'Nhịp chậm có kiểm soát, dùng chi tiết ánh sáng/đạo cụ và 2–3 cú twist nhân quả không dùng lý giải giấc mơ.',
  },
};

export interface ToolkitBundle {
  profile: ToolkitProfile;
  language: 'vi' | 'en';
  profiles: typeof toolkitProfileSpec;
  templates: {
    screenplay: string;
    storyboard: string;
    schema: string;
    characterBible: string;
    sceneVisual: string;
    assetGeneration: string;
    repair: string;
    markdownTemplate: string;
  };
  fullExportMarkdown: string;
}

export function buildExternalWriterToolkit(
  profile: ToolkitProfile = 'tiktok-story',
  language: 'vi' | 'en' = 'vi',
  topicHint = '',
): ToolkitBundle {
  const spec = toolkitProfileSpec[profile];
  const jsonSchema = JSON.stringify(z.toJSONSchema(storySchema, {io: 'input'}), null, 2);
  const castLines = Object.entries(castLibrary)
    .map(([id, c]) => `- ${id} (${c.name}): tóc ${c.hair}, trang phục ${c.clothing}, giọng mặc định ${c.voice}`)
    .join('\n');
  const locLines = Object.entries(locationsLibrary)
    .map(([id, l]) => `- ${id}: ${l.name} (${l.kind})`)
    .join('\n');

  const screenplay = [
    `BẠN LÀ BIÊN KỊCH PHIM HOẠT HÌNH NGẮN DỌC 9:16 CHO TWIST FACTORY (${spec.labelVi}).`,
    `Ngôn ngữ kịch bản: ${language === 'vi' ? 'Tiếng Việt' : 'English'}.`,
    topicHint.trim() ? `Chủ đề / ý tưởng gợi ý: ${topicHint.trim()}` : 'Chủ đề: tự sáng tác một câu chuyện nguyên bản.',
    '',
    'YÊU CẦU BẮT BUỘC:',
    `1. Tổng thời lượng mục tiêu: ${spec.durationRange} (${spec.sceneCount}).`,
    `2. Hồ sơ sản xuất: ${spec.guidanceVi}`,
    '3. Cảnh 1 (beat = "hook") dài 2–3 giây, đặt câu hỏi hoặc hình ảnh gây tò mò ngay lập tức, không mở đầu bằng logo.',
    '4. Xây dựng 2 đến 3 cú twist hợp lý về nhân quả; mỗi cú twist phải chỉ rõ clueScenes xuất hiện TRƯỚC cảnh tiết lộ.',
    '5. Không dùng giấc mơ hoặc mất trí nhớ làm lời giải thích kết thúc.',
    '6. Giữ danh tính nhân vật nhất quán xuyên suốt các cảnh.',
    '7. Đa dạng hóa góc máy và chuyển động camera; không lặp cùng một góc máy quá 2 cảnh liên tiếp.',
    '8. CHỈ sử dụng đúng các giá trị enum hỗ trợ dưới đây.',
    '9. TRẢ VỀ DUY NHẤT MỘT OBJECT JSON HỢP LỆ. KHÔNG viết chữ giải thích bên ngoài JSON.',
    '',
    'ENUM HỢP LỆ:',
    `- genre: ${themes.join(', ')}`,
    `- style: ${styles.join(', ')}`,
    `- subtitleStyle: ${subtitleStyles.join(', ')}`,
    `- voice: ${profiles.join(', ')}`,
    `- location: ${locations.join(', ')}`,
    `- actor id: ${people.join(', ')}`,
    `- action: ${actions.join(', ')}`,
    `- expression: ${emotions.join(', ')}`,
    `- shot: ${shots.join(', ')}`,
    `- move: ${moves.join(', ')}`,
    `- prop: ${props.join(', ')}`,
    `- sound: ${sounds.join(', ')}`,
    `- transition: ${transitions.join(', ')}`,
    '',
    'BẮT ĐẦU VIẾT STORY JSON NGAY.',
  ].join('\n');

  const storyboard = [
    `HÃY CHUYỂN KỊCH BẢN SAU THÀNH BẢNG PHÂN CẢNH CHI TIẾT (STORYBOARD) DẠNG MARKDOWN CHO TWIST FACTORY (${spec.labelVi}).`,
    'Với mỗi cảnh, ghi rõ: số cảnh, bối cảnh, thời lượng (giây), mô tả hình ảnh (VISUAL), lời kể (NARRATION), lời thoại (DIALOGUE), nhân vật (CHARACTER), hành động (ACTION), biểu cảm (EXPRESSION), góc máy (CAMERA), chuyển động (CAMERA_MOVE), ánh sáng (LIGHTING), âm thanh (SOUND), nhạc nền (MUSIC), chuyển cảnh (TRANSITION).',
    'Cuối cùng liệt kê từng cú twist (TWIST 01, TWIST 02) kèm CLUES là danh sách mã cảnh manh mối đứng trước cảnh tiết lộ.',
    '',
    'DANH SÁCH BỐI CẢNH HỖ TRỢ:',
    locLines,
    '',
    'DANH SÁCH NHÂN VẬT HỖ TRỢ:',
    castLines,
  ].join('\n');

  const characterBible = [
    '# CHARACTER BIBLE TEMPLATE — TWIST FACTORY',
    'Hãy tạo hồ sơ nhân vật nhất quán để dùng xuyên suốt nhiều cảnh và nhiều tập phim:',
    '',
    'Cho mỗi nhân vật, cung cấp:',
    '- Character ID (student / young-man / young-woman / adult / elder / stranger hoặc ID mới)',
    '- Display Name',
    '- Age & Role',
    '- Hair (kiểu tóc, màu tóc cố định)',
    '- Face & Distinguishing Features (đặc điểm nhận diện cố định)',
    '- Clothing & Accessories (trang phục cố định xuyên suốt tập)',
    '- Color Palette (3 mã màu HEX chính)',
    '- Voice Profile (narrator / bright / low + nhịp nói)',
    '- Prompt chuẩn để vẽ PNG nền trong suốt (front view, side view, 4 biểu cảm chính: neutral, surprised, afraid, tense)',
  ].join('\n');

  const sceneVisual = [
    '# SCENE VISUAL PROMPT TEMPLATE (9:16 VERTICAL — NO TEXT IN IMAGE)',
    'Dùng để tạo hình nền 2.5D hoặc minh họa cảnh bằng công cụ ảnh bên ngoài rồi nhập vào Asset Library của TWIST FACTORY:',
    '',
    '- Aspect Ratio: 9:16 (1080x1920 hoặc cao hơn)',
    '- Style: Cinematic dark atmospheric animation background, rich lighting, clean foreground/midground/background depth separation',
    '- Subject: [MÔ TẢ BỐI CẢNH TỪ TRƯỜNG VISUAL CỦA CẢNH]',
    '- Lighting: [night / window / neon / phone glow / flicker]',
    '- Composition: Leave clean lower-third breathing room for TikTok subtitles and right-side UI safe zone; no watermark, no text, no UI chrome.',
  ].join('\n');

  const assetGeneration = [
    '# ASSET-GENERATION PROMPT PACK — TWIST FACTORY HYBRID 2.5D',
    'Để tận dụng chế độ Hybrid 2.5D của Studio, tạo tách lớp các tài nguyên sau rồi tải lên Asset Library:',
    '',
    '1. BACKGROUND LAYER (PNG/WebP 1080x1920):',
    '   "Vertical 9:16 stylized cinematic background of [LOCATION], moody atmospheric lighting, clear depth perspective, no characters, no text."',
    '',
    '2. CHARACTER CUTOUT (Transparent PNG 1024x1536):',
    '   "Full-body 2D animated character cutout of [CHARACTER BIBLE DESCRIPTION], [EXPRESSION], [POSE], clean dark line art, isolated on transparent background, consistent outfit."',
    '',
    '3. FOREGROUND / PROP OVERLAY (Transparent PNG):',
    '   "Isolated foreground silhouette / prop of [PROP], soft depth edge, transparent background, matching cinematic palette."',
    '',
    'Lưu ý bản quyền: Luôn ghi lại nguồn, công cụ tạo và quyền sử dụng thương mại trong mục Giấy phép của Asset Library.',
  ].join('\n');

  const repair = [
    'Kịch bản JSON sau gặp lỗi xác thực schema trong TWIST FACTORY.',
    'Hãy giữ nguyên nội dung câu chuyện và chỉ sửa các trường báo lỗi bên dưới, trả về duy nhất JSON hợp lệ:',
    '',
    '[DÁN THÔNG BÁO LỖI XÁC THỰC TẠI ĐÂY]',
    '',
    '[DÁN KỊCH BẢN GỐC TẠI ĐÂY]',
  ].join('\n');

  const markdownTemplate = [
    '# TITLE: Tin nhắn lúc 0 giờ',
    `LANGUAGE: ${language === 'vi' ? 'Vietnamese' : 'English'}`,
    'GENRE: Mystery',
    'DURATION: 45 seconds',
    '',
    '## SCENE 01 — APARTMENT — NIGHT',
    'DURATION: 4 seconds',
    'VISUAL:',
    'Minh đứng trong căn hộ tối, màn hình điện thoại bỗng sáng lên với tin nhắn từ chính số mình.',
    'NARRATION:',
    'Đúng 0 giờ, điện thoại tôi nhận được tin nhắn gửi từ chính số của tôi.',
    'CHARACTER: student',
    'ACTION: read-message',
    'EXPRESSION: surprised',
    'CAMERA: close-up',
    'CAMERA_MOVE: dolly-in',
    'LIGHTING: phone',
    'SOUND: ping',
    'MUSIC: tense',
    '',
    '## SCENE 02 — HALLWAY — NIGHT',
    'DURATION: 6 seconds',
    'VISUAL:',
    'Hành lang tầng 7 dài hun hút, đèn trần nhấp nháy cạnh cửa thang máy.',
    'NARRATION:',
    'Tin nhắn chỉ có một dòng: Đừng bước vào thang máy tối nay.',
    'CHARACTER: student',
    'ACTION: look-right',
    'EXPRESSION: tense',
    'CAMERA: wide-shot',
    'CAMERA_MOVE: pan',
    'LIGHTING: flicker',
    'SOUND: step, elevator',
    'MUSIC: tense',
    '',
    'TWIST 01:',
    'Người gửi tin nhắn chính là Minh ở thời điểm 10 phút sau khi thang máy kẹt.',
    'CLUES: scene-1, scene-2',
  ].join('\n');

  const fullExportMarkdown = [
    `# TWIST FACTORY — BỘ HƯỚNG DẪN SẢN XUẤT CHO AI NGOÀI (${spec.labelVi})`,
    '',
    'Tài liệu này được tạo hoàn toàn cục bộ từ schema hiện tại của TWIST FACTORY (không gọi API AI).',
    '',
    '## 1. Prompt tạo kịch bản JSON',
    '```text',
    screenplay,
    '```',
    '',
    '## 2. Prompt tạo bảng phân cảnh (Storyboard)',
    '```text',
    storyboard,
    '```',
    '',
    '## 3. Mẫu kịch bản Markdown đọc trực tiếp',
    '```markdown',
    markdownTemplate,
    '```',
    '',
    '## 4. Mẫu Character Bible',
    '```markdown',
    characterBible,
    '```',
    '',
    '## 5. Mẫu Prompt Hình Ảnh Cảnh',
    '```text',
    sceneVisual,
    '```',
    '',
    '## 6. Mẫu Prompt Tách Lớp Tài Nguyên 2.5D',
    '```text',
    assetGeneration,
    '```',
    '',
    '## 7. Story JSON Schema',
    '```json',
    jsonSchema,
    '```',
  ].join('\n');

  return {
    profile,
    language,
    profiles: toolkitProfileSpec,
    templates: {
      screenplay,
      storyboard,
      schema: jsonSchema,
      characterBible,
      sceneVisual,
      assetGeneration,
      repair,
      markdownTemplate,
    },
    fullExportMarkdown,
  };
}
