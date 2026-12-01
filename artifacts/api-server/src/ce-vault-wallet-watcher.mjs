// AUTO-GENERATED from ce-vault-wallet-watcher.ts
/**
 * CE VAULT · Multi-Chain Outgoing Wallet Auto-Watcher (v1.0 — Read-Only, No Private Keys)
 * ดักจับธุรกรรมโอนเหรียญ USDT/USDC ออกจากกระเป๋า Public Address อัตโนมัติ (รองรับ TRON TRC20, Solana, BSC/ETH EVM)
 * - ใช้เฉพาะ Public Address เท่านั้น (ปลอดภัย 100% ไม่แตะ Private Key)
 * - เมื่อพบรายการโอนออกใหม่หลังเวลาเริ่มเดินบอท ระบบจะส่งเข้ากลุ่มแชท + ตัดบิลค้างให้อัตโนมัติ
 */
import { safeCallback } from "./ce-vault-keyboards.mjs";
import { escapeHtml, fmtClean } from "./ce-vault-messages.mjs";
const HEADER_BAR = "🔷 ━━━━━━━━━━━━━";
const SUB_DIV = "┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄";
const FOOTER_LINE = "⬢ <i>CE VAULT · secure ledger</i>";
const USDT_TRC20 = "TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t";
const USDT_BEP20 = "0x55d398326f99059ff775485246999027b3197955";
const TRANSFER_TOPIC = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";
// Solana USDT & USDC Mints
const SOL_STABLE_MINTS = new Map([
    ["Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB", "USDT"],
    ["EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", "USDC"],
]);
/**
 * ตรวจชนิดเครือข่ายจากรูปแบบ Public Address อัตโนมัติ
 */
export function detectWalletChain(address) {
    const a = String(address || "").trim();
    if (/^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(a))
        return "TRC20";
    if (/^0x[a-fA-F0-9]{40}$/.test(a))
        return "BEP20";
    if (/^[1-9A-HJ-NP-Za-km-z]{43,44}$/.test(a))
        return "SOLANA";
    return null;
}
function shortAddr(a) {
    const s = String(a || "").trim();
    if (!s)
        return "-";
    return s.length <= 14 ? s : `${s.slice(0, 6)}...${s.slice(-4)}`;
}
/**
 * 1. ดึงรายการโอนออก USDT (TRC20) ล่าสุดจาก TronGrid Public API
 */
async function pollTrc20Outgoing(address, sinceMs) {
    try {
        const url = `https://api.trongrid.io/v1/accounts/${encodeURIComponent(address)}/transactions/trc20?limit=10&only_from=true&contract_address=${USDT_TRC20}`;
        const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
        if (!res.ok)
            return [];
        const j = (await res.json());
        const list = Array.isArray(j?.data) ? j.data : [];
        const out = [];
        for (const item of list) {
            const ts = Number(item?.block_timestamp || 0);
            if (!ts || ts < sinceMs)
                continue;
            const txHash = String(item?.transaction_id || "");
            const dec = Number(item?.token_info?.decimals ?? 6);
            const amt = Number((Number(item?.value || 0) / Math.pow(10, dec)).toFixed(2));
            if (!txHash || !Number.isFinite(amt) || amt <= 0)
                continue;
            out.push({
                chain: "TRC20",
                txHash,
                fromAddress: String(item?.from || address),
                toAddress: String(item?.to || ""),
                amountUsdt: amt,
                symbol: "USDT",
                timestampMs: ts,
                explorerUrl: `https://tronscan.org/#/transaction/${txHash}`,
            });
        }
        return out;
    }
    catch {
        return [];
    }
}
/**
 * 2. ดึงรายการโอนออก USDT (BEP20) ล่าสุดผ่าน BSC Public JSON-RPC (eth_getLogs)
 */
