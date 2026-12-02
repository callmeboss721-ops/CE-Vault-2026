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
  { code: 'TrueMoney', thaiName: 'ทรูมันนี่ วอลเล็ท', label: 'TrueMoney · ทรูมันนี่', accent: '#f97316' },
  { code: 'PromptPay', thaiName: 'พร้อมเพย์', label: 'PromptPay · พร้อมเพย์', accent: '#38bdf8' },
];

export interface PreRegistrationRecord {
  id: string;
  cardId?: string;
  room: string;
  fullName: string;
  nationalId?: string;
  pinCode?: string;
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

function formatNationalId(raw: string): string {
  const d = raw.replace(/\D/g, '').slice(0, 13);
  if (d.length === 13) {
    return `${d.slice(0, 1)}-${d.slice(1, 5)}-${d.slice(5, 10)}-${d.slice(10, 12)}-${d.slice(12)}`;
  }
  return d || raw.trim();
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
  nationalId?: string;
  pinCode?: string;
  startDate?: string;
  phone?: string;
  email?: string;
  bankCode?: string;
  accountNo?: string;
  roomCode?: string;
} {
  const out: {
    fullName?: string;
    nationalId?: string;
    pinCode?: string;
    startDate?: string;
    phone?: string;
    email?: string;
    bankCode?: string;
    accountNo?: string;
    roomCode?: string;
  } = {};

  if (!raw || !raw.trim()) return out;
  const text = raw.trim();

  // 1. 13-digit Thai National ID (บัตร ปปช)
  const nidFormatted = text.match(/\b(\d{1}[-\s]\d{4}[-\s]\d{5}[-\s]\d{2}[-\s]\d{1})\b/);
  const nidPlain = text.match(/\b(\d{13})\b/);
  let nidDigits = '';
  if (nidFormatted) {
    nidDigits = nidFormatted[1].replace(/\D/g, '');
    out.nationalId = formatNationalId(nidDigits);
  } else if (nidPlain) {
    nidDigits = nidPlain[1];
    out.nationalId = formatNationalId(nidDigits);
  }

  // 2. PIN (พิน / PIN / รหัสพิน 4-8 หลัก)
  const pinMatch = text.match(/(?:pin|พิน|รหัสพิน|รหัส)\s*[:：=-]?\s*(\d{4,8})\b/i);
  const pinDigits = pinMatch ? pinMatch[1] : '';
  if (pinMatch) {
    out.pinCode = pinMatch[1];
  }

  // 3. Room code (e.g. CE43, CE44)
  const roomMatch = text.match(/\b(CE\s*-?\s*\d{1,4})\b/i);
  if (roomMatch) {
    out.roomCode = roomMatch[1].replace(/[\s-]+/g, '').toUpperCase();
  }

  // 4. Email
  const emailMatch = text.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/);
  if (emailMatch) {
    out.email = emailMatch[0].toLowerCase();
  }

  // 5. Thai mobile / phone (06x, 08x, 09x, 02x)
  const phoneMatch = text.match(/\b(0[2689]\d[-\s]?\d{3}[-\s]?\d{4})\b/);
  const phoneDigits = phoneMatch ? phoneMatch[1].replace(/\D/g, '') : '';
  if (phoneMatch) {
    out.phone = formatThaiPhone(phoneMatch[1]);
  }

  // 6. Start date
  const dateMatch = text.match(/\b(\d{1,2})[/-](\d{1,2})[/-](\d{4})\b/);
  if (dateMatch) {
    const dd = dateMatch[1].padStart(2, '0');
    const mm = dateMatch[2].padStart(2, '0');
    let yr = parseInt(dateMatch[3], 10);
    if (yr > 1900 && yr < 2400) yr += 543;
    out.startDate = `${dd}/${mm}/${yr}`;
  }

  // 7. Bank code detection
  const bankPatterns: Array<{ code: string; rx: RegExp }> = [
    { code: 'KBANK', rx: /กสิกร|kbank|kasikorn|k-plus|kplus/i },
    { code: 'SCB', rx: /ไทยพาณิชย์|\bscb\b|แม่มณี/i },
    { code: 'BBL', rx: /กรุงเทพ|\bbbl\b|bangkok\s*bank|บัวหลวง/i },
    { code: 'KTB', rx: /กรุงไทย|\bktb\b|krungthai|เป๋าตัง/i },
    { code: 'BAY', rx: /กรุงศรี|\bbay\b|krungsri/i },
    { code: 'TTB', rx: /ทหารไทย|ธนชาต|\bttb\b|\btmb\b/i },
    { code: 'GSB', rx: /ออมสิน|\bgsb\b|mymo/i },
    { code: 'TrueMoney', rx: /ทรูมันนี่|truemoney/i },
    { code: 'PromptPay', rx: /พร้อมเพย์|promptpay/i },
  ];
  for (const bp of bankPatterns) {
    if (bp.rx.test(text)) {
      out.bankCode = bp.code;
      break;
    }
  }

  // 8. Bank account number (10-12 digits, excluding phone, nationalId, pin)
  const accCandidates = text.match(/\b\d{3}[-\s]?\d{1}[-\s]?\d{5}[-\s]?\d{1}\b|\b\d{10,12}\b/g) || [];
  for (const cand of accCandidates) {
    const d = cand.replace(/\D/g, '');
    if (d === phoneDigits || d === nidDigits || d === pinDigits) continue;
    if (d.length >= 10 && d.length <= 12) {
      out.accountNo = formatBankAccount(d);
      break;
    }
  }

