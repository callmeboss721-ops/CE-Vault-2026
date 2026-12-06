/**
 * CE VAULT · Smart USDT (u) vs THB (บาท) Slip Classifier & Short/Over Reconciliation Cards
 * แยกแยะระหว่างสลิปเงินบาท (THB) กับสลิปคริปโต (USDT / u) อย่างเข้มงวด 100%:
 * - หากมี Mini-QR ธนาคารไทย หรือชื่อธนาคารไทย/พร้อมเพย์ (โดยไม่มีโทเคน USDT/USDC) -> เป็นยอดเงินบาท (THB) เท่านั้น
 * - หากเป็นสลิปคริปโต (USDT/USDC/TRC20/TRX/BEP20/ERC20/Withdraw/การถอน/การฝาก) -> เป็นยอดเหรียญ (u) เท่านั้น ห้ามปนเป็นเงินบาทเด็ดขาด
 * - คำนวณส่วนต่างจริง (ยอดต้องส่งรวม − ยอดส่งออกแล้ว) และแจ้งเตือนชัดเจนทุกครั้งว่า:
 *   • 🟠 ส่งขาดอีก X.XX USDT
 *   • 🟣 ส่งเกินไป +X.XX USDT
 *   • ✅ ส่งครบพอดี (0 USDT)
 */

import { escapeHtml, fmtClean } from "../../ce-vault/src/ce-vault-messages";

const FOOTER_LINE = "◈ <i>CE VAULT · Automated OTC Desk</i>";

const THAI_BANK_ONLY_RE =
  /(?:โอนเงินสำเร็จ|รายการสำเร็จ|รับโอนเงิน|จ่ายบิลสำเร็จ|เติมเงินสำเร็จ|พร้อมเพย์|PromptPay|กสิกรไทย|ไทยพาณิชย์|กรุงไทย|กรุงเทพ|กรุงศรี|ทหารไทยธนชาต|ออมสิน|ธ\.ก\.ส\.|เกียรตินาคิน|ยูโอบี|ซีไอเอ็มบี|ทิสโก้|ทรูมันนี่|K\s*PLUS|SCB\s*EASY|Krungthai\s*NEXT|Bualuang|ttb\s*touch|MyMo)/i;

const CRYPTO_TOKEN_RE = /\b(USDT|USDC|U5DT|US0T|USD7|TRC20|TRC-20|BEP20|BEP-20|ERC20|ERC-20|TXID|TXHASH)\b/i;
const CRYPTO_NET_RE = /\bNetwork\b[\s\S]{0,40}\b(TRX|TRON|TRC20|BSC|BNB|BEP20|ERC20|ETH|SOL|SOLANA|TON)\b/i;
const CRYPTO_SCREEN_RE =
  /(?:รายละเอียดการถอน|ดำเนินการถอน|คำสังรอการอนุมัติ|กำลังรอการอนุมัติ|รายละเอียดการฝาก|withdrawal\s+details|withdraw\s+usdt|deposit\s+usdt)/i;

export interface ParseUsdtSlipOptions {
  /** หากตรวจพบ EMVCo Mini-QR ของธนาคารไทย จะถือเป็นสลิปเงินบาท 100% */
  isThaiSlipQr?: boolean;
  /** ห้องนี้มีบิลเงินบาทรอโอนเหรียญอยู่หรือไม่ */
  hasOpenRoomBills?: boolean;
  /** ผู้ส่งรูปเป็นแอดมินประจำห้องหรือไม่ */
  isSenderAdmin?: boolean;
}

export interface ParsedUsdtCryptoSlip {
  isUsdtSlip: boolean;
  direction: "OUT" | "IN";
  usdtAmount: number;
  feeUsdt?: number;
  network: string;
  toAddress?: string;
  txHash?: string;
  isPendingChain: boolean;
}

