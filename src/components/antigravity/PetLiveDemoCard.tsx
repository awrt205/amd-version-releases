import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { invoke } from '@tauri-apps/api/core';
import { Check, Gamepad2, RefreshCw, Sparkles, Volume2 } from 'lucide-react';
import './PetLiveDemoCard.css';

export interface PetDemoItem {
  id: string;
  displayName: string;
  description: string;
  isDefault: boolean;
}

interface PetSkillPreset {
  shortName: string;
  gender: 'male' | 'female' | 'mecha';
  genderLabel: string;
  skillName: string;
  palette: [string, string, string];
  effectKind:
    | 'gundam'
    | 'sakura'
    | 'matrix'
    | 'hearts'
    | 'lunar'
    | 'frost'
    | 'meteor'
    | 'equalizer'
    | 'solar'
    | 'firefly'
    | 'arcane'
    | 'prism';
  pitch: number;
  rate: number;
  chime: number[];
  sampleStepLine: string;
}

const PET_PRESETS: Record<string, PetSkillPreset> = {
  'gundam-rx-zero': {
    shortName: 'Gundam RX-Zero',
    gender: 'mecha',
    genderLabel: 'Mecha',
    skillName: 'Zero System Overdrive · Đôi cánh Plasma & Lông vũ Ánh sáng',
    palette: ['#38bdf8', '#f43f5e', '#facc15'],
    effectKind: 'gundam',
    pitch: 0.91,
    rate: 0.99,
    chime: [523, 659, 784, 1046],
    sampleStepLine: 'Đang đọc tệp cấu trúc và chuẩn bị biên dịch hệ thống ngay bây giờ.',
  },
  'chibi-aoi': {
    shortName: 'Aoi · Nữ lập trình',
    gender: 'female',
    genderLabel: 'Nữ',
    skillName: 'Cyber Matrix Overclock · Dòng dữ liệu Neon',
    palette: ['#22d3ee', '#34d399', '#818cf8'],
    effectKind: 'matrix',
    pitch: 1.04,
    rate: 1.0,
    chime: [587, 740, 880],
    sampleStepLine: 'Đang chỉnh sửa mã nguồn và kiểm tra bản build cho bạn nhé.',
  },
  'chibi-hana': {
    shortName: 'Hana · Tiên Sakura',
    gender: 'female',
    genderLabel: 'Nữ',
    skillName: 'Sakura Petal Tempest · Cơn mưa Hoa anh đào',
    palette: ['#f472b6', '#c084fc', '#fde68a'],
    effectKind: 'sakura',
    pitch: 1.08,
    rate: 0.98,
    chime: [659, 784, 988],
    sampleStepLine: 'Đã lập xong kế hoạch và đang cập nhật giao diện gọn gàng nè.',
  },
  'chibi-momo': {
    shortName: 'Momo · Tai mèo Hồng',
    gender: 'female',
    genderLabel: 'Nữ',
    skillName: 'Pastel Starlight Parade · Vũ điệu Trái tim & Ánh sao',
    palette: ['#fb7185', '#f472b6', '#fde047'],
    effectKind: 'hearts',
    pitch: 1.1,
    rate: 1.02,
    chime: [784, 988, 1175],
    sampleStepLine: 'Đang tìm kiếm trong dự án và sắp hoàn thành bước tiếp theo rồi nè.',
  },
  'chibi-luna': {
    shortName: 'Luna · Phù thủy Trắng',
    gender: 'female',
    genderLabel: 'Nữ',
    skillName: 'Celestial Crescent Aurora · Cực quang Trăng khuyết',
    palette: ['#a78bfa', '#60a5fa', '#e2e8f0'],
    effectKind: 'lunar',
    pitch: 1.0,
    rate: 0.96,
    chime: [440, 523, 659],
    sampleStepLine: 'Đang phân tích sâu logic và đồng bộ dữ liệu theo thời gian thực.',
  },
  'chibi-yuki': {
    shortName: 'Yuki · Công chúa Tuyết',
    gender: 'female',
    genderLabel: 'Nữ',
    skillName: 'Diamond Frost Crystal Nova · Bông tuyết Pha lê',
    palette: ['#7dd3fc', '#e0f2fe', '#a5f3fc'],
    effectKind: 'frost',
    pitch: 1.06,
    rate: 0.97,
    chime: [740, 880, 1109],
    sampleStepLine: 'Đang chạy kiểm tra bản build và mọi thứ đều xanh mượt nhé.',
  },
  'chibi-sora': {
    shortName: 'Sora · Phi hành gia',
    gender: 'male',
    genderLabel: 'Nam',
    skillName: 'Meteor Shower Galaxy · Mưa Sao băng Ngân hà',
    palette: ['#38bdf8', '#fde047', '#c084fc'],
    effectKind: 'meteor',
    pitch: 0.98,
    rate: 1.0,
    chime: [523, 659, 880],
    sampleStepLine: 'Đang quét các tệp liên quan và tối ưu hiệu năng cho bạn.',
  },
  'chibi-kaito': {
    shortName: 'Kaito · Coder',
    gender: 'male',
    genderLabel: 'Nam',
    skillName: 'Neon Soundwave Equalizer · Sóng điện Neon',
    palette: ['#38bdf8', '#f43f5e', '#a855f7'],
    effectKind: 'equalizer',
    pitch: 0.98,
    rate: 1.02,
    chime: [440, 554, 659],
    sampleStepLine: 'Đang thực thi lệnh kiểm tra và biên dịch ứng dụng ngay bây giờ.',
  },
  'chibi-leo': {
    shortName: 'Leo · Hiệp sĩ Cyber',
    gender: 'male',
    genderLabel: 'Nam',
    skillName: 'Solar Aegis Constellation · Vầng hào quang Hoàng kim',
    palette: ['#f59e0b', '#fde047', '#fb7185'],
    effectKind: 'solar',
    pitch: 0.93,
    rate: 0.97,
    chime: [392, 494, 587],
    sampleStepLine: 'Đã hoàn thành bước sửa đổi và đang xác minh toàn bộ hệ thống.',
  },
  'chibi-haru': {
    shortName: 'Haru · Cáo nhỏ',
    gender: 'male',
    genderLabel: 'Nam',
    skillName: 'Emerald Wind & Firefly Grove · Gió Ngọc & Đom đóm',
    palette: ['#34d399', '#bef264', '#fde047'],
    effectKind: 'firefly',
    pitch: 1.0,
    rate: 1.0,
    chime: [523, 587, 659],
    sampleStepLine: 'Đang cập nhật giao diện gọn gàng và kiểm tra lại kết quả cho bạn.',
  },
  'chibi-ren': {
    shortName: 'Ren · Pháp sư',
    gender: 'male',
    genderLabel: 'Nam',
    skillName: 'Arcane Starfire Ritual · Ma trận Tinh tú',
    palette: ['#c084fc', '#f59e0b', '#38bdf8'],
    effectKind: 'arcane',
    pitch: 0.96,
    rate: 1.03,
    chime: [494, 659, 880],
    sampleStepLine: 'Đang chạy kiểm thử và hoàn tất các bước cuối cùng rồi nhé.',
  },
  rocky: {
    shortName: 'Rocky · Mặc định',
    gender: 'male',
    genderLabel: 'Nam',
    skillName: 'Quantum Prism Supernova · Lăng kính Lượng tử',
    palette: ['#38bdf8', '#a855f7', '#facc15'],
    effectKind: 'prism',
    pitch: 0.98,
    rate: 1.0,
    chime: [466, 587, 698],
    sampleStepLine: 'Đã chuyển sang bước xử lý tiếp theo, mọi thứ đang chạy rất ổn định.',
  },
};