  // 9. Name extraction
  const labeledName = text.match(/(?:ชื่อ(?:-นามสกุล)?|name|เจ้าของบัญชี)\s*[:：-]?\s*([^\n,|/0-9]{3,48})/i);
  if (labeledName) {
    out.fullName = labeledName[1]
      .replace(/\b(บัตร|ปปช|พิน|pin|เริ่มงาน|โทร|เบอร์|อีเมล|ธนาคาร|เลขบัญชี|เลขบช|ห้อง)\b.*$/i, '')
      .trim();
  } else {
    const honorificMatch = text.match(/((?:นาย|นางสาว|นาง|น\.ส\.|คุณ)\s*[ก-๙A-Za-z]+\s+[ก-๙A-Za-z]+)/);
    if (honorificMatch) {
      out.fullName = honorificMatch[1].trim();
    } else {
      const lines = text
        .split(/[\n,]+/)
        .map((s) => s.trim())
        .filter(Boolean);
      for (const ln of lines) {
        if (/@|\d{4,}|กสิกร|ไทยพาณิชย์|กรุงเทพ|กรุงไทย|กรุงศรี|ออมสิน|ttb|scb|kbank|bbl|ktb|พิน|pin/i.test(ln)) continue;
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
  defaultRoom = 'CE44',
  onToast,
  onBanksUpdated,
}) => {
  const [rawPaste, setRawPaste] = useState<string>('');
  const [fullName, setFullName] = useState<string>('');
  const [nationalId, setNationalId] = useState<string>('');
  const [phone, setPhone] = useState<string>('');
  const [email, setEmail] = useState<string>('');
  const [pinCode, setPinCode] = useState<string>('');
  const [showPin, setShowPin] = useState<boolean>(false);

  const [bankCode, setBankCode] = useState<string>('KBANK');
  const [accountNo, setAccountNo] = useState<string>('');
  const [roomCode, setRoomCode] = useState<string>(defaultRoom || 'CE44');
  const [startDate] = useState<string>(() => getTodayThaiBuddhistDate());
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
    const seed = `${roomCode}-${fullName || 'VIP'}-${accountNo || '0000'}`;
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

  const [registrySearch, setRegistrySearch] = useState<string>('');

  const filteredRegistry = useMemo(() => {
    const q = registrySearch.trim().toLowerCase();
    if (!q) return registry;
    return registry.filter((rec) =>
      [rec.fullName, rec.nationalId, rec.phone, rec.email, rec.accountNo, rec.bankCode, rec.room, rec.cardId]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q))
    );
  }, [registry, registrySearch]);