function normalizeCryptoNetwork(rawNet: string, fallbackAddr = ""): string {
  const u = String(rawNet || "").trim().toUpperCase();
  if (u === "TRX" || u === "TRON" || u === "TRC20" || u === "TRC-20") return "TRC20";
  if (u === "BSC" || u === "BNB" || u === "BEP20" || u === "BEP-20") return "BEP20";
  if (u === "ETH" || u === "ETHEREUM" || u === "ERC20" || u === "ERC-20") return "ERC20";
  if (u === "SOL" || u === "SOLANA") return "SOLANA";
  if (u === "MATIC" || u === "POLYGON") return "POLYGON";
  if (u === "ARB" || u === "ARBITRUM") return "ARBITRUM";
  if (u === "OP" || u === "OPTIMISM") return "OPTIMISM";
  if (u === "TON") return "TON";
  if (fallbackAddr.startsWith("0x")) return "BEP20";
  return "TRC20";
}

function extractDestinationAddress(raw: string): string | undefined {
  const tronDirect = raw.match(/\b(T[1-9A-HJ-NP-Za-km-z]{33})\b/);
  if (tronDirect) return tronDirect[1];

  const evmDirect = raw.match(/\b(0x[a-fA-F0-9]{40})\b(?![a-fA-F0-9])/);
  if (evmDirect) return evmDirect[1];

  const addrSection = raw.match(/(?:A[dg]dress|ddress|ปลายทาง|ผู้รับ|To)[:\s]+([\s\S]{18,95})/i);
  if (addrSection) {
    const tokens = addrSection[1]
      .split(/\s+/)
      .map((t) => t.replace(/[^a-zA-Z0-9]/g, ""))
      .filter(Boolean);
    let joined = "";
    for (const tok of tokens) {
      if (/^(Network|TxID|TxHash|Fee|Amount|USDT|USDC|TRX|TRC20|BEP20)$/i.test(tok)) break;
      joined += tok;
      const tronCandidate = joined.match(/(T[1-9A-HJ-NP-Za-km-z]{33})/);
      if (tronCandidate) return tronCandidate[1];
      const evmCandidate = joined.match(/(0x[a-fA-F0-9]{40})/);
      if (evmCandidate) return evmCandidate[1];
      if (joined.length > 52) break;
    }
  }
  return undefined;
}

function extractCryptoTxHash(raw: string): string | undefined {
  const direct = raw.match(/\b(0x[a-fA-F0-9]{64}|[a-fA-F0-9]{64})\b/);
  if (direct) return direct[1];

  const txSection = raw.match(/(?:TxID|TxHash|Transaction\s*ID|Hash)[:\s]+([\s\S]{32,110})/i);
  if (txSection) {
    const compact = txSection[1].replace(/\s+/g, "");
    const m = compact.match(/^(0x[a-fA-F0-9]{64}|[a-fA-F0-9]{64})/);
    if (m) return m[1];
  }
  return undefined;
}

/**
 * ตรวจว่าภาพนี้เป็นหน้าจอธุรกรรมคริปโตชัดเจนหรือไม่ (ป้องกันไม่ให้หลุดไปอ่านเป็นเงินบาทเมื่อภาพเบลอ)
 */
export function hasCryptoSlipIndicators(ocrText: string, isThaiSlipQr = false): boolean {
  if (isThaiSlipQr) return false;
  const raw = String(ocrText || "");
  if (!raw.trim()) return false;
  if (THAI_BANK_ONLY_RE.test(raw) && !CRYPTO_TOKEN_RE.test(raw)) return false;
  return (
    CRYPTO_TOKEN_RE.test(raw) ||
    CRYPTO_NET_RE.test(raw) ||
    CRYPTO_SCREEN_RE.test(raw) ||
    Boolean(extractDestinationAddress(raw))
  );
}

function normalizeOcrCryptoAmounts(str: string): string {
  return str
    .replace(/([0-9Oo][0-9Oo,]*(?:\.[0-9Oo]{1,6})?)(?=\s*(?:USDT|USDC)\b)/gi, (numToken) =>
      /\d/.test(numToken) ? numToken.replace(/[Oo]/g, "0") : numToken
    )
    .replace(
      /((?:Amount|จำนวน|ยอดโอน)[:\s]+[−–+-]?\s*)([0-9Oo][0-9Oo,]*(?:\.[0-9Oo]{1,6})?)/gi,
      (_, p1, numToken) => (/\d/.test(numToken) ? p1 + numToken.replace(/[Oo]/g, "0") : p1 + numToken)
    );
}

