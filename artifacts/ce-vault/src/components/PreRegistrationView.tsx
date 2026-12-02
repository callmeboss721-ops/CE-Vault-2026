import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';

export interface PreRegBankOption {
  code: string;
  thaiName: string;
  label: string;
  accent: string;
}

export const PRE_REG_BANKS: PreRegBankOption[] = [
  { code: 'KBANK', thaiName: 'ธนาคารกสิกรไทย', label: 'KBANK · กสิกรไทย', accent: '#138f2d' },
  { code: 'SCB', thaiName: 'ธนาคารไทยพาณิชย์', label: 'SCB · ไทยพาณิชย์', accent: '#4e2e7f' },
  { code: 'BBL', thaiName: 'ธนาคารกรุงเทพ', label: 'BBL · กรุงเทพ', accent: '#1e4598' },
  { code: 'KTB', thaiName: 'ธนาคารกรุงไทย', label: 'KTB · กรุงไทย', accent: '#00a5e5' },
  { code: 'BAY', thaiName: 'ธนาคารกรุงศรีอยุธยา', label: 'BAY · กรุงศรี', accent: '#fec43b' },
  { code: 'TTB', thaiName: 'ธนาคารทหารไทยธนชาต', label: 'TTB · ทหารไทยธนชาต', accent: '#0050f0' },
  { code: 'GSB', thaiName: 'ธนาคารออมสิน', label: 'GSB · ออมสิน', accent: '#eb198d' },
];

export const PRE_REG_ROLES: string[] = [
  'VIP MEMBER · CE EMPIRE',
  'OPERATOR · CE VAULT',
  'ACCOUNT OWNER · CE VAULT',
  'PARTNER · CE EMPIRE',
  'ADMIN LEAD · CE VAULT',
];

export interface PreRegistrationRecord {
  id: string;
  room: string;
  fullName: string;
  role: string;
  startDate: string;
  bankCode: string;
  bankName: string;
  accountNo: string;
  phone: string;
  email: string;
  createdAt: string;
}

interface PreRegistrationViewProps {
  defaultRoom?: string;
  onToast?: (msg: string) => void;
  onBanksUpdated?: () => void;
}

function getTodayThaiBuddhistDate(): string {
  const now = new Date();
  const dd = String(now.getDate()).padStart(2, '0');
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const yyyy = now.getFullYear() + 543;
  return `${dd}/${mm}/${yyyy}`;
}

function formatThaiPhone(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (digits.length === 10 && digits.startsWith('0')) {
    return `${digits.slice(0, 3)}-${digits.slice(3, 6)}-${digits.slice(6)}`;
  }
  return raw.trim();
}

function formatBankAccount(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  // Never format 13-digit national ID as bank account
  if (digits.length === 13) return '';
  if (digits.length === 10) {
    return `${digits.slice(0, 3)}-${digits.slice(3, 4)}-${digits.slice(4, 9)}-${digits.slice(9)}`;
  }
  if (digits.length >= 11 && digits.length <= 12) {
    return digits;
  }
  return raw.trim();
}