  const handleExportMembersCsv = useCallback(() => {
    if (registry.length === 0) {
      notify('⚠️ ยังไม่มีรายชื่อสมาชิกสำหรับส่งออก');
      return;
    }
    const escCsv = (val: unknown) => `"${String(val ?? '').replace(/"/g, '""')}"`;
    const headers = [
      'รหัสบัตร',
      'รหัสห้อง',
      'ชื่อ-นามสกุล',
      'เลขบัตรประชาชน',
      'เบอร์โทรศัพท์',
      'อีเมล',
      'รหัส PIN',
      'ธนาคาร',
      'เลขที่บัญชี',
      'เวลาที่ลงทะเบียน',
    ];
    const rows = registry.map((r) =>
      [
        r.cardId,
        r.room,
        r.fullName,
        r.nationalId || '',
        r.phone || '',
        r.email || '',
        r.pinCode || '',
        `${r.bankCode} (${r.bankName || r.bankCode})`,
        r.accountNo || '',
        r.createdAt || '',
      ]
        .map(escCsv)
        .join(',')
    );
    const csvContent = '\uFEFF' + [headers.map(escCsv).join(','), ...rows].join('\r\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ce-empire-members-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    notify(`📥 ส่งออกรายชื่อสมาชิก ${registry.length} รายการเป็นไฟล์ CSV เรียบร้อย!`);
  }, [registry, notify]);

  const handleSetMemberAsPin = useCallback(
    async (rec: PreRegistrationRecord) => {
      if (!rec.accountNo) {
        notify('⚠️ สมาชิกรายนี้ยังไม่มีเลขบัญชีสำหรับตั้ง PIN');
        return;
      }
      try {
        const res = await fetch('/api/dashboard/pin', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            code: rec.bankCode,
            name: `${rec.bankName || rec.bankCode} (${rec.bankCode})`,
            account: rec.accountNo,
            holder: rec.fullName,
            sendToTelegram: true,
            pinInTelegram: true,
          }),
        });
        const data = await res.json();
        if (res.ok && data.ok) {
          if (onBanksUpdated) onBanksUpdated();
          notify(`📌 ตั้งบัญชีของ ${rec.fullName} (${rec.bankCode} ${rec.accountNo}) เป็น PIN ห้องและปักหมุดใน Telegram แล้ว!`);
        } else {
          notify('❌ ไม่สามารถตั้งบัญชี PIN ได้ กรุณาลองอีกครั้ง');
        }
      } catch {
        notify('❌ เชื่อมต่อเซิร์ฟเวอร์ไม่สำเร็จ');
      }
    },
    [notify, onBanksUpdated]
  );

  useEffect(() => {
    void fetchRegistry();
  }, [fetchRegistry]);

  // Draw 960x580 Canvas VIP Member / Account Card (Name, National ID, Phone, Email, PIN, Bank + Account — No Role menu)
  const drawCard = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const W = 960;
    const H = 580;
    ctx.clearRect(0, 0, W, H);

    const bgGrad = ctx.createRadialGradient(W * 0.82, H * 0.12, 40, W * 0.5, H * 0.5, W * 0.85);
    bgGrad.addColorStop(0, '#1e190b');
    bgGrad.addColorStop(0.52, '#071326');
    bgGrad.addColorStop(1, '#040914');
    drawRoundedRect(ctx, 0, 0, W, H, 28);
    ctx.fillStyle = bgGrad;
    ctx.fill();

    // Luxury Gold Outer Frame
    drawRoundedRect(ctx, 16, 16, W - 32, H - 32, 22);
    const borderGrad = ctx.createLinearGradient(0, 0, W, H);
    borderGrad.addColorStop(0, 'rgba(240, 215, 123, 0.9)');
    borderGrad.addColorStop(0.5, 'rgba(63, 224, 255, 0.45)');
    borderGrad.addColorStop(1, 'rgba(212, 175, 55, 0.9)');
    ctx.lineWidth = 2.2;
    ctx.strokeStyle = borderGrad;
    ctx.stroke();

    // Subtle Royal Crown Watermark
    ctx.save();
    ctx.globalAlpha = 0.05;
    ctx.fillStyle = '#f6e08d';
    ctx.font = '800 180px system-ui, sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText('👑', W - 46, H - 48);
    ctx.restore();

    // Header Bar
    drawCeEmpireCrest(ctx, 74, 72, 28);

    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = '#f0d77b';
    ctx.font = '800 28px "Space Grotesk", "Noto Sans Thai", sans-serif';
    ctx.fillText('CE EMPIRE · VIP BLACK PASS', 116, 68);

    ctx.fillStyle = '#3fe0ff';
    ctx.font = '700 12.5px "Space Grotesk", "Noto Sans Thai", sans-serif';
    ctx.fillText(`OFFICIAL REGISTERED MEMBER  ·  ${cardSerial}`, 116, 90);

    // 24K Gold EMV Smart Chip
    const emvX = W - 320;
    const emvY = 48;
    const emvW = 54;
    const emvH = 36;
    const chipGrad = ctx.createLinearGradient(emvX, emvY, emvX + emvW, emvY + emvH);
    chipGrad.addColorStop(0, '#fff2b2');
    chipGrad.addColorStop(0.5, '#d8af43');
    chipGrad.addColorStop(1, '#9a6f14');
    drawRoundedRect(ctx, emvX, emvY, emvW, emvH, 8);
    ctx.fillStyle = chipGrad;
    ctx.fill();
    ctx.strokeStyle = 'rgba(27, 19, 4, 0.55)';
    ctx.lineWidth = 1.2;
    ctx.strokeRect(emvX + 13, emvY + 8, emvW - 26, emvH - 16);

    // Top-Right Verified Badge
    const badgeW = 200;
    const badgeH = 36;
    const badgeX = W - 48 - badgeW;
    const badgeY = 48;
    drawRoundedRect(ctx, badgeX, badgeY, badgeW, badgeH, 18);
    ctx.fillStyle = 'rgba(68, 216, 149, 0.15)';
    ctx.fill();
    ctx.lineWidth = 1.4;
    ctx.strokeStyle = 'rgba(68, 216, 149, 0.75)';
    ctx.stroke();

    ctx.fillStyle = '#44d895';
    ctx.font = '700 13px "Space Grotesk", "Noto Sans Thai", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('● VERIFIED VIP', badgeX + badgeW / 2, badgeY + 23);

    // Header Divider
    ctx.fillStyle = 'rgba(212, 175, 55, 0.48)';
    ctx.fillRect(48, 118, W - 96, 1.5);

    // Left Profile Avatar + Room + PIN Box
    const avatarBoxX = 52;
    const avatarBoxY = 144;
    const avatarBoxW = 236;
    const avatarBoxH = 356;
    drawRoundedRect(ctx, avatarBoxX, avatarBoxY, avatarBoxW, avatarBoxH, 20);
    ctx.fillStyle = 'rgba(6, 16, 32, 0.88)';
    ctx.fill();
    ctx.lineWidth = 1.4;
    ctx.strokeStyle = 'rgba(212, 175, 55, 0.45)';
    ctx.stroke();

    const cx = avatarBoxX + avatarBoxW / 2;
    const cy = avatarBoxY + 116;
    const avatarR = 76;

    ctx.beginPath();
    ctx.arc(cx, cy, avatarR + 6, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(240, 215, 123, 0.8)';
    ctx.lineWidth = 2.4;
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
      drawCeEmpireCrest(ctx, cx, cy, 52);
    }

    // Room Chip
    const chipW = 190;
    const chipX = cx - chipW / 2;
    drawRoundedRect(ctx, chipX, avatarBoxY + 220, chipW, 36, 12);
    ctx.fillStyle = 'rgba(63, 224, 255, 0.14)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(63, 224, 255, 0.5)';
    ctx.lineWidth = 1.2;
    ctx.stroke();
    ctx.textAlign = 'center';
    ctx.fillStyle = '#3fe0ff';
    ctx.font = '700 14px "Space Grotesk", sans-serif';
    ctx.fillText(`ROOM · ${(roomCode || 'CE44').toUpperCase()}`, cx, avatarBoxY + 243);

    // PIN Box inside Left Panel
    drawRoundedRect(ctx, chipX, avatarBoxY + 268, chipW, 66, 12);
    ctx.fillStyle = 'rgba(8, 18, 34, 0.95)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(212, 175, 55, 0.5)';
    ctx.stroke();
    ctx.fillStyle = '#9fb4cc';
    ctx.font = '600 11.5px "Noto Sans Thai", sans-serif';
    ctx.fillText('รหัส PIN (PIN CODE)', cx, avatarBoxY + 291);
    ctx.fillStyle = '#f0d77b';
    ctx.font = '800 20px "Space Grotesk", monospace';
    ctx.fillText(pinCode.trim() ? (showPin ? pinCode.trim() : '•'.repeat(pinCode.trim().length)) : '—', cx, avatarBoxY + 320);

    // Right Details Section (Name, Bank+Account, National ID, Phone, Email)
    const rightX = 316;
    const rightW = W - rightX - 48;

    ctx.textAlign = 'left';
    ctx.fillStyle = 'rgba(244, 247, 250, 0.58)';
    ctx.font = '600 12px "Noto Sans Thai", "Space Grotesk", sans-serif';
    ctx.fillText('👤 ชื่อ - นามสกุล (FULL NAME)', rightX, 166);

    const displayName = fullName.trim() || 'รอระบุชื่อ - นามสกุล';
    ctx.fillStyle = fullName.trim() ? '#f4f7fa' : 'rgba(244, 247, 250, 0.42)';
    ctx.font = '800 31px "Noto Sans Thai", "Space Grotesk", sans-serif';
    ctx.fillText(truncateText(ctx, displayName, rightW), rightX, 204);

    // Bank + Account Box
    drawRoundedRect(ctx, rightX, 222, rightW, 86, 15);
    ctx.fillStyle = 'rgba(6, 16, 32, 0.94)';
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = 'rgba(63, 224, 255, 0.42)';
    ctx.stroke();

    ctx.fillStyle = '#9fb4cc';
    ctx.font = '600 12.5px "Noto Sans Thai", "Space Grotesk", sans-serif';
    ctx.fillText(`🏦 ธนาคาร: ${selectedBank.thaiName} (${selectedBank.code})`, rightX + 18, 249);

    const displayAcc = accountNo.trim() || 'XXX-X-XXXXX-X';
    ctx.fillStyle = accountNo.trim() ? '#3fe0ff' : 'rgba(63, 224, 255, 0.45)';
    ctx.font = '800 29px "Space Grotesk", monospace';
    ctx.fillText(truncateText(ctx, `💳 ${displayAcc}`, rightW - 36), rightX + 18, 290);

    // National ID Row
    drawRoundedRect(ctx, rightX, 320, rightW, 56, 13);
    ctx.fillStyle = 'rgba(6, 16, 32, 0.82)';
    ctx.fill();
    ctx.lineWidth = 1.2;
    ctx.strokeStyle = 'rgba(212, 175, 55, 0.35)';
    ctx.stroke();
    ctx.fillStyle = '#8fa6c0';
    ctx.font = '600 11.5px "Noto Sans Thai", "Space Grotesk", sans-serif';
    ctx.fillText('🪪 เลขบัตรประชาชน (NATIONAL ID)', rightX + 16, 341);
    ctx.fillStyle = '#f0d77b';
    ctx.font = '700 17.5px "Space Grotesk", monospace';
    ctx.fillText(truncateText(ctx, nationalId.trim() || '-', rightW - 32), rightX + 16, 365);

    // Phone + Date Grid
    const colW = (rightW - 14) / 2;
    drawRoundedRect(ctx, rightX, 388, colW, 54, 13);
    ctx.fillStyle = 'rgba(6, 16, 32, 0.82)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(63, 224, 255, 0.22)';
    ctx.stroke();
    ctx.fillStyle = '#8fa6c0';
    ctx.font = '600 11px "Noto Sans Thai", sans-serif';
    ctx.fillText('📱 เบอร์โทรศัพท์ (PHONE)', rightX + 16, 408);
    ctx.fillStyle = '#f4f7fa';
    ctx.font = '700 16px "Space Grotesk", sans-serif';
    ctx.fillText(truncateText(ctx, phone.trim() || '-', colW - 28), rightX + 16, 431);

    const col2X = rightX + colW + 14;
    drawRoundedRect(ctx, col2X, 388, colW, 54, 13);
    ctx.fillStyle = 'rgba(6, 16, 32, 0.82)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(63, 224, 255, 0.22)';
    ctx.stroke();
    ctx.fillStyle = '#8fa6c0';
    ctx.font = '600 11px "Noto Sans Thai", sans-serif';
    ctx.fillText('🗓️ วันที่ลงทะเบียน', col2X + 16, 408);
    ctx.fillStyle = '#f4f7fa';
    ctx.font = '700 16px "Space Grotesk", sans-serif';
    ctx.fillText(truncateText(ctx, startDate, colW - 28), col2X + 16, 431);

    // Email Full-Width Row
    drawRoundedRect(ctx, rightX, 452, rightW, 48, 13);
    ctx.fillStyle = 'rgba(6, 16, 32, 0.82)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(63, 224, 255, 0.22)';
    ctx.stroke();
    ctx.fillStyle = '#8fa6c0';
    ctx.font = '600 11px "Noto Sans Thai", sans-serif';
    ctx.fillText('✉️ อีเมล (EMAIL)', rightX + 16, 470);
    ctx.fillStyle = '#f4f7fa';
    ctx.font = '600 14.5px "Space Grotesk", sans-serif';
    ctx.fillText(truncateText(ctx, email.trim() || '-', rightW - 32), rightX + 16, 490);

    // Footer
    ctx.fillStyle = 'rgba(63, 224, 255, 0.16)';
    ctx.fillRect(48, 518, W - 96, 1);
    ctx.textAlign = 'left';
    ctx.fillStyle = '#44d895';
    ctx.font = '600 11.5px "Space Grotesk", sans-serif';
    ctx.fillText('CE EMPIRE VAULT · VERIFIED MEMBER & ACCOUNT REGISTRY', 52, 542);
  }, [
    fullName,
    nationalId,
    phone,
    email,
    pinCode,
    showPin,
    roomCode,
    startDate,
    selectedBank,
    accountNo,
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
      notify('⚠️ กรุณาวางข้อความในช่องก่อนกดแกะข้อมูล');
      return;
    }
    const parsed = autoParsePreRegText(rawPaste);
    let count = 0;
    if (parsed.fullName) {
      setFullName(parsed.fullName);
      count++;
    }
    if (parsed.nationalId) {
      setNationalId(parsed.nationalId);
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
    if (parsed.pinCode) {
      setPinCode(parsed.pinCode);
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
    if (parsed.roomCode) {
      setRoomCode(parsed.roomCode);
      count++;
    }
    if (count > 0) {
      notify(`⚡ แกะข้อมูลอัตโนมัติสำเร็จ ${count} ช่อง`);
    } else {
      notify('⚠️ ไม่พบรูปแบบข้อมูลที่แกะได้ กรุณากรอกในช่องโดยตรง');
    }
  };

  const handleFillSample = () => {
    const sampleRaw = `ชื่อ นายกิตติพงศ์ อัศวเมธี\nบัตร ปปช 1-1004-00852-39-1\nเบอร์ 089-456-7890\nอีเมล kittipong.vip@ceempire.co\nพิน 789456\nกสิกรไทย 094-2-88412-9\nห้อง ${roomCode || 'CE44'}`;
    setRawPaste(sampleRaw);
    setFullName('นายกิตติพงศ์ อัศวเมธี');
    setNationalId('1-1004-00852-39-1');
    setPhone('089-456-7890');
    setEmail('kittipong.vip@ceempire.co');
    setPinCode('789456');
    setBankCode('KBANK');
    setAccountNo('094-2-88412-9');
    notify('✨ เติมข้อมูลตัวอย่างครบทั้ง 6 ช่องแล้ว');
  };

  const handleResetForm = () => {
    setRawPaste('');
    setFullName('');
    setNationalId('');
    setPhone('');
    setEmail('');
    setPinCode('');
    setBankCode('KBANK');
    setAccountNo('');
    setRoomCode(defaultRoom || 'CE44');
    avatarImgRef.current = null;
    setAvatarDataUrl(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
    setVipStep(1);
    notify('🗑️ ล้างข้อมูลฟอร์มเรียบร้อย');
  };

  const botMessageText = useMemo(() => {
    return [
      `🪪 CE VAULT · ข้อมูลสมัครลงทะเบียน (${cardSerial})`,
      `━━━━━━━━━━━━━━━━━━`,
      `👤 ชื่อ-นามสกุล: ${fullName.trim() || '-'}`,
      `🪪 เลขบัตร ปปช: ${nationalId.trim() || '-'}`,
      `📱 เบอร์โทร: ${phone.trim() || '-'}`,
      `✉️ อีเมล: ${email.trim() || '-'}`,
      `🔐 รหัส PIN: ${pinCode.trim() || '-'}`,
      `🏦 ธนาคาร: ${selectedBank.code} (${selectedBank.thaiName})`,
      `🔢 เลขบัญชี: ${accountNo.trim() || '-'}`,
      `🏠 รหัสห้อง: ${(roomCode || 'CE44').toUpperCase()}`,
      `━━━━━━━━━━━━━━━━━━`,
      `✅ VERIFIED · CE EMPIRE`,
    ].join('\n');
  }, [cardSerial, fullName, nationalId, phone, email, pinCode, selectedBank, accountNo, roomCode]);

  const jsonApiText = useMemo(() => {
    const payload = {
      type: 'member_registration',
      version: '2.0',
      cardId: cardSerial,
      room: (roomCode || 'CE44').toUpperCase(),
      fullName: fullName.trim() || null,
      nationalId: nationalId.trim() || null,
      phone: phone.trim() || null,
      email: email.trim() || null,
      pinCode: pinCode.trim() || null,
      payoutBank: {
        code: selectedBank.code,
        thaiName: selectedBank.thaiName,
        accountNo: accountNo.trim() || null,
      },
    };
    return JSON.stringify(payload, null, 2);
  }, [cardSerial, roomCode, fullName, nationalId, phone, email, pinCode, selectedBank, accountNo]);

  const handleCopyOutput = async () => {
    const targetText = outputTab === 'bot' ? botMessageText : jsonApiText;
    try {
      await navigator.clipboard.writeText(targetText);
      notify(outputTab === 'bot' ? '📋 คัดลอกข้อความส่งบอทเรียบร้อย' : '📋 คัดลอก JSON API เรียบร้อย');
    } catch {
      notify('⚠️ กรุณาคลุมดำเพื่อคัดลอก');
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
    link.download = `CE-ID-${(roomCode || 'CE44').toUpperCase()}-${safeSlug || 'MEMBER'}.png`;
    link.href = canvas.toDataURL('image/png');
    link.click();
    notify('⬇️ ดาวน์โหลดบัตรสมาชิก PNG (960×580) สำเร็จ');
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
          room: (roomCode || 'CE44').toUpperCase(),
          fullName: fullName.trim(),
          nationalId: nationalId.trim(),
          pinCode: pinCode.trim(),
          startDate,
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
          notify('🚀 บันทึกและส่งบัตรสมาชิกเข้าห้อง Telegram สำเร็จ!');
        } else {
          notify(`✅ บันทึกเข้าระบบแล้ว (Telegram: ${data.telegram?.description || 'ยังไม่ได้เชื่อมห้องแชท'})`);
        }
      } else {
        notify('✅ บันทึกข้อมูลลงทะเบียนเข้าระบบแล้ว');
      }
    } catch {
      notify('❌ ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์ได้ แต่ยังดาวน์โหลดบัตร PNG และคัดลอกข้อความได้ปกติ');
    } finally {
      setSendingTg(false);
    }
  };

  const handleLoadRecord = (rec: PreRegistrationRecord) => {
    setFullName(rec.fullName || '');
    setNationalId(rec.nationalId || '');
    setPinCode(rec.pinCode || '');
    setRoomCode(rec.room || defaultRoom || 'CE44');
    setBankCode(rec.bankCode || 'KBANK');
    setAccountNo(rec.accountNo || '');
    setPhone(rec.phone || '');
    setEmail(rec.email || '');
    notify(`🪪 โหลดข้อมูลของ ${rec.fullName} แล้ว`);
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
            <div style={{ fontSize: '13.5px', fontWeight: 800 }}>ฟอร์มสมัคร VIP (ครบ 6 ช่อง)</div>
            <div style={{ fontSize: '11px', color: 'rgba(255,246,214,0.78)' }}>ชื่อ · ปปช · เบอร์ · อีเมล · พิน · เลขบช</div>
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
            <div style={{ fontSize: '11px', color: '#3fe0ff' }}>วางข้อความเพื่อเติมทั้ง 6 ช่อง</div>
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
        {/* ── LEFT COLUMN: THAI VIP BLACK & GOLD 2-STEP SIGNUP MODAL (NO ROLE MENU) ── */}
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
                  ⚡ แกะข้อมูลแชทอัตโนมัติ (ชื่อ · ปปช · เบอร์ · อีเมล · พิน · เลขบช)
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
                placeholder="วางข้อความ เช่น: นายสมชาย ใจดี ปปช 1-1004-00852-39-1 โทร 089-123-4567 somchai@email.com พิน 789456 กสิกร 094-2-88412-9"
                style={{
                  width: '100%',
                  background: '#061020',
                  border: '1px solid rgba(63, 224, 255, 0.28)',
                  borderRadius: '10px',
                  padding: '10px 12px',
                  color: '#f4f7fa',
                  fontSize: '13.5px',
                  resize: 'vertical',
                  minHeight: '76px',
                  outline: 'none',
                }}
              />

              <button
                type="button"
                onClick={handleSmartParse}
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
                ⚡ แกะข้อมูลลงฟอร์มอัตโนมัติ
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
              <button
                type="button"
                onClick={handleResetForm}
                style={{
                  background: 'rgba(255,255,255,0.06)',
                  border: '1px solid rgba(255,255,255,0.16)',
                  color: '#d1d5db',
                  borderRadius: '999px',
                  padding: '3px 9px',
                  fontSize: '11px',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                ล้างค่า
              </button>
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
                  🪪 1. ข้อมูลส่วนตัว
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
                  🏦 2. ข้อมูลบัญชี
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

            {/* STEP 1: ข้อมูลส่วนตัว (ชื่อ, บัตร ปปช, เบอร์, อีเมล, พิน) */}
            {vipStep === 1 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '13px' }}>
                <div>
                  <label style={vipLabelStyle}>👤 ชื่อ - นามสกุล *</label>
                  <input
                    type="text"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="กรอกชื่อ - นามสกุลจริง"
                    style={whiteInputStyle}
                  />
                </div>

                <div>
                  <label style={vipLabelStyle}>🪪 เลขบัตรประชาชน (13 หลัก) *</label>
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={17}
                    value={nationalId}
                    onChange={(e) => setNationalId(e.target.value)}
                    onBlur={() => setNationalId((prev) => formatNationalId(prev))}
                    placeholder="X-XXXX-XXXXX-XX-X"
                    style={whiteInputStyle}
                  />
                </div>

                <div>
                  <label style={vipLabelStyle}>📱 เบอร์โทรศัพท์ *</label>
                  <input
                    type="tel"
                    inputMode="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    onBlur={() => setPhone((prev) => formatThaiPhone(prev))}
                    placeholder="08X-XXX-XXXX"
                    style={whiteInputStyle}
                  />
                </div>

                <div>
                  <label style={vipLabelStyle}>✉️ อีเมล *</label>
                  <input
                    type="email"
                    inputMode="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="example@email.com"
                    style={whiteInputStyle}
                  />
                </div>

                <div>
                  <label style={vipLabelStyle}>🔐 รหัส PIN *</label>
                  <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
                    <input
                      type={showPin ? 'text' : 'password'}
                      inputMode="numeric"
                      maxLength={8}
                      value={pinCode}
                      onChange={(e) => setPinCode(e.target.value)}
                      placeholder="ตั้งรหัส PIN 6 หลัก"
                      style={{ ...whiteInputStyle, paddingRight: '46px', letterSpacing: pinCode ? '2px' : 'normal' }}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPin((v) => !v)}
                      aria-label="แสดงหรือซ่อนรหัส PIN"
                      style={{
                        position: 'absolute',
                        right: '10px',
                        width: '32px',
                        height: '32px',
                        border: 0,
                        background: 'transparent',
                        color: '#1f2937',
                        cursor: 'pointer',
                        display: 'grid',
                        placeItems: 'center',
                      }}
                    >
                      <svg width="21" height="21" viewBox="0 0 24 24" fill="currentColor">
                        <path d="M12 4.5C7 4.5 2.73 7.61 1 12c1.73 4.39 6 7.5 11 7.5s9.27-3.11 11-7.5c-1.73-4.39-6-7.5-11-7.5zm0 12.5c-2.76 0-5-2.24-5-5s2.24-5 5-5 5 2.24 5 5-2.24 5-5 5zm0-8c-1.66 0-3 1.34-3 3s1.34 3 3 3 3-1.34 3-3-1.34-3-3-3z" />
                      </svg>
                    </button>
                  </div>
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
                  ➡️ ถัดไป
                </button>
              </div>
            )}

            {/* STEP 2: ข้อมูลบัญชี (ธนาคาร + เลขบัญชี + รหัสห้อง — ไม่มีเมนูตำแหน่ง) */}
            {vipStep === 2 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                <div>
                  <label style={vipLabelStyle}>🏦 เลือกธนาคารรับยอด *</label>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: '8px' }}>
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
                  <label style={vipLabelStyle}>💳 เลขที่บัญชีธนาคาร *</label>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={accountNo}
                    onChange={(e) => setAccountNo(e.target.value)}
                    onBlur={() => setAccountNo((prev) => formatBankAccount(prev))}
                    placeholder="กรอกเลขบัญชีธนาคาร"
                    style={whiteInputStyle}
                  />
                </div>

                <div>
                  <label style={vipLabelStyle}>🏷️ รหัสผู้แนะนำ / รหัสห้อง (ถ้ามี)</label>
                  <input
                    type="text"
                    value={roomCode}
                    onChange={(e) => setRoomCode(e.target.value.toUpperCase())}
                    placeholder="เช่น CE44"
                    style={whiteInputStyle}
                  />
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
                  🔄 ซิงก์เลขบัญชีนี้เข้าคลังบัญชีของโต๊ะแลกเปลี่ยนอัตโนมัติ
                </label>

                <div style={{ display: 'grid', gridTemplateColumns: '112px 1fr', gap: '10px', marginTop: '4px' }}>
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
                    ⬅️ ย้อนกลับ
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
                    {sendingTg ? '⏳ กำลังส่งบัตร...' : '✅ ยืนยันการสมัคร & ส่งเข้าบอท'}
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
                  🪪 บัตรสมาชิก / เจ้าของบัญชี (Live Preview)
                </div>
                <div style={{ fontSize: '11.5px', color: 'rgba(244, 247, 250, 0.58)' }}>
                  แสดงข้อมูลครบ: ชื่อ · เลขบัตร ปปช · เบอร์ · อีเมล · พิน · เลขบัญชี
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
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '12px', flexWrap: 'wrap', gap: '10px' }}>
            <div>
              <div style={{ fontSize: '15px', fontWeight: 800, color: '#f4f7fa' }}>
                🗂️ รายชื่อสมาชิก VIP ที่ลงทะเบียนแล้ว ({filteredRegistry.length}/{registry.length} รายการ)
              </div>
              <div style={{ fontSize: '11.5px', color: 'rgba(244, 247, 250, 0.55)', marginTop: '2px' }}>
                คลิกที่รายชื่อเพื่อออกบัตรซ้ำ · กด <b>📌 ตั้ง PIN</b> เพื่อปักหมุดบัญชีรับยอดเข้า Telegram ทันที
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              <input
                type="search"
                value={registrySearch}
                onChange={(e) => setRegistrySearch(e.target.value)}
                placeholder="🔍 ค้นหาชื่อ / บัญชี / เบอร์ / ปปช..."
                style={{
                  background: '#061020',
                  border: '1px solid rgba(63, 224, 255, 0.32)',
                  borderRadius: '10px',
                  padding: '7px 12px',
                  color: '#f4f7fa',
                  fontSize: '12.5px',
                  minWidth: '220px',
                  outline: 'none',
                }}
              />
              <button
                type="button"
                onClick={handleExportMembersCsv}
                style={{
                  background: 'linear-gradient(135deg, #d4af37 0%, #f0d77b 100%)',
                  border: '1px solid #fff2b2',
                  color: '#061020',
                  borderRadius: '10px',
                  padding: '7px 13px',
                  fontSize: '12px',
                  fontWeight: 800,
                  cursor: 'pointer',
                }}
              >
                📥 ส่งออก CSV (Excel)
              </button>
            </div>
          </div>

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fill, minmax(310px, 1fr))',
              gap: '10px',
            }}
          >
            {filteredRegistry.slice(0, 24).map((rec) => (
              <div
                key={rec.id}
                style={{
                  background: '#061020',
                  border: '1px solid rgba(63, 224, 255, 0.22)',
                  borderRadius: '12px',
                  padding: '12px 14px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '8px',
                }}
              >
                <div
                  onClick={() => handleLoadRecord(rec)}
                  style={{ cursor: 'pointer', flex: 1, minWidth: 0 }}
                  title="คลิกเพื่อโหลดข้อมูลขึ้นบัตร"
                >
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                    <div style={{ fontSize: '13.5px', fontWeight: 800, color: '#f0d77b', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {rec.fullName}
                    </div>
                    <span style={{ fontSize: '10.5px', color: 'rgba(244, 247, 250, 0.5)', flexShrink: 0 }}>
                      {rec.room} · {rec.createdAt}
                    </span>
                  </div>
                  <div style={{ fontSize: '12px', fontWeight: 700, color: '#3fe0ff', marginTop: '4px', fontFamily: "'Space Mono', monospace" }}>
                    🏦 {rec.bankCode} · {rec.accountNo || '-'}
                  </div>
                  <div style={{ fontSize: '11.5px', color: 'rgba(244, 247, 250, 0.78)', marginTop: '3px', fontFamily: "'Space Mono', 'Noto Sans Thai', monospace" }}>
                    🪪 ปปช: {rec.nationalId || '-'} · 🔐 PIN: {rec.pinCode || '-'}
                  </div>
                  <div style={{ fontSize: '11.5px', color: 'rgba(244, 247, 250, 0.65)', marginTop: '2px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    📱 {rec.phone || '-'} · ✉️ {rec.email || '-'}
                  </div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px', borderTop: '1px solid rgba(63, 224, 255, 0.12)', paddingTop: '8px', flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    onClick={() => void handleSetMemberAsPin(rec)}
                    style={{
                      background: 'rgba(212, 175, 55, 0.16)',
                      border: '1px solid rgba(240, 215, 123, 0.5)',
                      color: '#f0d77b',
                      borderRadius: '8px',
                      padding: '4px 10px',
                      fontSize: '11.5px',
                      fontWeight: 700,
                      cursor: 'pointer',
                    }}
                    title="ตั้งบัญชีนี้เป็น PIN รับเงินและปักหมุดใน Telegram ทันที"
                  >
                    📌 ตั้ง PIN ห้อง
                  </button>
                  <div style={{ display: 'flex', gap: '6px' }}>
                    <button
                      type="button"
                      onClick={async () => {
                        const copyBlock = [
                          `👤 ชื่อ-นามสกุล: ${rec.fullName}`,
                          `🪪 เลขบัตร ปปช: ${rec.nationalId || '-'}`,
                          `📱 เบอร์โทร: ${rec.phone || '-'}`,
                          `✉️ อีเมล: ${rec.email || '-'}`,
                          `🔐 รหัส PIN: ${rec.pinCode || '-'}`,
                          `🏦 ธนาคาร: ${rec.bankCode} (${rec.bankName || rec.bankCode})`,
                          `💳 เลขบัญชี: ${rec.accountNo || '-'}`,
                          `🏷️ รหัสห้อง: ${rec.room}`,
                        ].join('\n');
                        try {
                          await navigator.clipboard.writeText(copyBlock);
                          notify(`📋 คัดลอกข้อมูลของ ${rec.fullName} ครบทั้ง 6 ช่องแล้ว`);
                        } catch {
                          /* ignore */
                        }
                      }}
                      style={{
                        background: 'rgba(63, 224, 255, 0.12)',
                        border: '1px solid rgba(63, 224, 255, 0.4)',
                        color: '#3fe0ff',
                        borderRadius: '8px',
                        padding: '4px 10px',
                        fontSize: '11.5px',
                        fontWeight: 700,
                        cursor: 'pointer',
                      }}
                      title="คัดลอกข้อมูลสมาชิกครบทุกช่อง"
                    >
                      📋 คัดลอกครบ
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeleteRecord(rec.id)}
                      style={{
                        background: 'transparent',
                        border: '1px solid rgba(240, 110, 134, 0.3)',
                        color: '#f06e86',
                        borderRadius: '8px',
                        padding: '4px 9px',
                        fontSize: '11.5px',
                        cursor: 'pointer',
                      }}
                      title="ลบรายการ"
                    >
                      ลบ
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
};
export default PreRegistrationView;