export function parseUsdtCryptoSlip(
  ocrText: string,
  opts: ParseUsdtSlipOptions = {}
): ParsedUsdtCryptoSlip {
  const empty: ParsedUsdtCryptoSlip = {
    isUsdtSlip: false,
    direction: "OUT",
    usdtAmount: 0,
    network: "TRC20",
    isPendingChain: false,
  };

  if (opts.isThaiSlipQr) return empty;
  const raw = String(ocrText || "");
  if (!raw.trim()) return empty;

  // หากเป็นสลิปธนาคารไทยชัดเจนและไม่มีคำว่า USDT/USDC ให้ถือเป็นสลิปเงินบาท 100%
  if (THAI_BANK_ONLY_RE.test(raw) && !CRYPTO_TOKEN_RE.test(raw)) {
    return empty;
  }

  const normalizedTokens = normalizeOcrCryptoAmounts(raw.replace(/\b(?:U5DT|US0T|USD7)\b/gi, "USDT"));
  const hasCryptoToken = CRYPTO_TOKEN_RE.test(normalizedTokens);
  const hasCryptoNetworkLine = CRYPTO_NET_RE.test(normalizedTokens);
  const hasCryptoScreen = CRYPTO_SCREEN_RE.test(normalizedTokens);
  const toAddress = extractDestinationAddress(normalizedTokens);
  const txHash = extractCryptoTxHash(normalizedTokens);

  if (!hasCryptoToken && !hasCryptoNetworkLine && !hasCryptoScreen && !toAddress && !txHash) {
    return empty;
  }

  let feeUsdt: number | undefined;
  const feeMatch =
    normalizedTokens.match(
      /(?:ค่าธรรมเนียม|ธรรมเนียม|เนีย[มนผ]|network\s*fee|\bfee\b)[^\n\d]{0,28}(\d[\d,]*(?:\.\d{1,6})?)\s*(?:USDT|USDC)\b/i
    ) || normalizedTokens.match(/\bNetwork\s+(\d+(?:\.\d{1,4})?)\s*(?:USDT|USDC)\b/i);
  if (feeMatch) {
    const fv = Number(feeMatch[1].replace(/,/g, ""));
    if (Number.isFinite(fv) && fv >= 0) feeUsdt = fv;
  }

  const lines = normalizedTokens
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  let explicitSign: "-" | "+" | "" = "";
  let usdtAmount = 0;

  // Priority 1: Explicit signed hero amount line (e.g. "-139 USDT", "+250.50 USDT")
  for (const line of lines) {
    if (/ธรรมเนียม|เนีย[มนผ]|network\s*fee|\bfee\b/i.test(line)) continue;
    const signedMatch = line.match(/(?:^|\s)([−–+-])\s*(\d[\d,]*(?:\.\d{1,6})?)\s*(?:USDT|USDC)\b/i);
    if (signedMatch) {
      const val = Number(signedMatch[2].replace(/,/g, ""));
      if (Number.isFinite(val) && val > 0) {
        explicitSign = signedMatch[1] === "+" ? "+" : "-";
        usdtAmount = val;
        break;
      }
    }
  }

  // Priority 2: Non-fee USDT/USDC lines — pick largest non-fee USDT amount
  if (usdtAmount <= 0) {
    const candidates: number[] = [];
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const prevLine = i > 0 ? lines[i - 1] : "";
      if (/ธรรมเนียม|เนีย[มนผ]|network\s*fee|\bfee\b/i.test(line)) continue;
      if (/^network\s+\d/i.test(line)) continue;
      if (/ธรรมเนียม|เนีย[มนผ]|network$/i.test(prevLine) && /^\d+(?:\.\d+)?\s*(?:USDT|USDC)$/i.test(line)) {
        continue;
      }
      const m = line.match(/(\d[\d,]*(?:\.\d{1,6})?)\s*(?:USDT|USDC)\b/i);
      if (m) {
        const val = Number(m[1].replace(/,/g, ""));
        if (Number.isFinite(val) && val > 0) candidates.push(val);
      }
    }
    if (candidates.length > 0) {
      usdtAmount = Math.max(...candidates);
    }
  }

  // Priority 3: "Amount: 139" fallback
  if (usdtAmount <= 0) {
    const amtFallback = normalizedTokens.match(/(?:Amount|จำนวน|ยอดโอน)[:\s]+([−–+-])?\s*(\d[\d,]*(?:\.\d{1,6})?)/i);
    if (amtFallback) {
      const val = Number(amtFallback[2].replace(/,/g, ""));
      if (Number.isFinite(val) && val > 0) {
        if (amtFallback[1]) explicitSign = amtFallback[1] === "+" ? "+" : "-";
        usdtAmount = val;
      }
    }
  }

  if (!Number.isFinite(usdtAmount) || usdtAmount <= 0) {
    return empty;
  }

  const netExplicit =
    normalizedTokens.match(
      /\bNetwork[:\s]+(TRC20|TRC-20|TRX|TRON|BEP20|BEP-20|BSC|BNB|ERC20|ERC-20|ETH|ETHEREUM|SOLANA|SOL|TON|POLYGON|MATIC|ARBITRUM|ARB)\b/i
    ) ||
    normalizedTokens.match(/\b(TRC20|TRC-20|TRX|TRON|BEP20|BEP-20|BSC|BNB|ERC20|ERC-20|SOLANA|SOL|TON)\b/i);
  const network = normalizeCryptoNetwork(netExplicit ? netExplicit[1] : "", toAddress || "");

  const hasOutgoingKeywords =
    /การถอน|ถอนเหรียญ|ถอนส|สั่งถอน|โอนออก|ส่งออก|รอการอนุมัติ|คำสังรอการอนุมัติ|withdraw|withdrawal|transfer\s+out|sent\s+usdt|send\s+usdt/i.test(
      normalizedTokens
    );
  const hasIncomingKeywords =
    /รายละเอียดการฝาก|ฝากสำเร็จ|รับเหรียญเข้า|deposit\s+details|deposit\s+completed|deposit\s+successful|received\s+usdt/i.test(
      normalizedTokens
    );

  let direction: "OUT" | "IN" = "OUT";
  if (explicitSign === "-" || hasOutgoingKeywords) {
    direction = "OUT";
  } else if ((explicitSign === "+" || hasIncomingKeywords) && !hasOutgoingKeywords) {
    direction = "IN";
  } else {
    direction = "OUT";
  }

  const isPendingChain =
    /รอการอนุมัติ|คำสังรอ|กำลังรอ|กำลังดำเนินการ|ระบ[บน]กำลัง|processing|awaiting\s+approval|pending\s+approval|confirming/i.test(
      normalizedTokens
    );

  return {
    isUsdtSlip: true,
    direction,
    usdtAmount: Number(usdtAmount.toFixed(4)),
    feeUsdt,
    network,
    toAddress,
    txHash,
    isPendingChain,
  };
}