export function autoParsePreRegText(raw: string): {
  fullName?: string;
  startDate?: string;
  phone?: string;
  email?: string;
  bankCode?: string;
  accountNo?: string;
  roomCode?: string;
  roleLabel?: string;
  redactedSensitive?: boolean;
} {
  const out: {
    fullName?: string;
    startDate?: string;
    phone?: string;
    email?: string;
    bankCode?: string;
    accountNo?: string;
    roomCode?: string;
    roleLabel?: string;
    redactedSensitive?: boolean;
  } = {};

  if (!raw || !raw.trim()) return out;

  // Strip 13-digit Thai national ID immediately for safety
  let cleaned = raw;
  if (/\b\d{1}[-\s]?\d{4}[-\s]?\d{5}[-\s]?\d{2}[-\s]?\d{1}\b/.test(cleaned) || /\b\d{13}\b/.test(cleaned)) {
    out.redactedSensitive = true;
    cleaned = cleaned
      .replace(/\b\d{1}[-\s]?\d{4}[-\s]?\d{5}[-\s]?\d{2}[-\s]?\d{1}\b/g, ' ')
      .replace(/\b\d{13}\b/g, ' ');
  }

  // Room code (e.g. CE43, CE44)
  const roomMatch = cleaned.match(/\b(CE\s*-?\s*\d{1,4})\b/i);
  if (roomMatch) {
    out.roomCode = roomMatch[1].replace(/[\s-]+/g, '').toUpperCase();
  }

  // Role match
  if (/เจ้าของบัญชี|account\s*owner/i.test(cleaned)) out.roleLabel = 'ACCOUNT OWNER · CE VAULT';
  else if (/พาร์ทเนอร์|partner/i.test(cleaned)) out.roleLabel = 'PARTNER · CE EMPIRE';
  else if (/หัวหน้าแอดมิน|admin\s*lead/i.test(cleaned)) out.roleLabel = 'ADMIN LEAD · CE VAULT';
  else if (/operator|แอดมิน|พนักงาน/i.test(cleaned)) out.roleLabel = 'OPERATOR · CE VAULT';

  // Email
  const emailMatch = cleaned.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/);
  if (emailMatch) {
    out.email = emailMatch[0].toLowerCase();
  }

  // Thai mobile / phone (06x, 08x, 09x, 02x)
  const phoneMatch = cleaned.match(/\b(0[2689]\d[-\s]?\d{3}[-\s]?\d{4})\b/);
  const phoneDigits = phoneMatch ? phoneMatch[1].replace(/\D/g, '') : '';
  if (phoneMatch) {
    out.phone = formatThaiPhone(phoneMatch[1]);
  }

  // Start date (DD/MM/YYYY or DD-MM-YYYY)
  const dateMatch = cleaned.match(/\b(\d{1,2})[/-](\d{1,2})[/-](\d{4})\b/);
  if (dateMatch) {
    const dd = dateMatch[1].padStart(2, '0');
    const mm = dateMatch[2].padStart(2, '0');
    let yr = parseInt(dateMatch[3], 10);
    if (yr > 1900 && yr < 2400) yr += 543;
    out.startDate = `${dd}/${mm}/${yr}`;
  }

  // Bank code detection
  const bankPatterns: Array<{ code: string; rx: RegExp }> = [
    { code: 'KBANK', rx: /กสิกร|kbank|kasikorn|k-plus|kplus/i },
    { code: 'SCB', rx: /ไทยพาณิชย์|\bscb\b|แม่มณี/i },
    { code: 'BBL', rx: /กรุงเทพ|\bbbl\b|bangkok\s*bank|บัวหลวง/i },
    { code: 'KTB', rx: /กรุงไทย|\bktb\b|krungthai|เป๋าตัง/i },
    { code: 'BAY', rx: /กรุงศรี|\bbay\b|krungsri/i },
    { code: 'TTB', rx: /ทหารไทย|ธนชาต|\bttb\b|\btmb\b/i },
    { code: 'GSB', rx: /ออมสิน|\bgsb\b|mymo/i },
  ];
  for (const bp of bankPatterns) {
    if (bp.rx.test(cleaned)) {
      out.bankCode = bp.code;
      break;
    }
  }

  // Bank account number (10-12 digits, excluding matched phone number)
  const accCandidates = cleaned.match(/\b\d{3}[-\s]?\d{1}[-\s]?\d{5}[-\s]?\d{1}\b|\b\d{10,12}\b/g) || [];
  for (const cand of accCandidates) {
    const d = cand.replace(/\D/g, '');
    if (d === phoneDigits) continue;
    if (d.length >= 10 && d.length <= 12) {
      out.accountNo = formatBankAccount(d);
      break;
    }
  }

  // Name extraction: explicit label or Thai honorific or first clean line
  const labeledName = cleaned.match(/(?:ชื่อ(?:-นามสกุล)?|name|เจ้าของบัญชี)\s*[:：-]?\s*([^\n,|/0-9]{3,48})/i);
  if (labeledName) {
    out.fullName = labeledName[1]
      .replace(/\b(เริ่มงาน|โทร|เบอร์|อีเมล|ธนาคาร|เลขบัญชี|ห้อง)\b.*$/i, '')
      .trim();
  } else {
    const honorificMatch = cleaned.match(/((?:นาย|นางสาว|นาง|น\.ส\.|คุณ)\s*[ก-๙A-Za-z]+\s+[ก-๙A-Za-z]+)/);
    if (honorificMatch) {
      out.fullName = honorificMatch[1].trim();
    } else {
      const lines = cleaned
        .split(/[\n,]+/)
        .map((s) => s.trim())
        .filter(Boolean);
      for (const ln of lines) {
        if (/@|\d{4,}|กสิกร|ไทยพาณิชย์|กรุงเทพ|กรุงไทย|กรุงศรี|ออมสิน|ttb|scb|kbank|bbl|ktb/i.test(ln)) continue;
        if (/^[ก-๙A-Za-z.\s]{4,44}$/.test(ln) && ln.includes(' ')) {
          out.fullName = ln;
          break;
        }
      }
    }
  }

  return out;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function drawCeEmpireCrest(ctx: CanvasRenderingContext2D, cx: number, cy: number, radius: number) {
  ctx.save();
  // Outer golden octagon/diamond glow
  const grad = ctx.createLinearGradient(cx - radius, cy - radius, cx + radius, cy + radius);
  grad.addColorStop(0, '#f0d77b');
  grad.addColorStop(0.5, '#d4af37');
  grad.addColorStop(1, '#9c7a1c');

  ctx.beginPath();
  for (let i = 0; i < 6; i++) {
    const angle = (Math.PI / 3) * i - Math.PI / 2;
    const px = cx + radius * Math.cos(angle);
    const py = cy + radius * Math.sin(angle);
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fillStyle = 'rgba(212, 175, 55, 0.16)';
  ctx.fill();
  ctx.lineWidth = Math.max(1.8, radius * 0.075);
  ctx.strokeStyle = grad;
  ctx.stroke();

  // Inner cyan hexagon
  const innerR = radius * 0.72;
  ctx.beginPath();
  for (let i = 0; i < 6; i++) {
    const angle = (Math.PI / 3) * i - Math.PI / 2;
    const px = cx + innerR * Math.cos(angle);
    const py = cy + innerR * Math.sin(angle);
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fillStyle = '#071428';
  ctx.fill();
  ctx.lineWidth = Math.max(1.2, radius * 0.045);
  ctx.strokeStyle = 'rgba(63, 224, 255, 0.65)';
  ctx.stroke();

  // CE Monogram
  ctx.fillStyle = '#f0d77b';
  ctx.font = `800 ${Math.round(radius * 0.56)}px "Space Grotesk", "Noto Sans Thai", sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('CE', cx, cy + 1);
  ctx.restore();
}

function truncateText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (!text) return '-';
  if (ctx.measureText(text).width <= maxWidth) return text;
  let s = text;
  while (s.length > 1 && ctx.measureText(`${s}…`).width > maxWidth) {
    s = s.slice(0, -1);
  }
  return `${s}…`;
}

export const PreRegistrationView: React.FC<PreRegistrationViewProps> = ({
  defaultRoom = 'CE43',
  onToast,
  onBanksUpdated,
}) => {
  const [rawPaste, setRawPaste] = useState<string>('');
  const [fullName, setFullName] = useState<string>('');
  const [roleLabel, setRoleLabel] = useState<string>(PRE_REG_ROLES[0]);
  const [roomCode, setRoomCode] = useState<string>(defaultRoom || 'CE43');
  const [startDate, setStartDate] = useState<string>(() => getTodayThaiBuddhistDate());
  const [bankCode, setBankCode] = useState<string>('KBANK');
  const [accountNo, setAccountNo] = useState<string>('');
  const [phone, setPhone] = useState<string>('');
  const [email, setEmail] = useState<string>('');
  const [syncToVaultBanks, setSyncToVaultBanks] = useState<boolean>(true);

  const [avatarDataUrl, setAvatarDataUrl] = useState<string | null>(null);
  const avatarImgRef = useRef<HTMLImageElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const [outputTab, setOutputTab] = useState<'bot' | 'json'>('bot');
  const [sendingTg, setSendingTg] = useState<boolean>(false);
  const [registry, setRegistry] = useState<PreRegistrationRecord[]>([]);
  const [localToast, setLocalToast] = useState<string | null>(null);
  const [vipStep, setVipStep] = useState<1 | 2>(1);
  const [showAdminPaste, setShowAdminPaste] = useState<boolean>(false);

  const notify = useCallback(
    (msg: string) => {
      if (onToast) onToast(msg);
      setLocalToast(msg);
      setTimeout(() => {
        setLocalToast((prev) => (prev === msg ? null : prev));
      }, 3200);
    },
    [onToast]
  );

  // Sync defaultRoom only if user hasn't customized away from default
  useEffect(() => {
    if (defaultRoom && (!roomCode || roomCode === 'CE43' || roomCode === 'CE44')) {
      setRoomCode(defaultRoom);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [defaultRoom]);

  const selectedBank = useMemo(
    () => PRE_REG_BANKS.find((b) => b.code === bankCode) || PRE_REG_BANKS[0],
    [bankCode]
  );

  const cardSerial = useMemo(() => {
    const seed = `${roomCode}-${fullName || 'TEAM'}-${accountNo || '0000'}`;
    let hash = 0;
    for (let i = 0; i < seed.length; i++) {
      hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
    }
    return `CE-${(roomCode || 'VAULT').toUpperCase()}-${String(hash % 10000).padStart(4, '0')}`;
  }, [roomCode, fullName, accountNo]);

  const fetchRegistry = useCallback(async () => {
    try {
      const res = await fetch('/api/dashboard/pre-register');
      if (!res.ok) return;
      const data = await res.json();
      if (Array.isArray(data.items)) {
        setRegistry(data.items);
      }
    } catch {
      /* ignore offline */
    }
  }, []);

  useEffect(() => {
    void fetchRegistry();
  }, [fetchRegistry]);

  // Draw 960x580 Canvas ID Card whenever state changes
  const drawCard = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const W = 960;
    const H = 580;
    ctx.clearRect(0, 0, W, H);

    // 1. Deep Luxury Navy Background
    const bgGrad = ctx.createRadialGradient(W * 0.82, H * 0.12, 40, W * 0.5, H * 0.5, W * 0.85);
    bgGrad.addColorStop(0, '#112a4e');
    bgGrad.addColorStop(0.52, '#071326');
    bgGrad.addColorStop(1, '#040914');
    drawRoundedRect(ctx, 0, 0, W, H, 28);
    ctx.fillStyle = bgGrad;
    ctx.fill();

    // Subtle Diagonal Cyber Grid
    ctx.save();
    drawRoundedRect(ctx, 0, 0, W, H, 28);
    ctx.clip();
    ctx.strokeStyle = 'rgba(63, 224, 255, 0.045)';
    ctx.lineWidth = 1;
    for (let x = -H; x < W + H; x += 44) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x + H * 0.55, H);
      ctx.stroke();
    }

    // Soft Gold Top-Left Glow
    const goldGlow = ctx.createRadialGradient(140, 90, 10, 140, 90, 260);
    goldGlow.addColorStop(0, 'rgba(212, 175, 55, 0.16)');
    goldGlow.addColorStop(1, 'rgba(212, 175, 55, 0)');
    ctx.fillStyle = goldGlow;
    ctx.fillRect(0, 0, 440, 360);
    ctx.restore();

    // 2. Luxury Gold Outer Frame + Cyan Inner Hairline
    drawRoundedRect(ctx, 16, 16, W - 32, H - 32, 22);
    const borderGrad = ctx.createLinearGradient(0, 0, W, H);
    borderGrad.addColorStop(0, 'rgba(240, 215, 123, 0.85)');
    borderGrad.addColorStop(0.5, 'rgba(63, 224, 255, 0.45)');
    borderGrad.addColorStop(1, 'rgba(212, 175, 55, 0.85)');
    ctx.lineWidth = 2.2;
    ctx.strokeStyle = borderGrad;
    ctx.stroke();

    drawRoundedRect(ctx, 24, 24, W - 48, H - 48, 18);
    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(63, 224, 255, 0.16)';
    ctx.stroke();

    // 3. Header Bar
    drawCeEmpireCrest(ctx, 74, 72, 28);

    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = '#f0d77b';
    ctx.font = '800 28px "Space Grotesk", "Noto Sans Thai", sans-serif';
    ctx.fillText('CE EMPIRE', 116, 68);

    ctx.fillStyle = '#3fe0ff';
    ctx.font = '700 12.5px "Space Grotesk", "Noto Sans Thai", sans-serif';
    ctx.fillText('OFFICIAL OPERATOR & PARTNER CARD', 116, 90);

    // Top-Right Verified Badge
    const badgeW = 204;
    const badgeH = 36;
    const badgeX = W - 48 - badgeW;
    const badgeY = 46;
    drawRoundedRect(ctx, badgeX, badgeY, badgeW, badgeH, 18);
    ctx.fillStyle = 'rgba(68, 216, 149, 0.15)';
    ctx.fill();
    ctx.lineWidth = 1.4;
    ctx.strokeStyle = 'rgba(68, 216, 149, 0.75)';
    ctx.stroke();

    ctx.fillStyle = '#44d895';
    ctx.font = '700 13px "Space Grotesk", "Noto Sans Thai", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('● VERIFIED PROFILE', badgeX + badgeW / 2, badgeY + 23);

    ctx.textAlign = 'right';
    ctx.fillStyle = 'rgba(244, 247, 250, 0.52)';
    ctx.font = '600 11.5px "Space Mono", monospace';
    ctx.fillText(`ID: ${cardSerial}`, W - 52, 102);

    // Header Divider Line
    const divGrad = ctx.createLinearGradient(48, 118, W - 48, 118);
    divGrad.addColorStop(0, 'rgba(212, 175, 55, 0.75)');
    divGrad.addColorStop(0.6, 'rgba(63, 224, 255, 0.45)');
    divGrad.addColorStop(1, 'rgba(212, 175, 55, 0.12)');
    ctx.fillStyle = divGrad;
    ctx.fillRect(48, 118, W - 96, 1.6);

    // 4. Left Profile Avatar Panel
    const avatarBoxX = 52;
    const avatarBoxY = 144;
    const avatarBoxW = 240;
    const avatarBoxH = 356;
    drawRoundedRect(ctx, avatarBoxX, avatarBoxY, avatarBoxW, avatarBoxH, 20);
    ctx.fillStyle = 'rgba(6, 16, 32, 0.86)';
    ctx.fill();
    ctx.lineWidth = 1.4;
    ctx.strokeStyle = 'rgba(212, 175, 55, 0.42)';
    ctx.stroke();

    const cx = avatarBoxX + avatarBoxW / 2;
    const cy = avatarBoxY + 128;
    const avatarR = 82;

    // Outer Halo Ring
    ctx.beginPath();
    ctx.arc(cx, cy, avatarR + 7, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(240, 215, 123, 0.75)';
    ctx.lineWidth = 2.5;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(cx, cy, avatarR + 13, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(63, 224, 255, 0.32)';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    if (avatarImgRef.current && avatarDataUrl) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, avatarR, 0, Math.PI * 2);
      ctx.closePath();
      ctx.clip();
      const img = avatarImgRef.current;
      const scale = Math.max((avatarR * 2) / img.width, (avatarR * 2) / img.height);
      const dw = img.width * scale;
      const dh = img.height * scale;
      ctx.drawImage(img, cx - dw / 2, cy - dh / 2, dw, dh);
      ctx.restore();
    } else {
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, avatarR, 0, Math.PI * 2);
      ctx.fillStyle = '#09182e';
      ctx.fill();
      ctx.restore();
      drawCeEmpireCrest(ctx, cx, cy, 56);
    }

    // Room Chip inside Avatar Panel
    const roomChipW = 192;
    const roomChipH = 36;
    const roomChipX = cx - roomChipW / 2;
    const roomChipY = avatarBoxY + 244;
    drawRoundedRect(ctx, roomChipX, roomChipY, roomChipW, roomChipH, 12);
    ctx.fillStyle = 'rgba(63, 224, 255, 0.14)';
    ctx.fill();
    ctx.lineWidth = 1.2;
    ctx.strokeStyle = 'rgba(63, 224, 255, 0.5)';
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.fillStyle = '#3fe0ff';
    ctx.font = '700 14px "Space Grotesk", "Noto Sans Thai", sans-serif';
    ctx.fillText(`ROOM · ${(roomCode || 'CE43').toUpperCase()}`, cx, roomChipY + 23);

    // Bank Pill inside Avatar Panel
    const bankChipY = avatarBoxY + 292;
    drawRoundedRect(ctx, roomChipX, bankChipY, roomChipW, 40, 12);
    ctx.fillStyle = 'rgba(212, 175, 55, 0.12)';
    ctx.fill();
    ctx.lineWidth = 1.2;
    ctx.strokeStyle = 'rgba(212, 175, 55, 0.48)';
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(roomChipX + 22, bankChipY + 20, 6, 0, Math.PI * 2);
    ctx.fillStyle = selectedBank.accent;
    ctx.fill();

    ctx.textAlign = 'left';
    ctx.fillStyle = '#f0d77b';
    ctx.font = '700 13.5px "Noto Sans Thai", "Space Grotesk", sans-serif';
    ctx.fillText(truncateText(ctx, `${selectedBank.code} · ${selectedBank.thaiName.replace('ธนาคาร', '')}`, 152), roomChipX + 36, bankChipY + 25);

    // 5. Right Member Identity & Payout Details
    const rightX = 320;
    const rightW = W - rightX - 48;

    ctx.textAlign = 'left';
    ctx.fillStyle = 'rgba(244, 247, 250, 0.56)';
    ctx.font = '600 12px "Space Grotesk", "Noto Sans Thai", sans-serif';
    ctx.fillText('MEMBER / ACCOUNT HOLDER NAME', rightX, 164);

    const displayName = fullName.trim() || 'รอระบุชื่อ-นามสกุล (Full Name)';
    ctx.fillStyle = fullName.trim() ? '#f4f7fa' : 'rgba(244, 247, 250, 0.42)';
    ctx.font = '800 33px "Noto Sans Thai", "Space Grotesk", sans-serif';
    ctx.fillText(truncateText(ctx, displayName, rightW), rightX, 204);

    // Role Badge
    const roleText = `${roleLabel}  ·  ${(roomCode || 'CE43').toUpperCase()}`;
    ctx.font = '700 13.5px "Space Grotesk", "Noto Sans Thai", sans-serif';
    const rolePadW = Math.min(rightW, Math.max(240, ctx.measureText(roleText).width + 34));
    drawRoundedRect(ctx, rightX, 220, rolePadW, 34, 10);
    ctx.fillStyle = 'rgba(212, 175, 55, 0.16)';
    ctx.fill();
    ctx.lineWidth = 1.2;
    ctx.strokeStyle = 'rgba(240, 215, 123, 0.55)';
    ctx.stroke();

    ctx.fillStyle = '#f0d77b';
    ctx.fillText(truncateText(ctx, roleText, rolePadW - 24), rightX + 16, 242);

    // Payout Account Highlight Box
    const payY = 270;
    const payH = 88;
    drawRoundedRect(ctx, rightX, payY, rightW, payH, 16);
    ctx.fillStyle = 'rgba(6, 16, 32, 0.92)';
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = 'rgba(63, 224, 255, 0.4)';
    ctx.stroke();

    ctx.fillStyle = '#9fb4cc';
    ctx.font = '600 12.5px "Noto Sans Thai", "Space Grotesk", sans-serif';
    ctx.fillText(`บัญชีรับยอด (${selectedBank.thaiName})`, rightX + 20, payY + 28);

    const displayAcc = accountNo.trim() || 'XXX-X-XXXXX-X';
    ctx.fillStyle = accountNo.trim() ? '#3fe0ff' : 'rgba(63, 224, 255, 0.45)';
    ctx.font = '700 30px "Space Grotesk", monospace';
    ctx.fillText(truncateText(ctx, displayAcc, rightW - 40), rightX + 20, payY + 68);

    // Contact & Start Date Grid (Bottom Right)
    const gridY = 374;
    const colW = (rightW - 14) / 2;

    // Phone Box
    drawRoundedRect(ctx, rightX, gridY, colW, 60, 13);
    ctx.fillStyle = 'rgba(6, 16, 32, 0.78)';
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(63, 224, 255, 0.22)';
    ctx.stroke();
    ctx.fillStyle = '#8fa6c0';
    ctx.font = '600 11.5px "Noto Sans Thai", "Space Grotesk", sans-serif';
    ctx.fillText('เบอร์โทรศัพท์ (PHONE)', rightX + 16, gridY + 22);
    ctx.fillStyle = '#f4f7fa';
    ctx.font = '700 17px "Space Grotesk", "Noto Sans Thai", sans-serif';
    ctx.fillText(truncateText(ctx, phone.trim() || '-', colW - 30), rightX + 16, gridY + 46);

    // Start Date Box
    const col2X = rightX + colW + 14;
    drawRoundedRect(ctx, col2X, gridY, colW, 60, 13);
    ctx.fillStyle = 'rgba(6, 16, 32, 0.78)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(63, 224, 255, 0.22)';
    ctx.stroke();
    ctx.fillStyle = '#8fa6c0';
    ctx.font = '600 11.5px "Noto Sans Thai", "Space Grotesk", sans-serif';
    ctx.fillText('วันที่เริ่มงาน (START DATE)', col2X + 16, gridY + 22);
    ctx.fillStyle = '#f0d77b';
    ctx.font = '700 17px "Space Grotesk", "Noto Sans Thai", sans-serif';
    ctx.fillText(truncateText(ctx, startDate.trim() || '-', colW - 30), col2X + 16, gridY + 46);

    // Email Full-Width Row
    const emailY = 446;
    drawRoundedRect(ctx, rightX, emailY, rightW, 54, 13);
    ctx.fillStyle = 'rgba(6, 16, 32, 0.78)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(63, 224, 255, 0.22)';
    ctx.stroke();
    ctx.fillStyle = '#8fa6c0';
    ctx.font = '600 11.5px "Noto Sans Thai", "Space Grotesk", sans-serif';
    ctx.fillText('อีเมลประสานงาน (OFFICIAL EMAIL)', rightX + 16, emailY + 20);
    ctx.fillStyle = '#f4f7fa';
    ctx.font = '600 15.5px "Space Grotesk", "Noto Sans Thai", sans-serif';
    ctx.fillText(truncateText(ctx, email.trim() || '-', rightW - 32), rightX + 16, emailY + 42);

    // 6. Footer Security Bar
    ctx.fillStyle = 'rgba(63, 224, 255, 0.16)';
    ctx.fillRect(48, 518, W - 96, 1);

    ctx.textAlign = 'left';
    ctx.fillStyle = 'rgba(244, 247, 250, 0.52)';
    ctx.font = '600 11.5px "Space Grotesk", "Noto Sans Thai", sans-serif';
    ctx.fillText('CE EMPIRE VAULT · PRE-REGISTRATION & PAYOUT IDENTITY', 52, 542);

    ctx.textAlign = 'right';
    ctx.fillStyle = '#44d895';
    ctx.font = '600 11.5px "Noto Sans Thai", "Space Grotesk", sans-serif';
    ctx.fillText('SAFE PORTAL · NO PIN / NO NATIONAL ID STORED', W - 52, 542);
  }, [
    fullName,
    roleLabel,
    roomCode,
    startDate,
    selectedBank,
    accountNo,
    phone,
    email,
    avatarDataUrl,
    cardSerial,
  ]);

  useEffect(() => {
    drawCard();
  }, [drawCard]);

  const handleAvatarUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      notify('❌ กรุณาเลือกไฟล์รูปภาพเท่านั้น (JPG, PNG, WEBP)');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const url = String(reader.result || '');
      const img = new Image();
      img.onload = () => {
        avatarImgRef.current = img;
        setAvatarDataUrl(url);
        notify('📷 อัปโหลดรูปโปรไฟล์ลงบัตรเรียบร้อย');
      };
      img.src = url;
    };
    reader.readAsDataURL(file);
  };

  const handleSmartParse = () => {
    if (!rawPaste.trim()) {
      notify('⚠️ กรุณาวางข้อความข้อมูลทีมงานในช่องก่อนกดแกะข้อมูล');
      return;
    }
    const parsed = autoParsePreRegText(rawPaste);
    let count = 0;
    if (parsed.fullName) {
      setFullName(parsed.fullName);
      count++;
    }
    if (parsed.roleLabel) {
      setRoleLabel(parsed.roleLabel);
      count++;
    }
    if (parsed.roomCode) {
      setRoomCode(parsed.roomCode);
      count++;
    }
    if (parsed.startDate) {
      setStartDate(parsed.startDate);
      count++;
    }
    if (parsed.bankCode) {
      setBankCode(parsed.bankCode);
      count++;
    }
    if (parsed.accountNo) {
      setAccountNo(parsed.accountNo);
      count++;
    }
    if (parsed.phone) {
      setPhone(parsed.phone);
      count++;
    }
    if (parsed.email) {
      setEmail(parsed.email);
      count++;
    }
    if (parsed.redactedSensitive) {
      notify(`🛡️ แกะข้อมูลสำเร็จ ${count} ช่อง (ตัดเลขบัตรประชาชน 13 หลักออกอัตโนมัติเพื่อความปลอดภัย)`);
    } else if (count > 0) {
      notify(`⚡ แกะข้อมูลอัตโนมัติสำเร็จ ${count} รายการ`);
    } else {
      notify('⚠️ ไม่พบรูปแบบข้อมูลที่แกะได้ ลองกรอกในฟอร์มด้านล่างโดยตรง');
    }
  };

  const handleFillSample = () => {
    const sampleRaw = `ชื่อ นายกิตติพงศ์ อัศวเมธี\nตำแหน่ง OPERATOR · CE VAULT ห้อง ${roomCode || 'CE43'}\nเริ่มงาน ${getTodayThaiBuddhistDate()}\nกสิกรไทย 094-2-88412-9\nโทร 089-456-7890\nอีเมล kittipong.ops@ceempire.co`;
    setRawPaste(sampleRaw);
    setFullName('นายกิตติพงศ์ อัศวเมธี');
    setRoleLabel('OPERATOR · CE VAULT');
    setStartDate(getTodayThaiBuddhistDate());
    setBankCode('KBANK');
    setAccountNo('094-2-88412-9');
    setPhone('089-456-7890');
    setEmail('kittipong.ops@ceempire.co');
    notify('✨ เติมข้อมูลตัวอย่างลงฟอร์มและบัตรแล้ว');
  };

  const handleResetForm = () => {
    setRawPaste('');
    setFullName('');
    setRoleLabel(PRE_REG_ROLES[0]);
    setRoomCode(defaultRoom || 'CE43');
    setStartDate(getTodayThaiBuddhistDate());
    setBankCode('KBANK');
    setAccountNo('');
    setPhone('');
    setEmail('');
    avatarImgRef.current = null;
    setAvatarDataUrl(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
    notify('🗑️ ล้างข้อมูลฟอร์มเรียบร้อย');
  };

  const botMessageText = useMemo(() => {
    return [
      `🪪 CE VAULT · ลงทะเบียนล่วงหน้า (${cardSerial})`,
      `━━━━━━━━━━━━━━━━━━`,
      `👤 ชื่อ: ${fullName.trim() || '-'}`,
      `🎖 ตำแหน่ง: ${roleLabel}`,
      `🏠 ห้องปฏิบัติการ: ${(roomCode || 'CE43').toUpperCase()}`,
      `📅 วันที่เริ่มงาน: ${startDate.trim() || '-'}`,
      `🏦 ธนาคารรับยอด: ${selectedBank.code} (${selectedBank.thaiName})`,
      `🔢 เลขบัญชี: ${accountNo.trim() || '-'}`,
      `📱 เบอร์ติดต่อ: ${phone.trim() || '-'}`,
      `✉️ อีเมล: ${email.trim() || '-'}`,
      `━━━━━━━━━━━━━━━━━━`,
      `✅ VERIFIED PROFILE · CE EMPIRE`,
    ].join('\n');
  }, [cardSerial, fullName, roleLabel, roomCode, startDate, selectedBank, accountNo, phone, email]);

  const jsonApiText = useMemo(() => {
    const payload = {
      type: 'operator_pre_registration',
      version: '1.0',
      cardId: cardSerial,
      verified: true,
      room: (roomCode || 'CE43').toUpperCase(),
      fullName: fullName.trim() || null,
      role: roleLabel,
      startDate: startDate.trim() || null,
      payoutBank: {
        code: selectedBank.code,
        thaiName: selectedBank.thaiName,
        accountNo: accountNo.trim() || null,
      },
      contact: {
        phone: phone.trim() || null,
        email: email.trim() || null,
      },
    };
    return JSON.stringify(payload, null, 2);
  }, [cardSerial, roomCode, fullName, roleLabel, startDate, selectedBank, accountNo, phone, email]);

  const handleCopyOutput = async () => {
    const targetText = outputTab === 'bot' ? botMessageText : jsonApiText;
    try {
      await navigator.clipboard.writeText(targetText);
      notify(outputTab === 'bot' ? '📋 คัดลอกข้อความส่งบอทเรียบร้อย' : '📋 คัดลอก JSON API เรียบร้อย');
    } catch {
      notify('⚠️ เบราว์เซอร์ไม่อนุญาตคัดลอกอัตโนมัติ กรุณาคลุมดำเพื่อคัดลอก');
    }
  };

  const handleDownloadPng = () => {
    if (!fullName.trim()) {
      notify('⚠️ กรุณาระบุชื่อ-นามสกุลก่อนดาวน์โหลดบัตร PNG');
      return;
    }
    const canvas = canvasRef.current;
    if (!canvas) return;
    drawCard();
    const safeSlug = fullName
      .trim()
      .replace(/\s+/g, '-')
      .replace(/[^ก-๙A-Za-z0-9_-]/g, '')
      .slice(0, 32);
    const link = document.createElement('a');
    link.download = `CE-ID-${(roomCode || 'CE43').toUpperCase()}-${safeSlug || 'MEMBER'}.png`;
    link.href = canvas.toDataURL('image/png');
    link.click();
    notify('⬇️ ดาวน์โหลดบัตรพนักงาน PNG (960×580) สำเร็จ');
  };

  const handleSubmitToTelegram = async (sendToTelegram: boolean) => {
    if (!fullName.trim()) {
      notify('⚠️ กรุณาระบุชื่อ-นามสกุลก่อนบันทึกหรือส่งเข้าบอท');
      return;
    }
    const canvas = canvasRef.current;
    drawCard();
    const cardPngBase64 = canvas ? canvas.toDataURL('image/png') : undefined;

    setSendingTg(true);
    try {
      const res = await fetch('/api/dashboard/pre-register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          cardId: cardSerial,
          room: (roomCode || 'CE43').toUpperCase(),
          fullName: fullName.trim(),
          role: roleLabel,
          startDate: startDate.trim(),
          bankCode: selectedBank.code,
          bankName: selectedBank.thaiName,
          accountNo: accountNo.trim(),
          phone: phone.trim(),
          email: email.trim(),
          syncBank: syncToVaultBanks,
          sendToTelegram,
          cardPngBase64,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        notify(`❌ บันทึกไม่สำเร็จ: ${data.message || data.error || 'เกิดข้อผิดพลาด'}`);
        return;
      }
      if (Array.isArray(data.items)) {
        setRegistry(data.items);
      } else {
        void fetchRegistry();
      }
      if (syncToVaultBanks && onBanksUpdated) {
        onBanksUpdated();
      }
      if (sendToTelegram) {
        if (data.telegram?.ok) {
          notify('🚀 บันทึกและส่งบัตรพนักงานเข้าห้อง Telegram สำเร็จ!');
        } else {
          notify(`✅ บันทึกเข้าระบบแล้ว (Telegram: ${data.telegram?.description || 'ยังไม่ได้เชื่อมห้องแชท'})`);
        }
      } else {
        notify('✅ บันทึกข้อมูลลงทะเบียนล่วงหน้าเข้าระบบแล้ว');
      }
    } catch {
      notify('❌ ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์ได้ แต่ยังดาวน์โหลดบัตร PNG และคัดลอกข้อความได้ปกติ');
    } finally {
      setSendingTg(false);
    }
  };

  const handleLoadRecord = (rec: PreRegistrationRecord) => {
    setFullName(rec.fullName || '');
    setRoleLabel(rec.role || PRE_REG_ROLES[0]);
    setRoomCode(rec.room || defaultRoom || 'CE43');
    setStartDate(rec.startDate || getTodayThaiBuddhistDate());
    setBankCode(rec.bankCode || 'KBANK');
    setAccountNo(rec.accountNo || '');
    setPhone(rec.phone || '');
    setEmail(rec.email || '');
    notify(`🪪 โหลดข้อมูลบัตรของ ${rec.fullName} แล้ว`);
  };

  const handleDeleteRecord = async (id: string) => {
    try {
      const res = await fetch(`/api/dashboard/pre-register?id=${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
      const data = await res.json();
      if (res.ok && Array.isArray(data.items)) {
        setRegistry(data.items);
        notify('🗑️ ลบรายชื่อออกจากทะเบียนแล้ว');
      }
    } catch {
      /* ignore */
    }
  };

  const inputStyle: React.CSSProperties = {
    width: '100%',
    background: '#061020',
    border: '1px solid rgba(63, 224, 255, 0.26)',
    borderRadius: '11px',
    padding: '10px 13px',
    color: '#f4f7fa',
    fontSize: '13.5px',
    outline: 'none',
  };

  const labelStyle: React.CSSProperties = {
    display: 'block',
    fontSize: '12px',
    fontWeight: 600,
    color: 'rgba(244, 247, 250, 0.78)',
    marginBottom: '6px',
  };

  const shareCustomerUrl = useMemo(() => {
    const origin = typeof window !== 'undefined' ? window.location.origin : 'https://ce-vault-2026.vercel.app';
    return `${origin}/register.html?room=${encodeURIComponent((roomCode || 'CE44').toUpperCase())}`;
  }, [roomCode]);

  const handleCopyCustomerLink = async () => {
    try {
      await navigator.clipboard.writeText(shareCustomerUrl);
      notify(`🔗 คัดลอกลิงก์หน้าสมัครส่งให้ลูกค้าแล้ว (${shareCustomerUrl})`);
    } catch {
      notify('⚠️ กรุณาคลิกปุ่มเปิดหน้าลูกค้าแล้วคัดลอก URL จากแถบด้านบน');
    }
  };

  const whiteInputStyle: React.CSSProperties = {
    width: '100%',
    height: '46px',
    background: '#ffffff',
    border: '1.5px solid #e5e7eb',
    borderRadius: '8px',
    padding: '0 14px',
    color: '#111827',
    fontSize: '15px',
    fontWeight: 600,
    outline: 'none',
  };

  const vipLabelStyle: React.CSSProperties = {
    display: 'block',
    fontSize: '13.5px',
    fontWeight: 600,
    color: '#f4f4f6',
    marginBottom: '6px',
  };

  const goldTileBtnStyle = (active = false): React.CSSProperties => ({
    display: 'flex',
    alignItems: 'center',
    gap: '10px',
    padding: '10px 14px',
    borderRadius: '14px',
    border: active ? '1.6px solid #fff0a8' : '1.4px solid rgba(246, 224, 141, 0.48)',
    background: active
      ? 'linear-gradient(180deg, #b88c28 0%, #6d4f10 55%, #382706 100%)'
      : 'linear-gradient(180deg, #8b691b 0%, #4d370b 58%, #261b05 100%)',
    color: '#fff6d6',
    cursor: 'pointer',
    textDecoration: 'none',
    boxShadow: 'inset 0 1px 0 rgba(255, 245, 200, 0.48), 0 8px 20px rgba(0, 0, 0, 0.45)',
  });

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
      {/* 3D GOLD ILLUSTRATED VIP MENU TILE BAR */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))',
          gap: '10px',
        }}
      >
        <button
          type="button"
          onClick={() => {
            setShowAdminPaste(false);
            setVipStep(1);
          }}
          style={goldTileBtnStyle(!showAdminPaste)}
        >
          <img src="/ui/ico-register.webp" alt="" style={{ width: 42, height: 42, borderRadius: 10, objectFit: 'cover', flexShrink: 0 }} />
          <div style={{ textAlign: 'left' }}>
            <div style={{ fontSize: '13.5px', fontWeight: 800 }}>ฟอร์มสมัคร VIP (2 ขั้นตอน)</div>
            <div style={{ fontSize: '11px', color: 'rgba(255,246,214,0.78)' }}>สไตล์เว็บไทย กรอกง่ายบนมือถือ</div>
          </div>
        </button>

        <button
          type="button"
          onClick={() => void handleCopyCustomerLink()}
          style={goldTileBtnStyle(false)}
        >
          <img src="/ui/ico-support.webp" alt="" style={{ width: 42, height: 42, borderRadius: 10, objectFit: 'cover', flexShrink: 0 }} />
          <div style={{ textAlign: 'left' }}>
            <div style={{ fontSize: '13.5px', fontWeight: 800 }}>คัดลอกลิงก์ส่งให้ลูกค้า</div>
            <div style={{ fontSize: '11px', color: '#7bed9f' }}>ส่งเข้า LINE / Telegram ทันที</div>
          </div>
        </button>

        <a
          href={`/register.html?room=${encodeURIComponent((roomCode || 'CE44').toUpperCase())}`}
          target="_blank"
          rel="noopener noreferrer"
          style={goldTileBtnStyle(false)}
        >
          <img src="/ui/ico-home.webp" alt="" style={{ width: 42, height: 42, borderRadius: 10, objectFit: 'cover', flexShrink: 0 }} />
          <div style={{ textAlign: 'left' }}>
            <div style={{ fontSize: '13.5px', fontWeight: 800 }}>เปิดหน้าสมัครฝั่งลูกค้า</div>
            <div style={{ fontSize: '11px', color: 'rgba(255,246,214,0.78)' }}>ดูหน้าจริงที่ลูกค้าเห็นเต็มจอ</div>
          </div>
        </a>

        <button
          type="button"
          onClick={() => setShowAdminPaste((v) => !v)}
          style={goldTileBtnStyle(showAdminPaste)}
        >
          <img src="/ui/ico-scan.webp" alt="" style={{ width: 42, height: 42, borderRadius: 10, objectFit: 'cover', flexShrink: 0 }} />
          <div style={{ textAlign: 'left' }}>
            <div style={{ fontSize: '13.5px', fontWeight: 800 }}>
              {showAdminPaste ? 'ซ่อนกล่องวางแชทแอดมิน' : 'แกะข้อความแชทอัตโนมัติ'}
            </div>
            <div style={{ fontSize: '11px', color: '#3fe0ff' }}>Smart Auto-Fill สำหรับแอดมิน</div>
          </div>
        </button>
      </div>

      {localToast && !onToast && (
        <div
          style={{
            padding: '10px 14px',
            borderRadius: '12px',
            background: 'rgba(20, 27, 36, 0.96)',
            border: '1.5px solid #f5c84c',
            color: '#fff6cf',
            fontSize: '13px',
            fontWeight: 700,
          }}
        >
          {localToast}
        </div>
      )}

      {/* Main Responsive 2-Column Studio */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 430px), 1fr))',
          gap: '20px',
          alignItems: 'start',
        }}
      >
        {/* ── LEFT COLUMN: THAI VIP BLACK & GOLD 2-STEP SIGNUP MODAL (+ OPTIONAL ADMIN PASTE) ── */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          {showAdminPaste && (
            <section
              style={{
                background: 'rgba(18, 18, 22, 0.95)',
                border: '1.5px solid rgba(63, 224, 255, 0.4)',
                borderRadius: '18px',
                padding: '16px 18px',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', marginBottom: '10px', flexWrap: 'wrap' }}>
                <div style={{ fontSize: '14.5px', fontWeight: 800, color: '#3fe0ff' }}>
                  ⚡ แกะข้อมูลแชทอัตโนมัติ (Admin Smart Auto-Fill)
                </div>
                <div style={{ display: 'flex', gap: '6px' }}>
                  <button
                    type="button"
                    onClick={handleFillSample}
                    style={{
                      padding: '4px 10px',
                      borderRadius: '8px',
                      background: 'rgba(212, 175, 55, 0.18)',
                      border: '1px solid rgba(212, 175, 55, 0.5)',
                      color: '#f0d77b',
                      fontSize: '11.5px',
                      fontWeight: 700,
                      cursor: 'pointer',
                    }}
                  >
                    ✨ เติมตัวอย่าง
                  </button>
                  <button
                    type="button"
                    onClick={handleResetForm}
                    style={{
                      padding: '4px 10px',
                      borderRadius: '8px',
                      background: 'rgba(240, 110, 134, 0.14)',
                      border: '1px solid rgba(240, 110, 134, 0.4)',
                      color: '#f06e86',
                      fontSize: '11.5px',
                      fontWeight: 700,
                      cursor: 'pointer',
                    }}
                  >
                    🗑️ ล้างฟอร์ม
                  </button>
                </div>
              </div>

              <textarea
                rows={3}
                value={rawPaste}
                onChange={(e) => setRawPaste(e.target.value)}
                placeholder="วางข้อความแชท เช่น: นายสมชาย ใจดี กสิกร 094-2-88412-9 โทร 089-123-4567 ห้อง CE44"
                style={{
                  ...inputStyle,
                  resize: 'vertical',
                  minHeight: '72px',
                }}
              />

              <button
                type="button"
                onClick={() => {
                  handleSmartParse();
                  setVipStep(2);
                }}
                style={{
                  width: '100%',
                  marginTop: '10px',
                  padding: '10px 16px',
                  borderRadius: '10px',
                  background: 'linear-gradient(180deg, #fae79f 0%, #dfba51 52%, #b98b22 100%)',
                  color: '#1b1304',
                  fontSize: '13.5px',
                  fontWeight: 800,
                  border: '1px solid #fff2b2',
                  cursor: 'pointer',
                }}
              >
                ⚡ แกะข้อมูลเข้าฟอร์มสมัครทันที
              </button>
            </section>
          )}

          {/* SIGNATURE THAI VIP BLACK-AND-GOLD 2-STEP CARD */}
          <section
            style={{
              background: 'linear-gradient(180deg, #19191c 0%, #111114 100%)',
              border: '1.8px solid #e4be57',
              borderRadius: '18px',
              padding: '24px 22px 20px',
              boxShadow: '0 24px 55px rgba(0, 0, 0, 0.72), 0 0 32px rgba(216, 175, 67, 0.12)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '4px' }}>
              <span style={{ width: '58px' }} />
              <h2 style={{ margin: 0, fontSize: '21px', fontWeight: 800, color: '#ffffff', textAlign: 'center' }}>
                สมัครสมาชิก
              </h2>
              <button
                type="button"
                onClick={handleFillSample}
                style={{
                  background: 'rgba(216,175,67,0.16)',
                  border: '1px solid rgba(246,224,141,0.45)',
                  color: '#f6e08d',
                  borderRadius: '999px',
                  padding: '3px 9px',
                  fontSize: '11px',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
                title="เติมข้อมูลตัวอย่างทดสอบ"
              >
                ตัวอย่าง
              </button>
            </div>

            {/* 2-Step Gold Progress Rail with Glowing Dot */}
            <div style={{ marginTop: '14px', marginBottom: '20px' }}>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', textAlign: 'center', marginBottom: '8px' }}>
                <button
                  type="button"
                  onClick={() => setVipStep(1)}
                  style={{
                    background: 'none',
                    border: 0,
                    fontSize: '14.5px',
                    fontWeight: 700,
                    color: vipStep === 1 ? '#f3c852' : '#7c6b44',
                    cursor: 'pointer',
                  }}
                >
                  ข้อมูลส่วนตัว
                </button>
                <button
                  type="button"
                  onClick={() => setVipStep(2)}
                  style={{
                    background: 'none',
                    border: 0,
                    fontSize: '14.5px',
                    fontWeight: 700,
                    color: vipStep === 2 ? '#f3c852' : '#7c6b44',
                    cursor: 'pointer',
                  }}
                >
                  ข้อมูลบัญชี
                </button>
              </div>
              <div style={{ position: 'relative', height: '2px', background: 'rgba(228, 190, 87, 0.32)', borderRadius: '99px' }}>
                <div
                  style={{
                    position: 'absolute',
                    top: 0,
                    bottom: 0,
                    left: 0,
                    width: vipStep === 1 ? '50%' : '100%',
                    background: 'linear-gradient(90deg, #d8af43, #f6e08d)',
                    borderRadius: '99px',
                    transition: 'width 0.25s ease',
                  }}
                />
                <div
                  style={{
                    position: 'absolute',
                    top: '50%',
                    left: vipStep === 1 ? '25%' : '75%',
                    width: '11px',
                    height: '11px',
                    borderRadius: '50%',
                    background: '#f5c84c',
                    boxShadow: '0 0 10px #f5c84c',
                    transform: 'translate(-50%, -50%)',
                    transition: 'left 0.25s ease',
                  }}
                />
              </div>
            </div>

            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              onChange={handleAvatarUpload}
              style={{ display: 'none' }}
            />

            {/* STEP 1: ข้อมูลส่วนตัว */}
            {vipStep === 1 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                <div>
                  <label style={vipLabelStyle}>รหัสผู้แนะนำ / รหัสห้อง (ถ้ามี)</label>
                  <input
                    type="text"
                    value={roomCode}
                    onChange={(e) => setRoomCode(e.target.value.toUpperCase())}
                    placeholder="เช่น CE44"
                    style={whiteInputStyle}
                  />
                </div>

                <div>
                  <label style={vipLabelStyle}>เบอร์โทรศัพท์</label>
                  <input
                    type="tel"
                    inputMode="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    onBlur={() => setPhone((prev) => formatThaiPhone(prev))}
                    placeholder="กรอกเบอร์โทรศัพท์ 10 หลัก"
                    style={whiteInputStyle}
                  />
                </div>

                <div>
                  <label style={vipLabelStyle}>ชื่อ - นามสกุล (ให้ตรงกับบัญชีธนาคาร) *</label>
                  <input
                    type="text"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="เช่น นายกิตติพงศ์ อัศวเมธี"
                    style={whiteInputStyle}
                  />
                </div>

                <div>
                  <label style={vipLabelStyle}>ไอดีไลน์ / Telegram / อีเมลติดต่อ</label>
                  <input
                    type="text"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="@line_id หรืออีเมลประสานงาน"
                    style={whiteInputStyle}
                  />
                </div>

                <button
                  type="button"
                  onClick={() => {
                    if (!fullName.trim()) {
                      notify('⚠️ กรุณากรอกชื่อ - นามสกุลก่อนไปขั้นตอนข้อมูลบัญชี');
                      return;
                    }
                    setVipStep(2);
                  }}
                  style={{
                    width: '100%',
                    height: '48px',
                    marginTop: '4px',
                    borderRadius: '9px',
                    border: '1px solid #fff2b2',
                    background: 'linear-gradient(180deg, #fae79f 0%, #dfba51 52%, #b98b22 100%)',
                    color: '#1b1304',
                    fontSize: '16px',
                    fontWeight: 800,
                    cursor: 'pointer',
                    boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.8), 0 6px 18px rgba(216,175,67,0.35)',
                  }}
                >
                  ถัดไป
                </button>
              </div>
            )}

            {/* STEP 2: ข้อมูลบัญชี */}
            {vipStep === 2 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                <div>
                  <label style={vipLabelStyle}>เลือกธนาคารรับยอด</label>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: '8px' }}>
                    {PRE_REG_BANKS.map((b) => {
                      const active = bankCode === b.code;
                      return (
                        <button
                          key={b.code}
                          type="button"
                          onClick={() => setBankCode(b.code)}
                          style={{
                            display: 'flex',
                            flexDirection: 'column',
                            alignItems: 'center',
                            gap: '4px',
                            padding: '8px 4px',
                            borderRadius: '10px',
                            background: active ? 'rgba(216, 175, 67, 0.2)' : '#1f2026',
                            border: active ? '1.5px solid #f6e08d' : '1px solid rgba(255,255,255,0.1)',
                            color: active ? '#fff6cf' : '#e5e7eb',
                            cursor: 'pointer',
                          }}
                        >
                          <img
                            src={`/banks/${b.code}.png`}
                            alt={b.code}
                            style={{ width: 32, height: 32, borderRadius: 8, objectFit: 'contain' }}
                          />
                          <span style={{ fontSize: '11px', fontWeight: 700 }}>
                            {b.thaiName.replace('ธนาคาร', '')}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <label style={vipLabelStyle}>เลขที่บัญชีธนาคาร</label>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={accountNo}
                    onChange={(e) => setAccountNo(e.target.value)}
                    onBlur={() => setAccountNo((prev) => formatBankAccount(prev))}
                    placeholder="กรอกเลขบัญชีธนาคาร 10–12 หลัก"
                    style={whiteInputStyle}
                  />
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1.2fr 0.8fr', gap: '10px' }}>
                  <div>
                    <label style={vipLabelStyle}>ประเภทสมาชิก / ตำแหน่ง</label>
                    <select
                      value={roleLabel}
                      onChange={(e) => setRoleLabel(e.target.value)}
                      style={whiteInputStyle}
                    >
                      {PRE_REG_ROLES.map((r) => (
                        <option key={r} value={r}>
                          {r}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label style={vipLabelStyle}>วันที่เริ่ม / สมัคร</label>
                    <input
                      type="text"
                      value={startDate}
                      onChange={(e) => setStartDate(e.target.value)}
                      style={whiteInputStyle}
                    />
                  </div>
                </div>

                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    style={{
                      flex: 1,
                      padding: '10px 12px',
                      borderRadius: '9px',
                      background: '#222228',
                      border: '1px solid rgba(228, 190, 87, 0.45)',
                      color: '#f6e08d',
                      fontSize: '12.5px',
                      fontWeight: 700,
                      cursor: 'pointer',
                    }}
                  >
                    📷 {avatarDataUrl ? 'เปลี่ยนรูปโปรไฟล์บนบัตร' : 'อัปโหลดรูปโปรไฟล์ลงบัตร'}
                  </button>
                  {avatarDataUrl && (
                    <button
                      type="button"
                      onClick={() => {
                        avatarImgRef.current = null;
                        setAvatarDataUrl(null);
                        if (fileInputRef.current) fileInputRef.current.value = '';
                      }}
                      style={{
                        padding: '10px 12px',
                        borderRadius: '9px',
                        background: '#222228',
                        border: '1px solid rgba(255,255,255,0.18)',
                        color: '#e5e7eb',
                        fontSize: '12px',
                        cursor: 'pointer',
                      }}
                    >
                      ใช้ตรา CE
                    </button>
                  )}
                </div>

                <label
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '8px',
                    fontSize: '12px',
                    color: '#d1d5db',
                    cursor: 'pointer',
                  }}
                >
                  <input
                    type="checkbox"
                    checked={syncToVaultBanks}
                    onChange={(e) => setSyncToVaultBanks(e.target.checked)}
                    style={{ accentColor: '#f5c84c', width: '15px', height: '15px' }}
                  />
                  ซิงก์เลขบัญชีนี้เข้าคลังบัญชีของโต๊ะแลกเปลี่ยนอัตโนมัติ
                </label>

                <div style={{ display: 'grid', gridTemplateColumns: '106px 1fr', gap: '10px', marginTop: '4px' }}>
                  <button
                    type="button"
                    onClick={() => setVipStep(1)}
                    style={{
                      height: '48px',
                      borderRadius: '9px',
                      border: '1px solid rgba(228, 190, 87, 0.45)',
                      background: '#222228',
                      color: '#f6e08d',
                      fontSize: '14px',
                      fontWeight: 700,
                      cursor: 'pointer',
                    }}
                  >
                    ย้อนกลับ
                  </button>
                  <button
                    type="button"
                    disabled={sendingTg}
                    onClick={() => void handleSubmitToTelegram(true)}
                    style={{
                      height: '48px',
                      borderRadius: '9px',
                      border: '1px solid #fff2b2',
                      background: 'linear-gradient(180deg, #fae79f 0%, #dfba51 52%, #b98b22 100%)',
                      color: '#1b1304',
                      fontSize: '15.5px',
                      fontWeight: 800,
                      cursor: sendingTg ? 'wait' : 'pointer',
                      boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.8), 0 6px 18px rgba(216,175,67,0.35)',
                    }}
                  >
                    {sendingTg ? 'กำลังส่งบัตร...' : 'ยืนยันการสมัคร & ส่งเข้าบอท'}
                  </button>
                </div>
              </div>
            )}

            <div style={{ marginTop: '16px', textAlign: 'center', fontSize: '12.5px', color: '#d1d5db' }}>
              พบปัญหา{' '}
              <a
                href="https://t.me/Razen_7xbot"
                target="_blank"
                rel="noopener noreferrer"
                style={{ color: '#f3c852', fontWeight: 700, textDecoration: 'underline' }}
              >
                ติดต่อฝ่ายบริการลูกค้า
              </a>
            </div>
          </section>
        </div>

        {/* ── RIGHT COLUMN: LIVE 960x580 ID CARD + ACTIONS + BOT/JSON OUTPUT ── */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
          {/* Live Canvas ID Card Preview */}
          <section
            style={{
              background: 'rgba(10, 22, 40, 0.88)',
              border: '1px solid rgba(212, 175, 55, 0.48)',
              borderRadius: '18px',
              padding: '18px 20px',
              boxShadow: '0 20px 50px rgba(0, 0, 0, 0.48)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', marginBottom: '12px', flexWrap: 'wrap' }}>
              <div>
                <div style={{ fontSize: '15px', fontWeight: 800, color: '#f0d77b' }}>
                  🪪 บัตรพนักงาน / เจ้าของบัญชี (Live Preview)
                </div>
                <div style={{ fontSize: '11.5px', color: 'rgba(244, 247, 250, 0.58)' }}>
                  ความละเอียดสูง 960×580 px · พร้อมดาวน์โหลด PNG หรือส่งเข้ากลุ่ม Telegram ทันที
                </div>
              </div>
              <span
                style={{
                  fontFamily: "'Space Mono', monospace",
                  fontSize: '11.5px',
                  padding: '4px 10px',
                  borderRadius: '8px',
                  background: 'rgba(63, 224, 255, 0.12)',
                  border: '1px solid rgba(63, 224, 255, 0.35)',
                  color: '#3fe0ff',
                }}
              >
                {cardSerial}
              </span>
            </div>

            <div
              style={{
                borderRadius: '16px',
                overflow: 'hidden',
                border: '1px solid rgba(212, 175, 55, 0.35)',
                background: '#040914',
              }}
            >
              <canvas
                ref={canvasRef}
                width={960}
                height={580}
                style={{ display: 'block', width: '100%', height: 'auto' }}
              />
            </div>

            {/* Action Buttons */}
            <div style={{ display: 'flex', gap: '10px', marginTop: '14px', flexWrap: 'wrap' }}>
              <button
                type="button"
                onClick={handleDownloadPng}
                style={{
                  flex: '1 1 180px',
                  padding: '11px 16px',
                  borderRadius: '11px',
                  background: 'linear-gradient(135deg, #d4af37 0%, #f0d77b 100%)',
                  color: '#061020',
                  fontSize: '13.5px',
                  fontWeight: 800,
                  border: 'none',
                  cursor: 'pointer',
                }}
              >
                ⬇️ ดาวน์โหลดบัตร PNG
              </button>

              <button
                type="button"
                disabled={sendingTg}
                onClick={() => void handleSubmitToTelegram(true)}
                style={{
                  flex: '1 1 210px',
                  padding: '11px 16px',
                  borderRadius: '11px',
                  background: 'rgba(63, 224, 255, 0.16)',
                  border: '1px solid rgba(63, 224, 255, 0.58)',
                  color: '#3fe0ff',
                  fontSize: '13.5px',
                  fontWeight: 800,
                  cursor: sendingTg ? 'wait' : 'pointer',
                  opacity: sendingTg ? 0.65 : 1,
                }}
              >
                {sendingTg ? '⏳ กำลังส่งเข้า Telegram...' : '🚀 บันทึก & ส่งบัตรเข้า Telegram'}
              </button>

              <button
                type="button"
                disabled={sendingTg}
                onClick={() => void handleSubmitToTelegram(false)}
                style={{
                  padding: '11px 14px',
                  borderRadius: '11px',
                  background: 'rgba(68, 216, 149, 0.14)',
                  border: '1px solid rgba(68, 216, 149, 0.45)',
                  color: '#44d895',
                  fontSize: '13px',
                  fontWeight: 700,
                  cursor: sendingTg ? 'wait' : 'pointer',
                }}
                title="บันทึกเฉพาะในฐานข้อมูลเว็บโดยยังไม่ส่งเข้าแชท"
              >
                💾 บันทึกเข้าระบบ
              </button>
            </div>
          </section>

          {/* Output Tabs: Telegram Text & JSON API */}
          <section
            style={{
              background: 'rgba(10, 22, 40, 0.86)',
              border: '1px solid rgba(63, 224, 255, 0.24)',
              borderRadius: '18px',
              padding: '16px 20px',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', marginBottom: '12px', flexWrap: 'wrap' }}>
              <div style={{ display: 'flex', gap: '6px' }}>
                <button
                  type="button"
                  onClick={() => setOutputTab('bot')}
                  style={{
                    padding: '7px 13px',
                    borderRadius: '9px',
                    fontSize: '12.5px',
                    fontWeight: 700,
                    cursor: 'pointer',
                    border: outputTab === 'bot' ? '1px solid rgba(63, 224, 255, 0.6)' : '1px solid transparent',
                    background: outputTab === 'bot' ? 'rgba(63, 224, 255, 0.16)' : 'rgba(6, 16, 32, 0.7)',
                    color: outputTab === 'bot' ? '#3fe0ff' : 'rgba(244, 247, 250, 0.65)',
                  }}
                >
                  💬 ข้อความส่งบอท
                </button>
                <button
                  type="button"
                  onClick={() => setOutputTab('json')}
                  style={{
                    padding: '7px 13px',
                    borderRadius: '9px',
                    fontSize: '12.5px',
                    fontWeight: 700,
                    cursor: 'pointer',
                    border: outputTab === 'json' ? '1px solid rgba(212, 175, 55, 0.6)' : '1px solid transparent',
                    background: outputTab === 'json' ? 'rgba(212, 175, 55, 0.16)' : 'rgba(6, 16, 32, 0.7)',
                    color: outputTab === 'json' ? '#f0d77b' : 'rgba(244, 247, 250, 0.65)',
                  }}
                >
                  ⚙️ JSON API
                </button>
              </div>

              <button
                type="button"
                onClick={() => void handleCopyOutput()}
                style={{
                  padding: '7px 14px',
                  borderRadius: '9px',
                  background: 'rgba(63, 224, 255, 0.14)',
                  border: '1px solid rgba(63, 224, 255, 0.45)',
                  color: '#3fe0ff',
                  fontSize: '12.5px',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                📋 คัดลอก
              </button>
            </div>

            <pre
              style={{
                margin: 0,
                padding: '14px',
                borderRadius: '12px',
                background: '#050d1a',
                border: '1px solid rgba(63, 224, 255, 0.18)',
                color: '#e6eff8',
                fontSize: '12.5px',
                lineHeight: 1.55,
                overflowX: 'auto',
                fontFamily: "'Space Mono', 'Noto Sans Thai', monospace",
                whiteSpace: 'pre-wrap',
              }}
            >
              {outputTab === 'bot' ? botMessageText : jsonApiText}
            </pre>
          </section>
        </div>
      </div>

      {/* Saved Pre-Registration Directory */}
      {registry.length > 0 && (
        <section
          style={{
            background: 'rgba(10, 22, 40, 0.84)',
            border: '1px solid rgba(63, 224, 255, 0.22)',
            borderRadius: '18px',
            padding: '18px 20px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '12px', flexWrap: 'wrap', gap: '8px' }}>
            <div style={{ fontSize: '14.5px', fontWeight: 800, color: '#f4f7fa' }}>
              🗂️ ทะเบียนทีมงานและบัญชีรับยอดที่บันทึกไว้ ({registry.length} รายการ)
            </div>
            <span style={{ fontSize: '12px', color: 'rgba(244, 247, 250, 0.55)' }}>
              คลิกที่รายชื่อเพื่อดึงข้อมูลกลับมาออกบัตร PNG ซ้ำได้ทันที
            </span>
          </div>

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fill, minmax(270px, 1fr))',
              gap: '10px',
            }}
          >
            {registry.slice(0, 12).map((rec) => (
              <div
                key={rec.id}
                style={{
                  background: '#061020',
                  border: '1px solid rgba(63, 224, 255, 0.2)',
                  borderRadius: '12px',
                  padding: '12px 14px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '10px',
                }}
              >
                <div
                  onClick={() => handleLoadRecord(rec)}
                  style={{ cursor: 'pointer', flex: 1, minWidth: 0 }}
                  title="คลิกเพื่อโหลดข้อมูลขึ้นบัตร"
                >
                  <div style={{ fontSize: '13.5px', fontWeight: 700, color: '#f0d77b', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {rec.fullName}
                  </div>
                  <div style={{ fontSize: '11.5px', color: '#3fe0ff', marginTop: '2px' }}>
                    {rec.room} · {rec.bankCode} {rec.accountNo || '-'}
                  </div>
                  <div style={{ fontSize: '11px', color: 'rgba(244, 247, 250, 0.5)', marginTop: '2px' }}>
                    {rec.role} · {rec.createdAt}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void handleDeleteRecord(rec.id)}
                  style={{
                    background: 'transparent',
                    border: '1px solid rgba(240, 110, 134, 0.3)',
                    color: '#f06e86',
                    borderRadius: '8px',
                    padding: '4px 8px',
                    fontSize: '11px',
                    cursor: 'pointer',
                  }}
                  title="ลบรายการ"
                >
                  ลบ
                </button>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
};
export default PreRegistrationView;
