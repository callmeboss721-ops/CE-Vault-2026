/**
 * CE VAULT · Smart USDT / Crypto Slip Classifier & Outgoing Settlement Builder
 * แยกแยะสลิปถอน/โอนเหรียญออก (Binance / OKX / Bybit / Bitkub / TronLink / TrustWallet)
 * ออกจากสลิปโอนเงินบาทเข้าอย่างแม่นยำ:
 * - จับเครื่องหมายลบ (-139 USDT) และคำสำคัญการถอน (รายละเอียดการถอน / กำลังรอการอนุมัติ / Withdraw)
 * - ข้ามบรรทัดค่าธรรมเนียม (ค่าธรรมเนียม Network 2 USDT / Fee) ไม่ให้ดึงยอดผิด
 * - รองรับชื่อเครือข่ายย่อ TRX -> TRC20, BSC/BNB -> BEP20, ETH -> ERC20, SOL -> SOLANA, TON -> TON
 * - ต่อเลขกระเป๋าปลายทางที่ถูกตัดขึ้นบรรทัดใหม่ 2 บรรทัด (เช่น TP7AQVzD7v5QZxEvhjnBBb\nezwyjVsupRFe) กลับเป็น Address เต็มอัตโนมัติ
 */

import { escapeHtml, fmtClean } from "../../ce-vault/src/ce-vault-messages";

const FOOTER_LINE = "◈ <i>CE VAULT · Automated OTC Desk</i>";

export interface ParseUsdtSlipOptions {
  /** หากตรวจพบ EMVCo Mini-QR ของธนาคารไทย จะไม่ถือเป็นสลิปคริปโตเด็ดขาด */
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
  // 1. Intact 34-char TRON Base58 address
  const tronDirect = raw.match(/\b(T[1-9A-HJ-NP-Za-km-z]{33})\b/);
  if (tronDirect) return tronDirect[1];

  // 2. Intact 42-char EVM address (not 66-char txHash)
  const evmDirect = raw.match(/\b(0x[a-fA-F0-9]{40})\b(?![a-fA-F0-9])/);
  if (evmDirect) return evmDirect[1];

  // 3. Reconstruct 2-line wrapped address after "Address" / "ปลายทาง" / "ผู้รับ"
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

  // Guard out obvious Thai bank THB transfer slips without USDT/USDC tokens
  const hasCryptoToken = /\b(USDT|USDC|TRC20|BEP20|ERC20|TXID|TXHASH)\b/i.test(raw);
  const hasCryptoNetworkLine = /\bNetwork\b[\s\S]{0,35}\b(TRX|TRON|TRC20|BSC|BNB|BEP20|ERC20|ETH|SOL|TON)\b/i.test(raw);
  const toAddress = extractDestinationAddress(raw);
  const txHash = extractCryptoTxHash(raw);

  if (!hasCryptoToken && !hasCryptoNetworkLine && !toAddress && !txHash) {
    return empty;
  }

  // Extract fee if present so we never confuse fee (e.g. "Network 2 USDT") with principal amount
  let feeUsdt: number | undefined;
  const feeMatch = raw.match(/(?:ค่าธรรมเนียม|ธรรมเนียม|เนีย[มนผ]|network\s*fee|\bfee\b)[^\n\d]{0,28}(\d[\d,]*(?:\.\d{1,6})?)\s*(?:USDT|USDC)\b/i)
    || raw.match(/\bNetwork\s+(\d+(?:\.\d{1,4})?)\s*(?:USDT|USDC)\b/i);
  if (feeMatch) {
    const fv = Number(feeMatch[1].replace(/,/g, ""));
    if (Number.isFinite(fv) && fv >= 0) feeUsdt = fv;
  }

  // Filter out Telegram quick-command chat bubbles if screenshot includes chat background (e.g. "-139U 15:42")
  const lines = raw
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  let explicitSign: "-" | "+" | "" = "";
  let usdtAmount = 0;

  // Priority 1: Explicit signed hero amount line (e.g. "-139 USDT", "- 1,250.50 USDT", "+500 USDT")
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
    const amtFallback = raw.match(/(?:Amount|จำนวน|ยอดโอน)[:\s]+([−–+-])?\s*(\d[\d,]*(?:\.\d{1,6})?)/i);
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