export interface UsdtOutgoingCardInput {
  roomLabel: string;
  usdtAmount: number;
  rate: number;
  network: string;
  toAddress?: string;
  txHash?: string;
  settledIds: string[];
  shortIds?: string[];
  shouldSendUsdt: number;
  todaySentUsdt: number;
  netPendingUsdt: number;
  isPendingChain?: boolean;
  slipTime: string;
}

export function buildUsdtOutgoingSettledCard(input: UsdtOutgoingCardInput): {
  text: string;
  parse_mode: "HTML";
} {
  const net = Number((input.netPendingUsdt ?? 0).toFixed(2));
  const statusHeadline =
    net > 0.005
      ? `🟠 <b>แจ้งเตือนยอดเหรียญ: ส่งขาดอีก <code>${fmtClean(net)}</code> USDT</b>`
      : net < -0.005
      ? `🟣 <b>แจ้งเตือนยอดเหรียญ: ส่งเกินไป +<code>${fmtClean(Math.abs(net))}</code> USDT</b>`
      : `✅ <b>ตรวจสอบยอดเหรียญ: ส่งครบพอดี (0 USDT)</b>`;

  const diffDetail =
    net > 0.005
      ? `⚖️ คำนวณส่วนต่าง: <b>ส่งขาดอีก ${fmtClean(net)} USDT</b>${input.rate > 0 ? ` <i>(≈ ${fmtClean(net * input.rate, 0)} THB)</i>` : ""}`
      : net < -0.005
      ? `⚖️ คำนวณส่วนต่าง: <b>ส่งเกินไป +${fmtClean(Math.abs(net))} USDT</b>${input.rate > 0 ? ` <i>(≈ ${fmtClean(Math.abs(net) * input.rate, 0)} THB)</i>` : ""}`
      : `⚖️ คำนวณส่วนต่าง: <b>ครบถ้วนพอดี 0 USDT</b>`;

  const rows: string[] = [
    `💎 ยอดเหรียญในสลิป (u): <b>-${fmtClean(input.usdtAmount)} USDT</b>  <i>(${escapeHtml(input.network)})</i>`,
    `🎯 ยอดต้องส่งรวม: <b>${fmtClean(input.shouldSendUsdt)} USDT</b> · ส่งแล้ว: <b>${fmtClean(input.todaySentUsdt)} USDT</b>`,
    diffDetail,
  ];

  if (input.toAddress) {
    rows.push(`📬 กระเป๋าปลายทาง: <code>${escapeHtml(input.toAddress)}</code>`);
  }
  if (input.txHash) {
    rows.push(`🔗 TxID: <code>${escapeHtml(input.txHash.slice(0, 18))}…</code>`);
  }
  if (input.settledIds.length > 0) {
    rows.push(`✅ ปิดบิลครบ: <b>${input.settledIds.map(escapeHtml).join(", ")}</b>`);
  }
  if (input.shortIds && input.shortIds.length > 0) {
    rows.push(`🟠 บิลที่ยังส่งขาด: <b>${input.shortIds.map(escapeHtml).join(", ")}</b>`);
  }
  if (input.isPendingChain) {
    rows.push(`⏳ สถานะต้นทาง: <i>ส่งคำสั่งถอนแล้ว · รออนุมัติบนเชน</i>`);
  }
  rows.push(`🕐 เวลาบันทึก: ${escapeHtml(input.slipTime)}`);

  return {
    parse_mode: "HTML",
    text: [
      `◈ <b>CE VAULT · ตรวจสลิปโอนเหรียญ (USDT)</b> · <code>${escapeHtml(input.roomLabel)}</code>`,
      statusHeadline,
      `<blockquote>${rows.join("\n")}</blockquote>`,
      FOOTER_LINE,
    ].join("\n"),
  };
}