const lastBscBlockByAddr = new Map();
async function pollBep20Outgoing(address) {
    try {
        const rpc = "https://bsc-dataseed.binance.org/";
        const blkRes = await fetch(rpc, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_blockNumber", params: [] }),
            signal: AbortSignal.timeout(6000),
        });
        const blkJson = (await blkRes.json());
        const latest = parseInt(String(blkJson?.result || "0x0"), 16);
        if (!latest || latest <= 0)
            return [];
        const key = address.toLowerCase();
        const prev = lastBscBlockByAddr.get(key);
        if (!prev) {
            // ครั้งแรกจำเลขบล็อกปัจจุบันไว้ เพื่อแจ้งเตือนเฉพาะรายการใหม่หลังจากนี้
            lastBscBlockByAddr.set(key, latest);
            return [];
        }
        if (latest <= prev)
            return [];
        const fromBlock = Math.max(prev + 1, latest - 400);
        lastBscBlockByAddr.set(key, latest);
        const paddedFrom = "0x" + key.replace(/^0x/, "").padStart(64, "0");
        const logRes = await fetch(rpc, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                jsonrpc: "2.0",
                id: 2,
                method: "eth_getLogs",
                params: [
                    {
                        fromBlock: "0x" + fromBlock.toString(16),
                        toBlock: "0x" + latest.toString(16),
                        address: USDT_BEP20,
                        topics: [TRANSFER_TOPIC, paddedFrom],
                    },
                ],
            }),
            signal: AbortSignal.timeout(8000),
        });
        const logJson = (await logRes.json());
        const logs = Array.isArray(logJson?.result) ? logJson.result : [];
        const out = [];
        for (const lg of logs) {
            const txHash = String(lg?.transactionHash || "");
            const toTopic = String(lg?.topics?.[2] || "");
            const toAddress = toTopic.length >= 42 ? "0x" + toTopic.slice(-40) : "";
            const rawHex = String(lg?.data || "0x0");
            const rawBig = BigInt(rawHex);
            // BSC USDT uses 18 decimals
            const amt = Number((Number(rawBig / BigInt(1e14)) / 10000).toFixed(2));
            if (!txHash || !Number.isFinite(amt) || amt <= 0)
                continue;
            out.push({
                chain: "BEP20",
                txHash,
                fromAddress: address,
                toAddress,
                amountUsdt: amt,
                symbol: "USDT",
                timestampMs: Date.now(),
                explorerUrl: `https://bscscan.com/tx/${txHash}`,
            });
        }
        return out;
    }
    catch {
        return [];
    }
}
/**
 * 3. ดึงรายการโอนออก USDT / USDC บน Solana ผ่าน Public Mainnet RPC
 */
const seenSolSigsByAddr = new Map();
async function pollSolanaOutgoing(address, sinceMs) {
    try {
        const rpc = "https://api.mainnet-beta.solana.com";
        const sigRes = await fetch(rpc, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                jsonrpc: "2.0",
                id: 1,
                method: "getSignaturesForAddress",
                params: [address, { limit: 6 }],
            }),
            signal: AbortSignal.timeout(7000),
        });
        const sigJson = (await sigRes.json());
        const sigs = Array.isArray(sigJson?.result) ? sigJson.result : [];
        let seen = seenSolSigsByAddr.get(address);
        if (!seen) {
            seen = new Set(sigs.map((s) => String(s?.signature || "")));
            seenSolSigsByAddr.set(address, seen);
            return [];
        }
        const out = [];
        for (const s of sigs) {
            const sig = String(s?.signature || "");
            if (!sig || seen.has(sig) || s?.err)
                continue;
            seen.add(sig);
            const blockTimeMs = Number(s?.blockTime || 0) * 1000;
            if (blockTimeMs && blockTimeMs < sinceMs - 60_000)
                continue;
            const txRes = await fetch(rpc, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    jsonrpc: "2.0",
                    id: 2,
                    method: "getTransaction",
                    params: [sig, { encoding: "jsonParsed", maxSupportedTransactionVersion: 0 }],
                }),
                signal: AbortSignal.timeout(8000),
            });
            const txJson = (await txRes.json());
            const meta = txJson?.result?.meta;
            if (!meta)
                continue;
            const pre = Array.isArray(meta.preTokenBalances) ? meta.preTokenBalances : [];
            const post = Array.isArray(meta.postTokenBalances) ? meta.postTokenBalances : [];
            for (const preBal of pre) {
                const mint = String(preBal?.mint || "");
                const symbol = SOL_STABLE_MINTS.get(mint);
                if (!symbol || String(preBal?.owner || "") !== address)
                    continue;
                const preUi = Number(preBal?.uiTokenAmount?.uiAmount ?? 0);
                const postEntry = post.find((p) => p?.accountIndex === preBal.accountIndex || (p?.owner === address && p?.mint === mint));
                const postUi = Number(postEntry?.uiTokenAmount?.uiAmount ?? 0);
                const diff = Number((preUi - postUi).toFixed(2));
                if (diff <= 0)
                    continue;
                // หาปลายทางที่มียอดเพิ่มขึ้นของ mint เดียวกัน
                let toOwner = "";
                for (const p of post) {
                    if (String(p?.mint || "") === mint && String(p?.owner || "") !== address) {
                        toOwner = String(p?.owner || "");
                        break;
                    }
                }
                out.push({
                    chain: "SOLANA",
                    txHash: sig,
                    fromAddress: address,
                    toAddress: toOwner,
                    amountUsdt: diff,
                    symbol,
                    timestampMs: blockTimeMs || Date.now(),
                    explorerUrl: `https://solscan.io/tx/${sig}`,
                });
            }
        }
        return out;
    }
    catch {
        return [];
    }
}
export class MultiChainWalletWatcher {
    seenHashes = new Set();
    startedAtMs = Date.now();
    constructor(initialSeenHashes = []) {
        for (const h of initialSeenHashes)
            this.seenHashes.add(h);
    }
    async pollAll(wallets) {
        const fresh = [];
        for (const w of wallets) {
            if (!w?.address)
                continue;
            let items = [];
            if (w.chain === "TRC20") {
                items = await pollTrc20Outgoing(w.address, this.startedAtMs);
            }
            else if (w.chain === "BEP20") {
                items = await pollBep20Outgoing(w.address);
            }
            else if (w.chain === "SOLANA") {
                items = await pollSolanaOutgoing(w.address, this.startedAtMs);
            }
            for (const it of items) {
                const key = `${it.chain}:${it.txHash.toLowerCase()}`;
                if (this.seenHashes.has(key))
                    continue;
                this.seenHashes.add(key);
                fresh.push(it);
            }
        }
        return fresh;
    }
    exportSeen(max = 300) {
        const arr = [...this.seenHashes];
        return arr.length > max ? arr.slice(arr.length - max) : arr;
    }
}
/**
 * สร้างการ์ดแจ้งเตือนยืนยันโอนเหรียญออโต้ในกลุ่มแชท
 */