const FALLBACK_CATALOG: PetDemoItem[] = [
  { id: 'gundam-rx-zero', displayName: 'Gundam RX-Zero (Mecha)', description: 'Gundam Pixel Art siêu nét kèm hiệu ứng Wing Zero Nova toàn màn hình.', isDefault: true },
  { id: 'rocky', displayName: 'Rocky (Mặc định)', description: 'Thú cưng Pixel Art đi kèm sẵn, phản hồi trực tiếp theo tiến độ Antigravity.', isDefault: true },
  { id: 'chibi-aoi', displayName: 'Aoi (Nữ lập trình)', description: 'Nữ lập trình viên chibi tóc xanh dương, hiệu ứng Cyber Matrix Neon.', isDefault: true },
  { id: 'chibi-hana', displayName: 'Hana (Tiên Sakura)', description: 'Tiên hoa anh đào chibi, hiệu ứng cơn mưa cánh hoa Sakura toàn màn hình.', isDefault: true },
  { id: 'chibi-momo', displayName: 'Momo (Tai mèo Hồng)', description: 'Cô bé tai mèo hồng ngọt ngào, hiệu ứng trái tim và ánh sao pastel.', isDefault: true },
  { id: 'chibi-luna', displayName: 'Luna (Phù thủy Trắng)', description: 'Phù thủy ánh trăng huyền ảo, hiệu ứng Cực quang Trăng khuyết.', isDefault: true },
  { id: 'chibi-yuki', displayName: 'Yuki (Công chúa Tuyết)', description: 'Công chúa băng tuyết trong trẻo, hiệu ứng Bông tuyết Pha lê.', isDefault: true },
  { id: 'chibi-sora', displayName: 'Sora (Phi hành gia)', description: 'Phi hành gia chibi tinh anh, hiệu ứng Mưa Sao băng Ngân hà.', isDefault: true },
  { id: 'chibi-kaito', displayName: 'Kaito (Coder)', description: 'Coder đeo tai nghe năng động, hiệu ứng Sóng âm Neon.', isDefault: true },
  { id: 'chibi-leo', displayName: 'Leo (Hiệp sĩ Cyber)', description: 'Hiệp sĩ cyber mạnh mẽ, hiệu ứng Hào quang Hoàng kim.', isDefault: true },
  { id: 'chibi-haru', displayName: 'Haru (Cáo nhỏ)', description: 'Cậu bé tai cáo ấm áp, hiệu ứng Đom đóm & Gió ngọc lục bảo.', isDefault: true },
  { id: 'chibi-ren', displayName: 'Ren (Pháp sư)', description: 'Pháp sư tinh tú sắc sảo, hiệu ứng Ma trận Tinh tú.', isDefault: true },
];