export function buildUsdtIncomingSlipCard(input: {
  id: string;
  roomLabel: string;
  usdtAmount: number;
  network: string;
  txHash?: string;
  toAddress?: string;
  slipTime: string;
}): {
  text: string;
  parse_mode: "HTML";
} {
  const rows: string[] = [
    `💎 ยอดรับเหรียญเข้า (u): <b>+${fmtClean(input.usdtAmount)} USDT</b>  <i>(${escapeHtml(input.network)})</i>`,
    ...(input.toAddress ? [`📬 กระเป๋า: <code>${escapeHtml(input.toAddress)}</code>`] : []),
    ...(input.txHash ? [`🔗 TxID: <code>${escapeHtml(input.txHash.slice(0, 18))}…</code>`] : []),
    `🕐 เวลาบันทึก: ${escapeHtml(input.slipTime)}`,
  ];
  return {
    parse_mode: "HTML",
    text: [
      `◈ <b>CE VAULT · รับสลิปเหรียญเข้า ${escapeHtml(input.id)}</b> · <code>${escapeHtml(input.roomLabel)}</code>`,
      `🟢 <b>บันทึกยอดเหรียญ USDT (ไม่นับรวมในยอดเงินบาท)</b>`,
      `<blockquote>${rows.join("\n")}</blockquote>`,
      FOOTER_LINE,
    ].join("\n"),
  };
}