  // Network detection (supports TRX -> TRC20, BSC/BNB -> BEP20, etc.)
  const netExplicit =
    raw.match(/\bNetwork[:\s]+(TRC20|TRC-20|TRX|TRON|BEP20|BEP-20|BSC|BNB|ERC20|ERC-20|ETH|ETHEREUM|SOLANA|SOL|TON|POLYGON|MATIC|ARBITRUM|ARB)\b/i) ||
    raw.match(/\b(TRC20|TRC-20|TRX|TRON|BEP20|BEP-20|BSC|BNB|ERC20|ERC-20|SOLANA|SOL|TON)\b/i);
  const network = normalizeCryptoNetwork(netExplicit ? netExplicit[1] : "", toAddress || "");

  // Direction classification: Outgoing Withdrawal/Payout vs Incoming Deposit
  const hasOutgoingKeywords =
    /การถอน|ถอนเหรียญ|ถอนส|สั่งถอน|โอนออก|ส่งออก|รอการอนุมัติ|คำสังรอการอนุมัติ|withdraw|withdrawal|transfer\s+out|sent\s+usdt|send\s+usdt/i.test(
      raw
    );
  const hasIncomingKeywords =
    /รายละเอียดการฝาก|ฝากสำเร็จ|รับเหรียญเข้า|deposit\s+details|deposit\s+completed|deposit\s+successful|received\s+usdt/i.test(
      raw
    );

  let direction: "OUT" | "IN" = "OUT";
  if (explicitSign === "-" || hasOutgoingKeywords) {
    direction = "OUT";
  } else if ((explicitSign === "+" || hasIncomingKeywords) && !hasOutgoingKeywords) {
    direction = "IN";
  } else if (opts.hasOpenRoomBills || opts.isSenderAdmin) {
    direction = "OUT";
  } else {
    direction = "OUT";
  }

  const isPendingChain =
    /รอการอนุมัติ|คำสังรอ|กำลังรอ|กำลังดำเนินการ|ระบ[บน]กำลัง|processing|awaiting\s+approval|pending\s+approval|confirming/i.test(
      raw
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
  thbEquivalent: number;
  rate: number;
  network: string;
  toAddress?: string;
  txHash?: string;
  settledIds: string[];
  partialIds?: string[];
  isPendingChain?: boolean;
  slipTime: string;
}

export function buildUsdtOutgoingSettledCard(input: UsdtOutgoingCardInput): {
  text: string;
  parse_mode: "HTML";
} {
  const rows: string[] = [
    `📤 ยอดโอนเหรียญออก: <b>-${fmtClean(input.usdtAmount)} USDT</b>  <i>(${escapeHtml(input.network)})</i>`,
    `💱 มูลค่าเทียบเท่า: <b>${fmtClean(input.thbEquivalent, 0)} THB</b>  <i>(@ ${fmtClean(input.rate)})</i>`,
  ];

  if (input.toAddress) {
    rows.push(`💎 กระเป๋าปลายทาง: <code>${escapeHtml(input.toAddress)}</code>`);
  }
  if (input.txHash) {
    rows.push(`🔗 TxID: <code>${escapeHtml(input.txHash.slice(0, 18))}…</code>`);
  }
  if (input.settledIds.length > 0) {
    rows.push(`✅ ตัดปิดบิลอัตโนมัติ: <b>${input.settledIds.map(escapeHtml).join(", ")}</b>`);
  } else if (input.partialIds && input.partialIds.length > 0) {
    rows.push(`◐ ตัดยอดบางส่วนบิล: <b>${input.partialIds.map(escapeHtml).join(", ")}</b>`);
  } else {
    rows.push(`✅ บันทึกตัดยอดโอนเหรียญออกประจำห้องเรียบร้อย`);
  }
  if (input.isPendingChain) {
    rows.push(`⏳ สถานะต้นทาง: <i>ส่งคำสั่งถอนแล้ว · รออนุมัติบนเชน</i>`);
  }
  rows.push(`🕐 เวลาบันทึก: ${escapeHtml(input.slipTime)}`);

  return {
    parse_mode: "HTML",
    text: [
      `◈ <b>CE VAULT · บันทึกโอนเหรียญออกสำเร็จ</b> · <code>${escapeHtml(input.roomLabel)}</code>`,
      `<blockquote>${rows.join("\n")}</blockquote>`,
      FOOTER_LINE,
    ].join("\n"),
  };
}