function getPreset(petId: string): PetSkillPreset {
  const key = petId.toLowerCase();
  if (key.includes('gundam')) return PET_PRESETS['gundam-rx-zero'];
  return PET_PRESETS[key] || PET_PRESETS.rocky;
}

interface PetLiveDemoCardProps {
  installedPets: PetDemoItem[];
  petsEnabled: boolean;
  petsPending: boolean;
  busyKey: string | null;
  activePetId: string;
  isActive?: boolean;
  onTogglePets: (enabled: boolean) => void;
  onSeedPets: () => void;
  onSelectActivePet: (petId: string) => void;
}

export function PetLiveDemoCard({
  installedPets,
  petsEnabled,
  petsPending,
  busyKey,
  activePetId,
  isActive = true,
  onTogglePets,
  onSeedPets,
  onSelectActivePet,
}: PetLiveDemoCardProps) {
  const petsList = useMemo(() => {
    const byId = new Map<string, PetDemoItem>();
    for (const item of FALLBACK_CATALOG) byId.set(item.id, item);
    for (const item of installedPets) byId.set(item.id, item);
    const ordered = Array.from(byId.values());
    ordered.sort((a, b) => {
      if (a.id === 'gundam-rx-zero') return -1;
      if (b.id === 'gundam-rx-zero') return 1;
      if (a.id === 'rocky') return -1;
      if (b.id === 'rocky') return 1;
      return a.displayName.localeCompare(b.displayName);
    });
    return ordered;
  }, [installedPets]);

  const [selectedId, setSelectedId] = useState<string>(activePetId || 'gundam-rx-zero');
  const [sheetCache, setSheetCache] = useState<Record<string, string>>({});
  const [bubbleText, setBubbleText] = useState<string>('');
  const [fullscreenPlaying, setFullscreenPlaying] = useState<boolean>(false);

  const stageCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const fullCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const stageVfxBoostRef = useRef<number>(0);

  useEffect(() => {
    if (activePetId && petsList.some((p) => p.id === activePetId)) {
      setSelectedId(activePetId);
    }
  }, [activePetId, petsList]);

  const selectedPet = useMemo(
    () => petsList.find((p) => p.id === selectedId) || petsList[0],
    [petsList, selectedId],
  );
  const preset = useMemo(() => getPreset(selectedPet.id), [selectedPet.id]);

  // Load real spritesheet from Tauri backend (works even before Engine patch!)
  useEffect(() => {
    const id = selectedPet.id;
    if (sheetCache[id]) return;
    let alive = true;
    void invoke<string>('antigravity_ui_get_pet_spritesheet', { petId: id })
      .then((url) => {
        if (alive && url) {
          setSheetCache((prev) => ({ ...prev, [id]: url }));
        }
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [selectedPet.id, sheetCache]);

  const activeSheetUrl = sheetCache[selectedPet.id] || '';

  useEffect(() => {
    if (!activeSheetUrl) {
      imgRef.current = null;
      return;
    }
    const img = new Image();
    img.src = activeSheetUrl;
    img.onload = () => {
      imgRef.current = img;
    };
  }, [activeSheetUrl]);

  // Animated preview canvas (automatically paused when hidden/inactive to save CPU/GPU/RAM)
  useEffect(() => {
    if (!isActive) return;
    const canvas = stageCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let raf = 0;
    let lastDrawAt = 0;
    const start = performance.now();
    const sparks = Array.from({ length: 18 }, (_, idx) => ({
      a: (idx / 18) * Math.PI * 2,
      r: 34 + (idx % 5) * 14,
      speed: 0.6 + (idx % 4) * 0.35,
      size: 2.5 + (idx % 3) * 1.4,
      color: preset.palette[idx % 3],
    }));

    const draw = (now: number) => {
      if (document.hidden) {
        raf = requestAnimationFrame(draw);
        return;
      }
      // Cap preview to ~30fps for ultra-light GPU/RAM footprint while staying smooth
      if (now - lastDrawAt < 32) {
        raf = requestAnimationFrame(draw);
        return;
      }
      lastDrawAt = now;
      const t = (now - start) * 0.001;
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.max(220, Math.round(rect.width));
      const h = Math.max(140, Math.round(rect.height));
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);

      const cx = w / 2;
      const cy = h * 0.56;
      const boost = Math.max(0, stageVfxBoostRef.current);
      if (stageVfxBoostRef.current > 0) {
        stageVfxBoostRef.current = Math.max(0, stageVfxBoostRef.current - 0.015);
      }

      // Soft ambient aura rings matching the selected pet
      const auraR = 54 + Math.sin(t * 2.6) * 5 + boost * 36;
      const aura = ctx.createRadialGradient(cx, cy, 8, cx, cy, auraR);
      aura.addColorStop(0, `${preset.palette[0]}44`);
      aura.addColorStop(0.6, `${preset.palette[1]}1f`);
      aura.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = aura;
      ctx.beginPath();
      ctx.arc(cx, cy, auraR, 0, Math.PI * 2);
      ctx.fill();

      // Orbiting ambient skill particles
      for (const sp of sparks) {
        const ang = sp.a + t * sp.speed * (1 + boost * 2.5);
        const rx = sp.r * (1.2 + boost * 0.9);
        const ry = sp.r * 0.42 * (1 + boost * 0.7);
        const px = cx + Math.cos(ang) * rx;
        const py = cy + Math.sin(ang) * ry - 6;
        ctx.save();
        ctx.fillStyle = sp.color;
        ctx.globalAlpha = 0.5 + 0.45 * Math.sin(t * 4 + sp.a);
        ctx.shadowColor = sp.color;
        ctx.shadowBlur = 8;
        ctx.fillRect(Math.round(px), Math.round(py), sp.size, sp.size);
        ctx.restore();
      }

      // Draw actual HD Pixel-Art spritesheet frame (8 cols x 11 rows)
      const img = imgRef.current;
      if (img && img.complete && img.naturalWidth > 0) {
        const cols = 8;
        const rows = 11;
        const cw = img.naturalWidth / cols;
        const ch = img.naturalHeight / rows;
        const rowIdx = boost > 0.15 ? 8 : Math.floor(t / 3.2) % 2 === 0 ? 0 : 1;
        const colIdx = Math.floor(t * (boost > 0.15 ? 10 : 6)) % 6;
        const drawSize = Math.min(w * 0.52, h * 0.76);
        const bobY = Math.sin(t * 4.2) * 3.5;

        // Ground shadow
        ctx.fillStyle = 'rgba(2, 6, 23, 0.55)';
        ctx.beginPath();
        ctx.ellipse(cx, cy + drawSize * 0.44, drawSize * 0.28, 7, 0, 0, Math.PI * 2);
        ctx.fill();

        ctx.save();
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(
          img,
          Math.round(colIdx * cw),
          Math.round(rowIdx * ch),
          Math.round(cw),
          Math.round(ch),
          Math.round(cx - drawSize / 2),
          Math.round(cy - drawSize / 2 + bobY),
          Math.round(drawSize),
          Math.round(drawSize),
        );
        ctx.restore();
      } else {
        ctx.fillStyle = 'rgba(148, 163, 184, 0.75)';
        ctx.font = '600 12px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('Đang tải pixel sprite...', cx, cy);
      }

      raf = requestAnimationFrame(draw);
    };

    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [preset, isActive]);

  // Play gender-accurate voice + chime preview right inside AMD+
  const playVoicePreview = useCallback(() => {
    setBubbleText(preset.sampleStepLine);
    try {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (AC) {
        const ac = new AC();
        const now = ac.currentTime;
        preset.chime.forEach((freq, i) => {
          const osc = ac.createOscillator();
          const gain = ac.createGain();
          osc.type = preset.gender === 'mecha' ? 'sawtooth' : 'sine';
          osc.frequency.setValueAtTime(freq, now + i * 0.065);
          gain.gain.setValueAtTime(0.0001, now + i * 0.065);
          gain.gain.exponentialRampToValueAtTime(0.055, now + i * 0.065 + 0.015);
          gain.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.065 + 0.16);
          osc.connect(gain);
          gain.connect(ac.destination);
          osc.start(now + i * 0.065);
          osc.stop(now + i * 0.065 + 0.18);
        });
        window.setTimeout(() => void ac.close().catch(() => {}), 900);
      }
    } catch {
      // ignore audio errors
    }

    try {
      if ('speechSynthesis' in window) {
        window.speechSynthesis.cancel();
        const utter = new SpeechSynthesisUtterance(preset.sampleStepLine);
        utter.lang = 'vi-VN';
        const voices = window.speechSynthesis.getVoices() || [];
        const isVi = (v: SpeechSynthesisVoice) =>
          (v.lang || '').toLowerCase().startsWith('vi') || /vietnam/i.test(v.name || '');
        const isNatural = (v: SpeechSynthesisVoice) =>
          /\b(natural|neural|online|google|wavenet|studio)\b/i.test(v.name || '');
        const isMale = (v: SpeechSynthesisVoice) =>
          /\b(namminh|nam\b|minh|male|david|guy|mark|george|ryan|christopher)\b/i.test(v.name || '');
        const isFemale = (v: SpeechSynthesisVoice) =>
          /\b(hoaimy|my\b|linh|female|zira|aria|jenny|hazel|sara|emma|clara|\ban\b)\b/i.test(v.name || '');
        const wantMale = preset.gender !== 'female';
        const scoreVoice = (v: SpeechSynthesisVoice) => {
          let s = 0;
          if (isVi(v)) s += 100;
          if (isNatural(v)) s += 60;
          const exact = wantMale ? isMale(v) : isFemale(v);
          const opposite = wantMale ? isFemale(v) : isMale(v);
          if (exact) s += 25;
          else if (!opposite) s += 8;
          if (/hoaimy|namminh/i.test(v.name || '')) s += 15;
          if (v.default) s += 2;
          return s;
        };
        const picked = [...voices].sort((a, b) => scoreVoice(b) - scoreVoice(a))[0];
        if (picked) utter.voice = picked;
        const matched = picked ? (wantMale ? isMale(picked) : isFemale(picked)) : false;
        const natural = picked ? isNatural(picked) : false;
        utter.pitch = wantMale
          ? matched
            ? Math.max(0.9, Math.min(1.02, preset.pitch))
            : Math.max(0.88, Math.min(0.94, preset.pitch - 0.04))
          : matched
            ? Math.max(0.98, Math.min(1.12, preset.pitch))
            : Math.max(1.04, Math.min(1.13, preset.pitch + 0.04));
        utter.rate = Math.max(0.94, Math.min(1.04, natural ? preset.rate : preset.rate * 0.98));
        utter.volume = 0.95;
        window.speechSynthesis.speak(utter);
      }
    } catch {
      // ignore TTS errors
    }
  }, [preset]);

  // Trigger real Fullscreen Skill VFX Showcase right inside the AMD+ app!
  const triggerFullscreenDemo = useCallback(() => {
    stageVfxBoostRef.current = 1;
    setBubbleText(`✨ ${preset.skillName}`);
    setFullscreenPlaying(true);
  }, [preset.skillName]);

  useEffect(() => {
    if (!fullscreenPlaying) return;
    const canvas = fullCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(vw * dpr);
    canvas.height = Math.round(vh * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const cx = vw * 0.5;
    const cy = vh * 0.5;
    const [c1, c2, c3] = preset.palette;
    const items = Array.from({ length: 78 }, (_, idx) => ({
      x: Math.random() * vw,
      y: Math.random() * vh,
      vx: (Math.random() - 0.5) * 260,
      vy: preset.effectKind === 'matrix' || preset.effectKind === 'frost' ? 140 + Math.random() * 220 : (Math.random() - 0.5) * 240,
      size: 6 + Math.random() * 14,
      rot: Math.random() * Math.PI * 2,
      vrot: (Math.random() - 0.5) * 4.5,
      color: preset.palette[idx % 3],
      char: ['0', '1', '⚡', '✦', 'λ', '∑'][idx % 6],
    }));

    const startTime = performance.now();
    const totalMs = 3100;
    let raf = 0;

    const frame = (now: number) => {
      const t = Math.min(1, (now - startTime) / totalMs);
      const env = t < 0.14 ? t / 0.14 : t > 0.8 ? (1 - t) / 0.2 : 1;
      ctx.clearRect(0, 0, vw, vh);

      // Luminous radial sky wash
      const bg = ctx.createRadialGradient(cx, cy, 40, cx, cy, Math.hypot(vw, vh) * 0.65);
      bg.addColorStop(0, `${c1}2b`);
      bg.addColorStop(0.5, `${c2}1c`);
      bg.addColorStop(1, 'rgba(2, 6, 23, 0)');
      ctx.save();
      ctx.globalAlpha = env;
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, vw, vh);

      // Center signature geometric mandala / wings / aurora
      ctx.save();
      ctx.translate(cx, cy);
      if (preset.effectKind === 'gundam') {
        const wing = Math.min(1, t / 0.28);
        for (const side of [-1, 1]) {
          ctx.save();
          ctx.scale(side, 1);
          for (let k = 0; k < 3; k++) {
            const len = (210 + k * 110) * wing;
            const ang = (-0.52 + k * 0.34) * wing;
            ctx.beginPath();
            ctx.moveTo(12, 0);
            ctx.quadraticCurveTo(len * 0.56, -120 - k * 28, Math.cos(ang) * len, Math.sin(ang) * len - 32);
            ctx.quadraticCurveTo(len * 0.44, 42, 12, 16);
            ctx.closePath();
            const g = ctx.createLinearGradient(0, 0, len, 0);
            g.addColorStop(0, '#ffffffdd');
            g.addColorStop(0.45, `${c1}cc`);
            g.addColorStop(1, `${c2}00`);
            ctx.fillStyle = g;
            ctx.fill();
          }
          ctx.restore();
        }
        // Horizontal Twin Buster light ribbon
        if (t > 0.22 && t < 0.82) {
          const bp = Math.sin(((t - 0.22) / 0.6) * Math.PI);
          ctx.strokeStyle = c1;
          ctx.shadowColor = c1;
          ctx.shadowBlur = 36;
          ctx.lineWidth = 42 * bp;
          ctx.beginPath();
          ctx.moveTo(-vw * 0.6, 0);
          ctx.lineTo(vw * 0.6, 0);
          ctx.stroke();
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = 14 * bp;
          ctx.stroke();
        }
      } else {
        // Spinning celestial halo rings + radiant star rays for all Chibi pets
        ctx.rotate(t * 2.2);
        for (let rIdx = 0; rIdx < 3; rIdx++) {
          const rad = (110 + rIdx * 85) * (0.45 + t * 0.85);
          ctx.strokeStyle = rIdx % 2 === 0 ? c1 : c2;
          ctx.shadowColor = c1;
          ctx.shadowBlur = 22;
          ctx.lineWidth = 3 - rIdx * 0.5;
          ctx.setLineDash(rIdx === 1 ? [18, 12] : []);
          ctx.beginPath();
          ctx.arc(0, 0, rad, 0, Math.PI * 2);
          ctx.stroke();
        }
        ctx.setLineDash([]);
        for (let ray = 0; ray < 12; ray++) {
          const a = (ray * Math.PI * 2) / 12 + t * 1.4;
          ctx.strokeStyle = ray % 2 === 0 ? `${c1}99` : `${c3}88`;
          ctx.lineWidth = 2.5;
          ctx.beginPath();
          ctx.moveTo(Math.cos(a) * 60, Math.sin(a) * 60);
          ctx.lineTo(Math.cos(a) * (240 + t * 220), Math.sin(a) * (240 + t * 220));
          ctx.stroke();
        }
      }
      ctx.restore();

      // Expanding fullscreen shockwave rings
      for (let i = 0; i < 2; i++) {
        const rp = Math.min(1, Math.max(0, t * 1.35 - i * 0.22));
        if (rp > 0 && rp < 1) {
          ctx.strokeStyle = i === 0 ? c1 : c3;
          ctx.globalAlpha = (1 - rp) * env * 0.85;
          ctx.lineWidth = 10 * (1 - rp);
          ctx.beginPath();
          ctx.arc(cx, cy, rp * Math.hypot(vw, vh) * 0.55, 0, Math.PI * 2);
          ctx.stroke();
        }
      }

      // Fullscreen drifting petals / feathers / stars / snow / matrix glyphs
      ctx.globalAlpha = env * 0.92;
      for (const p of items) {
        const px = (p.x + p.vx * t * 1.8 + vw) % vw;
        const py = (p.y + p.vy * t * 1.8 + vh) % vh;
        ctx.save();
        ctx.translate(px, py);
        ctx.rotate(p.rot + p.vrot * t * 2.5);
        ctx.fillStyle = p.color;
        ctx.shadowColor = p.color;
        ctx.shadowBlur = 12;
        if (preset.effectKind === 'matrix') {
          ctx.font = `700 ${Math.round(p.size + 4)}px monospace`;
          ctx.fillText(p.char, 0, 0);
        } else if (preset.effectKind === 'meteor') {
          ctx.strokeStyle = p.color;
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.moveTo(-p.size * 3.5, -p.size * 1.8);
          ctx.lineTo(0, 0);
          ctx.stroke();
          ctx.fillStyle = '#ffffff';
          ctx.beginPath();
          ctx.arc(0, 0, 3.2, 0, Math.PI * 2);
          ctx.fill();
        } else if (preset.effectKind === 'sakura' || preset.effectKind === 'gundam' || preset.effectKind === 'hearts') {
          ctx.beginPath();
          ctx.ellipse(0, 0, p.size * 1.25, p.size * 0.45, 0, 0, Math.PI * 2);
          ctx.fill();
        } else {
          ctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size);
        }
        ctx.restore();
      }
      ctx.restore();

      if (t < 1) {
        raf = requestAnimationFrame(frame);
      } else {
        setFullscreenPlaying(false);
      }
    };

    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [fullscreenPlaying, preset]);

  return (
    <div className="agui-panel pet-demo-card">
      <div className="agui-panel-head">
        <Gamepad2 size={16} />
        <h3>Thú cưng tương tác (Gundam + 11 Thú cưng &amp; HUD trực tiếp)</h3>
        <div className="pet-demo-header-actions">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <label className="switch">
              <input
                type="checkbox"
                checked={petsEnabled}
                disabled={Boolean(busyKey) || petsPending}
                onChange={(e) => onTogglePets(e.target.checked)}
              />
              <span className="slider" />
            </label>
            <span className={`agui-state-text${petsEnabled ? ' on' : ''}`}>
              {petsPending ? 'Đang đồng bộ...' : petsEnabled ? 'Đang bật' : 'Đã tắt'}
            </span>
          </div>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={Boolean(busyKey)}
            title="Đồng bộ toàn bộ 12 thú cưng, HUD và bộ giọng nói mới nhất vào Antigravity Desktop"
            onClick={onSeedPets}
          >
            <RefreshCw size={12} className={busyKey === 'pets:seed' ? 'spin' : ''} />
            <span>{busyKey === 'pets:seed' ? 'Đang đồng bộ...' : 'Đồng bộ bộ Thú cưng'}</span>
          </button>
        </div>
      </div>

      <div className="pet-demo-layout">
        {/* Live Interactive Preview Stage */}
        <div className="pet-demo-stage-box">
          <div className="pet-demo-stage-top">
            <div className="pet-demo-stage-title">
              <strong>{selectedPet.displayName}</strong>
              <span className={`pet-demo-gender ${preset.gender}`}>{preset.genderLabel}</span>
            </div>
            {activePetId === selectedPet.id && (
              <span className="agui-chip ok">Đang dùng</span>
            )}
          </div>

          <div className="pet-demo-canvas-wrap">
            <canvas ref={stageCanvasRef} className="pet-demo-canvas" />
            {bubbleText && <div className="pet-demo-bubble">{bubbleText}</div>}
          </div>

          <div className="pet-demo-skill-tag">
            <strong>Tuyệt kỹ toàn màn hình:</strong> {preset.skillName}
          </div>

          <div className="pet-demo-actions">
            <button
              type="button"
              className="btn btn-primary btn-sm"
              title={`Xem trước hiệu ứng tuyệt kỹ toàn màn hình của ${preset.shortName}`}
              onClick={triggerFullscreenDemo}
            >
              <Sparkles size={13} />
              <span>Demo hiệu ứng toàn màn hình</span>
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              title={`Nghe thử giọng đọc thông báo của ${preset.shortName}`}
              onClick={playVoicePreview}
            >
              <Volume2 size={13} />
              <span>Nghe giọng đọc bước</span>
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={Boolean(busyKey)}
              title={`Áp dụng ${preset.shortName} làm thú cưng hiển thị trong Antigravity`}
              onClick={() => onSelectActivePet(selectedPet.id)}
            >
              <Check size={13} />
              <span>{activePetId === selectedPet.id ? 'Đang chọn' : 'Chọn dùng ngay'}</span>
            </button>
          </div>
        </div>

        {/* Compact Pet Grid */}
        <div className="pet-demo-grid" role="listbox" aria-label="Danh sách thú cưng">
          {petsList.map((pet) => {
            const p = getPreset(pet.id);
            const isSelected = pet.id === selectedPet.id;
            const isActive = pet.id === activePetId;
            return (
              <button
                key={pet.id}
                type="button"
                role="option"
                aria-selected={isSelected}
                className={`pet-demo-chip${isSelected ? ' is-selected' : ''}`}
                onClick={() => {
                  setSelectedId(pet.id);
                  setBubbleText('');
                  stageVfxBoostRef.current = 0.45;
                }}
              >
                <div className="pet-demo-chip-top">
                  <span className="pet-demo-chip-name">{p.shortName}</span>
                  <span className={`pet-demo-gender ${p.gender}`}>{p.genderLabel}</span>
                </div>
                <span className="pet-demo-chip-meta">
                  {isActive ? '★ Đang dùng · ' : ''}
                  {p.skillName.split('·')[0].trim()}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {fullscreenPlaying &&
        typeof document !== 'undefined' &&
        createPortal(
          <canvas ref={fullCanvasRef} className="pet-demo-fullscreen-canvas" />,
          document.body,
        )}
    </div>
  );
}