export function buildAutoWalletTransferCard(params) {
    const { transfer, settledTxIds, room } = params;
    const lines = [
        HEADER_BAR,
        `⬢ <b>CE VAULT · ⚡ ยืนยันโอนเหรียญอัตโนมัติ · ${escapeHtml(room)}</b>`,
        HEADER_BAR,
        `💎 ยอดโอนออก  <b>${fmtClean(transfer.amountUsdt, 2)} ${escapeHtml(transfer.symbol)}</b>`,
        `🌐 เครือข่าย (Chain)  <b>${escapeHtml(transfer.chain)}</b>`,
        `📤 จากกระเป๋า  <code>${escapeHtml(shortAddr(transfer.fromAddress))}</code>`,
        ...(transfer.toAddress ? [`📥 ไปยังบอส/ผู้รับ  <code>${escapeHtml(shortAddr(transfer.toAddress))}</code>`] : []),
        `🔗 TxHash  <code>${escapeHtml(shortAddr(transfer.txHash))}</code>`,
        SUB_DIV,
        settledTxIds.length > 0
            ? `✅ <b>ตัดปิดบิลสำเร็จอัตโนมัติ:</b> ${settledTxIds.map((id) => `<code>${escapeHtml(id)}</code>`).join(", ")}`
            : `✅ <b>บันทึกยอดโอนบนเชนเรียบร้อยแล้ว</b>`,
        FOOTER_LINE,
    ];
    const buttons = [
        [{ text: `🔍 ตรวจสอบบน ${transfer.chain} Explorer`, url: transfer.explorerUrl }],
    ];
    if (settledTxIds.length > 0) {
        buttons.unshift([
            { text: "🧾 ออกใบเสร็จลูกค้า", callback_data: safeCallback("tx:receipt", settledTxIds[0]) },
            { text: "📊 สรุปยอดวันนี้", callback_data: "summary:show" },
        ]);
    }
    else {
        buttons.unshift([{ text: "📊 สรุปยอดวันนี้", callback_data: "summary:show" }]);
    }
    return {
        parse_mode: "HTML",
        text: lines.join("\n"),
        reply_markup: { inline_keyboard: buttons },
    };
}
