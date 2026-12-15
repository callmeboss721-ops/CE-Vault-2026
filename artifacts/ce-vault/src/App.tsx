import React, { useEffect, useState, useCallback, useRef, useMemo, Suspense, lazy } from 'react';
import {
  CeIcon,
  StatusBadge,
  TxStatus,
  CeButton,
  TxItem,
  BankLogo,
  resolveBankAsset,
  POPULAR_BANK_CODES,
} from './components/ui';
import { MSG, MSG_PAYLOAD, type TelegramCardPayload, type VaultMediaKey } from './constants/messages';
import { parseSmartPinText, formatThaiSlipDateTime } from './utils/smartPin';

const PreRegistrationView = lazy(() =>
  import('./components/PreRegistrationView').then((m) => ({ default: m.PreRegistrationView }))
);

interface SettlementEntry {
  id: string;
  usdt: number;
  time: string;
}

interface SlipQrInfo {
  ok?: boolean;
  rawPayload?: string;
  crcValid: boolean;
  isThaiSlipQr: boolean;
  sendingBankCode?: string;
  sendingBankId?: string;
  transRef?: string;
}

interface Transaction {
  id: string;
  thb: number;
  usdtExpected: number;
  usdtSent: number;
  rate: number;
  bank: string;
  account: string;
  sender: string;
  chatId?: string;
  roomTitle?: string;
  transRef?: string;
  sendingBankCode?: string;
  qrVerified?: boolean;
  qrCrcValid?: boolean;
  time: string;
  slipDate?: string;
  dateMismatch?: boolean;
  status: TxStatus;
  isOutgoingPayout?: boolean;
  confidence: number;
  fingerprint?: string;
  settlements: SettlementEntry[];
  notes?: string;
  overrideReason?: string;
}

interface BankOption {
  code: string;
  name: string;
  account: string;
  holder: string;
  updatedAt?: string;
}

interface VaultSummary {
  cycle: string;
  limitThb: number;
  usedThb: number;
  remainingThb: number;
  usedPercent: number;
  receivedThb: number;
  sentUsdt: number;
  pendingUsdt: number;
  negativeUsdt: number;
  shortUsdt: number;
  profitThb: number;
  rate: number;
  marketRate: number;
  pinnedBank: BankOption;
  live?: boolean;
  counts: Record<TxStatus, number>;
}

interface CycleRecord {
  cycle: string;
  closedAt: string;
  receivedThb: number;
  sentUsdt: number;
  profitThb: number;
  settledCount: number;
}

interface BotInfo {
  id: number;
  firstName: string;
  username: string;
  canJoinGroups: boolean;
  webhookUrl?: string;
  pendingUpdates?: number;
}

interface DetectedChat {
  id: string;
  title: string;
  username: string | null;
  type: string;
}

interface NotifyEvents {
  onScan: boolean;
  onSettle: boolean;
  onMismatch: boolean;
  onNewCycle: boolean;
}

type MainTab = 'desk' | 'scan' | 'register' | 'settings';
type PanelMode = 'tx' | 'pin' | 'rate' | 'cycle';
type SimpleQueueFilter = 'ALL' | 'ACTION' | 'PENDING' | 'SETTLED';

function readInitialTab(): MainTab {
  try {
    const params = new URLSearchParams(window.location.search);
    const q = (params.get('tab') || params.get('view') || window.location.hash.replace('#', '')).toLowerCase();
    if (q === 'register' || q === 'onboarding' || q === 'idcard') return 'register';
    if (q === 'scan') return 'scan';
    if (q === 'settings' || q === 'bots') return 'settings';
  } catch {
    /* ignore */
  }
  return 'desk';
}

function fmtThb(n: number): string {
  return Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function fmtInt(n: number): string {
  return Number(n || 0).toLocaleString('en-US', { maximumFractionDigits: 0 });
}

function fmtUsdt(n: number): string {
  return Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export default function App() {
  const [activeTab, setActiveTab] = useState<MainTab>(readInitialTab);

  useEffect(() => {
    document.documentElement.dataset.theme = 'midnight';
  }, []);
  const [summary, setSummary] = useState<VaultSummary | null>(null);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [banks, setBanks] = useState<BankOption[]>([]);
  const [cycleHistory, setCycleHistory] = useState<CycleRecord[]>([]);
  const [selectedTxId, setSelectedTxId] = useState<string | null>(null);
  const [panelMode, setPanelMode] = useState<PanelMode>('tx');
  const [queueFilter, setQueueFilter] = useState<SimpleQueueFilter>('ALL');
  const [showBotCardPreview, setShowBotCardPreview] = useState<boolean>(false);
  const [loadingAction, setLoadingAction] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [apiHealthy, setApiHealthy] = useState<boolean>(true);
  const [apiLatencyMs, setApiLatencyMs] = useState<number | null>(null);
  const [engineMode, setEngineMode] = useState<string>('backend-api-server');
  const [market, setMarket] = useState<{
    rate?: number;
    source?: string;
    bid?: number;
    ask?: number;
    high24h?: number;
    low24h?: number;
    changePercent?: number;
    rateMode?: string;
    updatedAt?: string;
  } | null>(null);
  const [autoCfg, setAutoCfg] = useState<{
    rateSpread?: number;
    integrations?: {
      storage?: { enabled: boolean; mode: string };
      marketRate?: { enabled: boolean; source: string };
      telegram?: { enabled: boolean; hasToken?: boolean; maskedToken?: string; chatId?: string; botInfo?: BotInfo | null };
    };
  } | null>(null);

  // Settings (API + Telegram Bot) states
  const [botTokenInput, setBotTokenInput] = useState<string>('');
  const [showBotToken, setShowBotToken] = useState<boolean>(false);
  const [maskedToken, setMaskedToken] = useState<string>('');
  const [hasSavedToken, setHasSavedToken] = useState<boolean>(false);
  const [chatIdInput, setChatIdInput] = useState<string>('');
  const [botInfo, setBotInfo] = useState<BotInfo | null>(null);
  const [detectedChats, setDetectedChats] = useState<DetectedChat[]>([]);
  const [notifyEvents, setNotifyEvents] = useState<NotifyEvents>({
    onScan: true,
    onSettle: true,
    onMismatch: true,
    onNewCycle: true,
  });
  const [spreadInput, setSpreadInput] = useState<string>('0.30');
  const [customApiUrlInput, setCustomApiUrlInput] = useState<string>('');
  const [customBotNoticeInput, setCustomBotNoticeInput] = useState<string>('');
  const [customHubLinks, setCustomHubLinks] = useState<
    Array<{ id: string; title: string; desc?: string; badge?: string; url: string }>
  >([]);
  const [newLinkTitle, setNewLinkTitle] = useState<string>('');
  const [newLinkUrl, setNewLinkUrl] = useState<string>('');
  const [newLinkDesc, setNewLinkDesc] = useState<string>('');
  const [newLinkBadge, setNewLinkBadge] = useState<string>('');
  const [adminWhitelist, setAdminWhitelist] = useState<string[]>([]);
  const [newAdminInput, setNewAdminInput] = useState<string>('');
  const [roomWallets, setRoomWallets] = useState<
    Array<{
      chatId: string;
      title: string;
      customerWallet: { network: string; address: string; updatedBy?: string; updatedAt?: string } | null;
    }>
  >([]);
  const [cwRoomInput, setCwRoomInput] = useState<string>('');
  const [cwAddressInput, setCwAddressInput] = useState<string>('');
  const [customTestMsg, setCustomTestMsg] = useState<string>('');
  const [tgStatusBanner, setTgStatusBanner] = useState<{ ok: boolean; text: string } | null>(null);
  const settingsLoadedRef = useRef<boolean>(false);

  // Action form states
  const [activeRooms, setActiveRooms] = useState<Array<{ chatId: string; title: string; rate: number; rateMode: string }>>([]);
  const [actionRoomRate, setActionRoomRate] = useState<string>('');
  const [settleAmount, setSettleAmount] = useState<string>('');
  const [editThb, setEditThb] = useState<string>('');
  const [editUsdt, setEditUsdt] = useState<string>('');
  const [overrideReason, setOverrideReason] = useState<string>('ลูกค้าโอนเข้าบัญชีสำรอง ยืนยันสลิปถูกต้อง (Verified Backup Account)');
  const [rateInput, setRateInput] = useState<string>('34.23');
  const [pinCodeInput, setPinCodeInput] = useState<string>('KBANK');
  const [limitInput, setLimitInput] = useState<string>('500000');
  const [smartPinInput, setSmartPinInput] = useState<string>('');
  const [smartPinRoomId, setSmartPinRoomId] = useState<string>('');
  const [txSearch, setTxSearch] = useState<string>('');
  const [calcThb, setCalcThb] = useState<string>('10000');
  const [calcUsdt, setCalcUsdt] = useState<string>('292.14');
  const [calcSource, setCalcSource] = useState<'thb' | 'usdt'>('thb');

  // Scan form states
  const [scanThb, setScanThb] = useState<string>('');
  const [scanBank, setScanBank] = useState<string>('KBANK');
  const [scanAccount, setScanAccount] = useState<string>('');
  const [scanSender, setScanSender] = useState<string>('');
  const [scanConfidence, setScanConfidence] = useState<string>('98.7');
  const [scanSlipDate, setScanSlipDate] = useState<string>(() => formatThaiSlipDateTime());
  const [scanResultMsg, setScanResultMsg] = useState<string>('');
  const [scanQrInfo, setScanQrInfo] = useState<SlipQrInfo | null>(null);

  const selectedTxIdRef = useRef<string | null>(null);
  selectedTxIdRef.current = selectedTxId;
  const panelModeRef = useRef<PanelMode>('tx');
  panelModeRef.current = panelMode;

  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToast(null), msg.startsWith('❌') ? 5000 : 2800);
  }, []);

  const fetchSettings = useCallback(async () => {
    try {
      const res = await fetch('/api/settings');
      if (!res.ok) return;
      const data = await res.json();
      settingsLoadedRef.current = true;
      setEngineMode(data.engineMode || 'backend-api-server');
      if (data.customApiBaseUrl !== undefined) setCustomApiUrlInput(data.customApiBaseUrl || '');
      if (data.customBotNotice !== undefined) setCustomBotNoticeInput(data.customBotNotice || '');
      if (Array.isArray(data.customHubLinks)) setCustomHubLinks(data.customHubLinks);
      if (Array.isArray(data.adminWhitelist)) setAdminWhitelist(data.adminWhitelist);
      if (Array.isArray(data.roomWallets)) setRoomWallets(data.roomWallets);
      if (data.rateSpread !== undefined) {
        setSpreadInput(Number(data.rateSpread).toFixed(2));
        setAutoCfg({ rateSpread: Number(data.rateSpread) });
      }
      if (data.telegram) {
        setHasSavedToken(Boolean(data.telegram.hasToken));
        setMaskedToken(data.telegram.maskedToken || '');
        setChatIdInput((prev) => (prev ? prev : data.telegram.chatId || ''));
        setBotInfo(data.telegram.botInfo || null);
        if (data.telegram.customBotNotice !== undefined && !data.customBotNotice) {
          setCustomBotNoticeInput(data.telegram.customBotNotice || '');
        }
        if (Array.isArray(data.telegram.adminWhitelist) && !data.adminWhitelist) {
          setAdminWhitelist(data.telegram.adminWhitelist);
        }
        if (data.telegram.notifyEvents) setNotifyEvents(data.telegram.notifyEvents);
      }
    } catch {
      /* ignore */
    }
  }, []);

  const fetchVault = useCallback(async () => {
    try {
      const t0 = performance.now();
      const vaultRes = await fetch('/api/dashboard/vault');
      setApiLatencyMs(Math.round(performance.now() - t0));
      setApiHealthy(vaultRes.ok);
      if (vaultRes.ok) {
        const data = await vaultRes.json();
        setSummary(data.summary);
        setTransactions(data.transactions || []);
        setBanks(data.banks || []);
        if (Array.isArray(data.rooms)) setActiveRooms(data.rooms);
        setCycleHistory(data.cycleHistory || []);
        if (data.summary?.marketRate) {
          setMarket((prev) => ({
            ...prev,
            rate: data.summary.marketRate,
          }));
        }
        if (panelModeRef.current === 'tx') {
          setRateInput(String(data.summary?.rate ?? 34.23));
          setPinCodeInput(String(data.summary?.pinnedBank?.code ?? 'KBANK'));
          setLimitInput(String(data.summary?.limitThb ?? 500000));
        }
        if (!selectedTxIdRef.current && data.transactions?.length > 0) {
          setSelectedTxId(data.transactions[0].id);
        }
      }
    } catch {
      setApiHealthy(false);
    }
  }, []);

  const fetchMarket = useCallback(async () => {
    try {
      const mRes = await fetch('/api/market');
      if (mRes.ok) setMarket(await mRes.json());
    } catch {
      /* offline */
    }
  }, []);

  useEffect(() => {
    void fetchVault();
    const id = setInterval(() => {
      if (!document.hidden) {
        void fetchVault();
      }
    }, 45000);
    return () => clearInterval(id);
  }, [fetchVault]);

  useEffect(() => {
    if (activeTab === 'settings' && !settingsLoadedRef.current) {
      void fetchSettings();
    }
  }, [activeTab, fetchSettings]);

  const selectedTx = transactions.find((t) => t.id === selectedTxId) || transactions[0] || null;
  const selectedTxRoom = selectedTx?.chatId
    ? activeRooms.find((r) => String(r.chatId) === String(selectedTx.chatId)) || null
    : null;
  const parsedActionRate = Number(actionRoomRate);
  const selectedTxIsUnpaidThb = Boolean(
    selectedTx &&
      !selectedTx.isOutgoingPayout &&
      selectedTx.thb > 0 &&
      selectedTx.usdtSent <= 0.005 &&
      ['MISMATCH', 'REVIEW', 'OCR', 'READY', 'PENDING'].includes(selectedTx.status)
  );
  const selectedTxLiveExpectedUsdt = selectedTx
    ? selectedTxIsUnpaidThb && Number.isFinite(parsedActionRate) && parsedActionRate > 0
      ? Number((selectedTx.thb / parsedActionRate).toFixed(2))
      : selectedTx.usdtExpected
    : 0;
  const selectedTxRatePayload =
    selectedTxIsUnpaidThb && Number.isFinite(parsedActionRate) && parsedActionRate > 0 ? parsedActionRate : undefined;

  // On narrow screens the action panel sits below the queue — bring it into view after a tap.
  const actionPanelRef = React.useRef<HTMLDivElement | null>(null);
  const pendingPanelScroll = React.useRef(false);
  const focusPanel = useCallback(() => {
    pendingPanelScroll.current = true;
  }, []);
  useEffect(() => {
    if (!pendingPanelScroll.current) return;
    pendingPanelScroll.current = false;
    if (window.innerWidth <= 960) {
      actionPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, [panelMode, selectedTxId]);

  useEffect(() => {
    if (selectedTx) {
      const matchedRoom = selectedTx.chatId
        ? activeRooms.find((r) => String(r.chatId) === String(selectedTx.chatId))
        : null;
      const liveR = matchedRoom?.rate || selectedTx.rate || summary?.rate || 34;
      setActionRoomRate(String(liveR));
      const expectedAtLive =
        !selectedTx.isOutgoingPayout &&
        selectedTx.thb > 0 &&
        selectedTx.usdtSent <= 0.005 &&
        ['MISMATCH', 'REVIEW', 'OCR', 'READY', 'PENDING'].includes(selectedTx.status)
          ? Number((selectedTx.thb / liveR).toFixed(2))
          : selectedTx.usdtExpected;
      const rem = Math.max(0, Number((expectedAtLive - selectedTx.usdtSent).toFixed(2)));
      setSettleAmount(rem > 0 ? String(rem) : String(expectedAtLive));
    }
  }, [selectedTx?.id, selectedTx?.usdtSent, selectedTx?.usdtExpected, selectedTx?.rate, activeRooms]);

  async function handleSyncPinFromTelegram(overrideChatId?: string) {
    const targetChatId = overrideChatId ?? selectedTx?.chatId ?? undefined;
    setLoadingAction('pin-sync-telegram');
    try {
      const res = await fetch('/api/pin/sync-telegram', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(targetChatId ? { chatId: targetChatId } : {}),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        showToast(`❌ ${data.message || 'อัปเดตบัญชีจากกลุ่ม Telegram ไม่สำเร็จ'}`);
      } else {
        if (data.pinnedBank) {
          setSummary((prev) => (prev ? { ...prev, pinnedBank: data.pinnedBank } : prev));
        }
        showToast(data.message || '🔄 อัปเดตบัญชีจากกลุ่ม Telegram แล้ว');
      }
    } catch {
      showToast('❌ เชื่อมต่อ API ไม่สำเร็จ');
    } finally {
      setLoadingAction(null);
    }
  }

  async function handleClearBalance(overrideChatId?: string, overrideLabel?: string) {
    const targetChatId = overrideChatId ?? selectedTx?.chatId ?? undefined;
    const roomLabel =
      overrideLabel ||
      (!overrideChatId ? selectedTx?.roomTitle : undefined) ||
      (targetChatId ? `ห้อง ${targetChatId}` : 'ห้องหลัก');
    if (!window.confirm(`ล้างยอดรวมของ ${roomLabel} เป็น 0? (ประวัติบิลยังอยู่)`)) return;
    if (!window.confirm(`ยืนยันอีกครั้ง — ล้างยอด ${roomLabel} ตอนนี้เลย?`)) return;
    setLoadingAction(targetChatId ? `clear-balance:${targetChatId}` : 'clear-balance');
    try {
      const res = await fetch('/api/dashboard/clear-balance', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ confirm: 'CLEAR', ...(targetChatId ? { chatId: targetChatId } : {}) }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        showToast(`❌ ${data.message || data.error || 'ล้างยอดไม่สำเร็จ'}`);
        return;
      }
      setSummary(data.summary);
      setTransactions(data.transactions);
      showToast(`🧹 ล้างยอด ${roomLabel} แล้ว ${data.count ?? 0} บิล (ประวัติยังอยู่)`);
    } catch (e) {
      showToast(`❌ เชื่อมต่อ API ไม่สำเร็จ: ${String(e)}`);
    } finally {
      setLoadingAction(null);
    }
  }

  async function handleTxAction(txId: string, action: string, payload: Record<string, unknown> = {}) {
    setLoadingAction(`${txId}:${action}`);
    try {
      const res = await fetch(`/api/transactions/${encodeURIComponent(txId)}/${action}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        showToast(`❌ ${data.message || data.error || 'เกิดข้อผิดพลาด'}`);
        return;
      }
      setSummary(data.summary);
      setTransactions(data.transactions);
      if (Array.isArray(data.rooms)) setActiveRooms(data.rooms);
      setSelectedTxId(data.tx.id);
      fetchSettings();
      showToast(`✅ อัปเดต ${data.tx.id} → ${data.tx.status}`);
    } catch (e) {
      showToast(`❌ เชื่อมต่อ API ไม่สำเร็จ: ${String(e)}`);
    } finally {
      setLoadingAction(null);
    }
  }

  async function submitSlipPayload(payload: {
    thb: number;
    bank: string;
    account: string;
    sender: string;
    confidence: number;
    slipDate: string;
    forceDuplicate?: boolean;
    fingerprint?: string;
    transRef?: string;
    sendingBankId?: string;
    sendingBankCode?: string;
    qrVerified?: boolean;
    qrCrcValid?: boolean;
    qrPayload?: string;
  }) {
    const res = await fetch('/api/transactions/scan', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    return { res, data };
  }

  async function handleSlipImageUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setLoadingAction('scan-ocr');
    try {
      const imageBase64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('อ่านไฟล์รูปไม่สำเร็จ'));
        reader.readAsDataURL(file);
      });
      const res = await fetch('/api/transactions/scan-image', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ imageBase64, filename: file.name }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        showToast(`❌ อ่านสลิปไม่สำเร็จ: ${data.message || data.error || 'Error'}`);
        return;
      }
      if (data.isCryptoOnly) {
        const cs = data.cryptoSlip;
        const amtStr = cs?.usdtAmount ? `${cs.direction === 'OUT' ? '-' : '+'}${cs.usdtAmount} USDT` : 'USDT';
        const netStr = cs?.network ? ` (${cs.network})` : '';
        showToast(`💎 ตรวจพบสลิปคริปโต ${amtStr}${netStr} — ช่องสแกนนี้สำหรับรับสลิปเงินบาท (ส่งสลิปคริปโตในห้อง Telegram เพื่อตัดยอดอัตโนมัติได้เลย)`);
        return;
      }
      const p = data.parsed || {};
      const qr: SlipQrInfo | null = data.qr || null;
      setScanQrInfo(qr);
      const conf = Number(data.ocr?.confidence ?? p.confidence ?? 0);
      if (p.thb > 0) setScanThb(String(p.thb));
      if (p.bank) setScanBank(String(p.bank));
      if (p.account) setScanAccount(String(p.account));
      if (p.sender) setScanSender(String(p.sender));
      if (p.slipDate) setScanSlipDate(String(p.slipDate));
      setScanConfidence(String(conf));

      const qrFields = qr
        ? {
            transRef: qr.transRef,
            sendingBankId: qr.sendingBankId,
            sendingBankCode: qr.sendingBankCode,
            qrVerified: Boolean(qr.isThaiSlipQr && qr.crcValid),
            qrCrcValid: qr.crcValid,
            qrPayload: qr.rawPayload,
            fingerprint: qr.transRef ? `QRREF-${qr.sendingBankId || ''}-${qr.transRef}` : undefined,
          }
        : {};

      // Auto-confirm into queue immediately when confidence >= 90% and amount + PIN exist
      if (conf >= 90 && Number(p.thb) > 0 && summary?.pinnedBank?.account) {
        const sub = await submitSlipPayload({
          thb: Number(p.thb),
          bank: String(p.bank || scanBank),
          account: String(p.account || scanAccount),
          sender: String(p.sender || scanSender || 'ลูกค้า'),
          confidence: conf,
          slipDate: String(p.slipDate || scanSlipDate),
          ...qrFields,
        });
        if (sub.res.ok && sub.data.duplicate && sub.data.originalTx) {
          setSummary(sub.data.summary);
          setTransactions(sub.data.transactions);
          setSelectedTxId(sub.data.originalTx.id);
          setPanelMode('tx');
          showToast(
            `⛔ บล็อกสลิปซ้ำข้ามห้อง! ตรงกับบิล ${sub.data.originalTx.id} (${sub.data.duplicateRoom || 'DESK'})`
          );
          return;
        }
        if (sub.res.ok && sub.data.tx) {
          setSummary(sub.data.summary);
          setTransactions(sub.data.transactions);
          setSelectedTxId(sub.data.tx.id);
          fetchSettings();
          showToast(
            qr?.crcValid === false
              ? `🚨 ตรวจพบ QR ไม่ผ่าน CRC-16 — กักบิล ${sub.data.tx.id} เข้าคิว REVIEW แล้ว`
              : `◈ CE VISION รับสลิป ${sub.data.tx.id} เรียบร้อย (${sub.data.tx.status}${qr?.transRef ? ' · 🔐QR✓' : ''})`
          );
          return;
        }
      }
      showToast(
        qr?.crcValid === false
          ? `🚨 อ่านสลิปแล้ว แต่ QR ไม่ผ่าน CRC-16 — กรุณาตรวจสอบก่อนกดยืนยัน`
          : conf >= 90
          ? `◈ CE VISION อ่านสลิปเรียบร้อย (${p.bank || ''} ฿${p.thb || 0}${qr?.transRef ? ' · 🔐 Mini-QR✓' : ''}) — พร้อมยืนยันได้เลย`
          : `◈ CE VISION อ่านสลิปแล้ว — กรุณาตรวจข้อมูลก่อนกดยืนยัน`
      );
    } catch (err) {
      showToast(`❌ อ่านรูปสลิปไม่สำเร็จ: ${String(err)}`);
    } finally {
      setLoadingAction(null);
    }
  }

  async function handleScanSubmit(forceDuplicate = false) {
    setLoadingAction('scan');
    try {
      const qrFields = scanQrInfo
        ? {
            transRef: scanQrInfo.transRef,
            sendingBankId: scanQrInfo.sendingBankId,
            sendingBankCode: scanQrInfo.sendingBankCode,
            qrVerified: Boolean(scanQrInfo.isThaiSlipQr && scanQrInfo.crcValid),
            qrCrcValid: scanQrInfo.crcValid,
            qrPayload: scanQrInfo.rawPayload,
            fingerprint: scanQrInfo.transRef
              ? `QRREF-${scanQrInfo.sendingBankId || ''}-${scanQrInfo.transRef}`
              : undefined,
          }
        : {};
      const { res, data } = await submitSlipPayload({
        thb: Number(scanThb),
        bank: scanBank,
        account: scanAccount,
        sender: scanSender,
        confidence: Number(scanConfidence),
        slipDate: scanSlipDate,
        forceDuplicate,
        ...qrFields,
      });
      if (!res.ok) {
        setScanResultMsg(data.error === 'ocr_failed' ? MSG.OCR_FAIL() : `❌ ${data.message || data.error || 'รับสลิปไม่สำเร็จ'}`);
        showToast(`❌ ${data.message || 'อ่านสลิปล้มเหลว'}`);
        if (data.error === 'no_pin') setPanelMode('pin');
        return;
      }
      setSummary(data.summary);
      setTransactions(data.transactions);
      fetchSettings();

      if (data.duplicate && data.originalTx) {
        setScanResultMsg(
          MSG.DUPLICATE({
            id: data.originalTx.id,
            thb: fmtThb(data.originalTx.thb),
            usdt: fmtUsdt(data.originalTx.usdtExpected),
            rate: data.originalTx.rate?.toFixed?.(2) || '34.23',
            slip_time: data.originalTx.slipDate || data.originalTx.time,
          })
        );
        showToast(
          `⛔ พบสลิปซ้ำข้ามห้อง (${data.originalTx.id} · ${data.duplicateRoom || 'DESK'})`
        );
        return;
      }

      setScanQrInfo(null);
      const tx: Transaction = data.tx;
      setSelectedTxId(tx.id);
      setPanelMode('tx');

      if (tx.dateMismatch) {
        setScanResultMsg(
          MSG.SLIP_DATE_MISMATCH({
            thb: fmtThb(tx.thb),
            rate: tx.rate.toFixed(2),
            bank: tx.bank,
            account: tx.account,
            slip_time: tx.slipDate || scanSlipDate,
          })
        );
      } else if (tx.status === 'MISMATCH') {
        setScanResultMsg(
          MSG.BANK_MISMATCH({
            thb: fmtThb(tx.thb),
            rate: tx.rate.toFixed(2),
            bank: tx.bank,
            account: tx.account,
            slip_time: tx.slipDate || scanSlipDate,
          })
            .replace('[PIN_BANK]', data.summary.pinnedBank.code)
            .replace('[PIN_ACCOUNT]', data.summary.pinnedBank.account)
        );
      } else if (tx.status === 'REVIEW') {
        setScanResultMsg(
          MSG.OCR_LOW_CONFIDENCE({
            thb: fmtThb(tx.thb),
            bank: tx.bank,
            account: tx.account,
            name: tx.sender,
            rate: tx.rate.toFixed(2),
            confidence: tx.confidence,
            slip_time: tx.slipDate || scanSlipDate,
          })
        );
      } else {
        setScanResultMsg(
          MSG.OCR_READY({
            thb: fmtThb(tx.thb),
            usdt: fmtUsdt(tx.usdtExpected),
            bank: tx.bank,
            account: tx.account,
            name: tx.sender,
            rate: tx.rate.toFixed(2),
            confidence: tx.confidence,
            slip_time: tx.slipDate || scanSlipDate,
          })
        );
      }
      showToast(`✅ รับสลิป ${tx.id} เรียบร้อย (${tx.dateMismatch ? 'วันที่ไม่ตรง' : tx.status})`);
    } catch (e) {
      showToast(`❌ ประมวลผลสลิปล้มเหลว: ${String(e)}`);
    } finally {
      setLoadingAction(null);
    }
  }

  async function handleSmartPinSubmit(sendToTelegram: boolean, pinInTelegram = true) {
    setLoadingAction(sendToTelegram ? 'smart-pin-tg' : 'smart-pin');
    try {
      const res = await fetch('/api/dashboard/smart-pin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          rawText: smartPinInput,
          sendToTelegram,
          pinInTelegram,
          chatId: smartPinRoomId || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        showToast(`❌ ${data.message || 'แปลงข้อมูลบัญชีไม่สำเร็จ'}`);
        return;
      }
      setSummary(data.summary);
      if (Array.isArray(data.banks)) setBanks(data.banks);
      if (Array.isArray(data.rooms)) setActiveRooms(data.rooms);
      setPinCodeInput(data.pinnedBank.code);
      setLimitInput(String(data.summary.limitThb));

      if (sendToTelegram) {
        if (data.telegram?.ok) {
          showToast(
            data.pinned
              ? `📌 ปักหมุดบัญชีเข้า Telegram สำเร็จ! (Message #${data.telegram.messageId})`
              : pinInTelegram
              ? `📨 ส่งการ์ดเข้า Telegram แล้ว (ปักหมุดอัตโนมัติไม่สำเร็จ — ตั้งบอทเป็นแอดมินพร้อมสิทธิ์ Pin Messages)`
              : `📨 ส่งการ์ดบัญชีเข้า Telegram แล้ว (Message #${data.telegram.messageId})`
          );
        } else {
          showToast(
            `⚠️ บันทึก PIN ในเว็บแล้ว แต่ส่งเข้า Telegram ไม่สำเร็จ: ${data.telegram?.description || 'ตรวจสอบการเชื่อมต่อบอท'}`
          );
        }
      } else {
        showToast(`📌 เปลี่ยนบัญชีรับเงินเป็น ${data.pinnedBank.code} · ${data.pinnedBank.account} แล้ว`);
      }
      setPanelMode('tx');
    } catch (e) {
      showToast(`❌ Smart PIN ล้มเหลว: ${String(e)}`);
    } finally {
      setLoadingAction(null);
    }
  }

  async function handleUpdatePin(sendToTelegram = false) {
    setLoadingAction(sendToTelegram ? 'pin-tg' : 'pin');
    try {
      const res = await fetch('/api/dashboard/pin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          code: pinCodeInput,
          limitThb: Number(limitInput),
          sendToTelegram,
          pinInTelegram: true,
        }),
      });
      const data = await res.json();
      if (res.ok && data.ok) {
        setSummary(data.summary);
        showToast(
          sendToTelegram && data.telegram?.ok
            ? `📌 ปักหมุดบัญชีเข้า Telegram สำเร็จ (${data.pinned ? 'Pinned ✓' : 'Sent ✓'})`
            : `📌 เปลี่ยนบัญชีหลักเป็น ${data.pinnedBank.code} แล้ว`
        );
        setPanelMode('tx');
      } else {
        showToast(`❌ ${data.message || data.error || 'เปลี่ยนบัญชีไม่สำเร็จ'}`);
      }
    } catch (e) {
      showToast(`❌ เชื่อมต่อไม่สำเร็จ (Network error): ${String(e)}`);
    } finally {
      setLoadingAction(null);
    }
  }

  async function handleUpdateRate() {
    setLoadingAction('rate');
    try {
      const res = await fetch('/api/dashboard/rate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rate: Number(rateInput) }),
      });
      const data = await res.json();
      if (res.ok && data.ok) {
        setSummary(data.summary);
        if (Array.isArray(data.transactions)) setTransactions(data.transactions);
        if (Array.isArray(data.rooms)) setActiveRooms(data.rooms);
        showToast(`💱 ตั้งเรทโต๊ะเป็น ${data.rate.toFixed(2)} THB แล้ว (คำนวณยอดต้องส่งใหม่ทันที)`);
        setPanelMode('tx');
      } else {
        showToast(`❌ ${data.message || data.error || 'ตั้งเรทไม่สำเร็จ'}`);
      }
    } catch (e) {
      showToast(`❌ เชื่อมต่อไม่สำเร็จ (Network error): ${String(e)}`);
    } finally {
      setLoadingAction(null);
    }
  }

  async function handleAutoRate() {
    setLoadingAction('rate-auto');
    try {
      const res = await fetch('/api/dashboard/rate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ auto: true }),
      });
      const data = await res.json();
      if (res.ok && data.ok) {
        setSummary(data.summary);
        if (Array.isArray(data.transactions)) setTransactions(data.transactions);
        if (Array.isArray(data.rooms)) setActiveRooms(data.rooms);
        setRateInput(String(data.rate));
        showToast(`🤖 ตั้งเรทอัตโนมัติตาม Binance TH: ${data.rate.toFixed(2)} THB`);
        setPanelMode('tx');
      } else {
        showToast(`❌ ${data.message || data.error || 'ดึงเรทตลาดไม่สำเร็จ'}`);
      }
    } catch (e) {
      showToast(`❌ เชื่อมต่อไม่สำเร็จ (Network error): ${String(e)}`);
    } finally {
      setLoadingAction(null);
    }
  }

  async function handleNewCycle() {
    setLoadingAction('cycle');
    try {
      const res = await fetch('/api/dashboard/new-cycle', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ keepPending: true }),
      });
      const data = await res.json();
      if (res.ok && data.ok) {
        setSummary(data.summary);
        setTransactions(data.transactions);
        setCycleHistory(data.cycleHistory || []);
        showToast(`🔄 ปิดรอบ ${data.oldCycle} → เปิดรอบ ${data.newCycle} สำเร็จ`);
        setPanelMode('tx');
      } else {
        showToast(`❌ ${data.message || data.error || 'ปิดรอบไม่สำเร็จ'}`);
      }
    } catch (e) {
      showToast(`❌ เชื่อมต่อไม่สำเร็จ (Network error): ${String(e)}`);
    } finally {
      setLoadingAction(null);
    }
  }

  async function handleGoLive() {
    if (!window.confirm('เริ่มใช้งานจริง: ล้างรายการทั้งหมด + ประวัติรอบ + บัญชี PIN แล้วเปิดรอบใหม่ยอด 0\n(Start real use: wipe all data)\n\nยืนยันหรือไม่?')) return;
    setLoadingAction('reset');
    try {
      const res = await fetch('/api/dashboard/go-live', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ confirm: 'GO-LIVE' }),
      });
      const data = await res.json();
      if (res.ok && data.ok) {
        setSummary(data.summary);
        setTransactions(data.transactions);
        if (Array.isArray(data.cycleHistory)) setCycleHistory(data.cycleHistory);
        setSelectedTxId(null);
        setPanelMode('pin');
        showToast(`🟢 เริ่มใช้งานจริง รอบ ${data.summary?.cycle} — ตั้งบัญชีรับเงิน (Smart PIN) ก่อนรับสลิป`);
      } else {
        showToast(`❌ ${data.message || data.error || 'เริ่มใช้งานจริงไม่สำเร็จ'}`);
      }
    } catch (e) {
      showToast(`❌ เชื่อมต่อไม่สำเร็จ (Network error): ${String(e)}`);
    } finally {
      setLoadingAction(null);
    }
  }

  async function handleVerifyBot() {
    setLoadingAction('tg-verify');
    setTgStatusBanner(null);
    try {
      const res = await fetch('/api/telegram/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ botToken: botTokenInput }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        const msg = `ตรวจสอบบอทไม่สำเร็จ: ${data.description || 'Invalid Token'}`;
        setTgStatusBanner({ ok: false, text: msg });
        showToast(`❌ ${msg}`);
        return;
      }
      setBotInfo(data.bot);
      const okMsg = `เชื่อมต่อบอทสำเร็จ: @${data.bot.username} (${data.bot.firstName}) · ${data.latencyMs}ms`;
      setTgStatusBanner({ ok: true, text: okMsg });
      showToast(`✅ ${okMsg}`);
    } catch (e) {
      showToast(`❌ เชื่อมต่อไม่สำเร็จ (Network error): ${String(e)}`);
    } finally {
      setLoadingAction(null);
    }
  }

  async function handleBindWebhook() {
    setLoadingAction('tg-bind-wh');
    setTgStatusBanner(null);
    try {
      const res = await fetch('/api/telegram/bind-webhook', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ botToken: botTokenInput || undefined }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        const msg = `ผูก Webhook ไม่สำเร็จ: ${data.description || 'Error'}`;
        setTgStatusBanner({ ok: false, text: msg });
        showToast(`❌ ${msg}`);
        return;
      }
      if (data.bot) setBotInfo(data.bot);
      const okMsg = `ผูก Webhook สำเร็จ → ${data.webhookUrl}`;
      setTgStatusBanner({ ok: true, text: okMsg });
      showToast(`✅ ${okMsg}`);
    } catch (e) {
      showToast(`❌ เชื่อมต่อไม่สำเร็จ: ${String(e)}`);
    } finally {
      setLoadingAction(null);
    }
  }

  async function handleDetectChats() {
    setLoadingAction('tg-detect');
    try {
      const res = await fetch('/api/telegram/detect-chats', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ botToken: botTokenInput }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setTgStatusBanner({ ok: false, text: data.description || 'ดึงแชทไม่สำเร็จ' });
        return;
      }
      setDetectedChats(data.chats || []);
      if (data.chats?.length > 0) {
        if (!chatIdInput) setChatIdInput(data.chats[0].id);
        setTgStatusBanner({ ok: true, text: `พบห้องแชท ${data.chats.length} รายการ — คลิกเลือกได้เลย` });
      } else {
        setTgStatusBanner({ ok: false, text: 'ยังไม่พบแชทล่าสุด กรุณาทักบอท 1 ครั้งแล้วลองใหม่' });
      }
    } catch (e) {
      showToast(`❌ เชื่อมต่อไม่สำเร็จ (Network error): ${String(e)}`);
    } finally {
      setLoadingAction(null);
    }
  }

  function handleExportTransactionsCsv() {
    if (transactions.length === 0) {
      showToast('⚠️ ยังไม่มีรายการบิลในรอบนี้สำหรับส่งออก');
      return;
    }
    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const headers = [
      'รหัสบิล',
      'เวลา',
      'ผู้โอน',
      'ธนาคาร',
      'เลขบัญชี',
      'ยอดเงิน (THB)',
      'เรท (THB/USDT)',
      'ต้องส่ง (USDT)',
      'โอนแล้ว (USDT)',
      'คงเหลือ (USDT)',
      'สถานะ',
      'หมายเหตุ',
    ];
    const rows = transactions.map((t) => {
      const rem = Math.max(0, Number((t.usdtExpected - t.usdtSent).toFixed(2)));
      return [
        t.id,
        t.slipDate || t.time,
        t.sender,
        t.bank,
        t.account,
        t.thb,
        t.rate,
        t.usdtExpected,
        t.usdtSent,
        rem,
        t.status,
        t.notes || '',
      ]
        .map(esc)
        .join(',');
    });
    const csv = '\uFEFF' + [headers.map(esc).join(','), ...rows].join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ce-vault-bills-${summary?.cycle || 'CYCLE'}-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast(`📥 ส่งออกรายการบิล ${transactions.length} รายการเป็นไฟล์ CSV สำเร็จ!`);
  }

  async function handleSaveSettings(
    clearToken = false,
    nextAdmins?: string[],
    nextCustomLinks?: Array<{ id: string; title: string; desc?: string; badge?: string; url: string }>,
    nextNotifyEvents?: NotifyEvents
  ) {
    setLoadingAction('save-settings');
    try {
      const res = await fetch('/api/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          botToken: clearToken ? '' : botTokenInput || undefined,
          clearToken,
          chatId: chatIdInput,
          notifyEvents: nextNotifyEvents ?? notifyEvents,
          rateSpread: Number(spreadInput),
          customApiBaseUrl: customApiUrlInput,
          customBotNotice: customBotNoticeInput,
          customHubLinks: nextCustomLinks ?? customHubLinks,
          adminWhitelist: nextAdmins ?? adminWhitelist,
        }),
      });
      const data = await res.json();
      if (res.ok && data.ok) {
        setBotTokenInput('');
        if (clearToken) setBotInfo(null);
        setHasSavedToken(Boolean(data.telegram?.hasToken));
        setMaskedToken(data.telegram?.maskedToken || '');
        if (data.telegram?.botInfo !== undefined) setBotInfo(data.telegram.botInfo);
        if (Array.isArray(data.customHubLinks)) setCustomHubLinks(data.customHubLinks);
        if (Array.isArray(data.adminWhitelist)) setAdminWhitelist(data.adminWhitelist);
        if (Array.isArray(data.roomWallets)) setRoomWallets(data.roomWallets);
        setAutoCfg({ rateSpread: Number(spreadInput) || 0.3 });
        await fetchVault();
        setTgStatusBanner({
          ok: true,
          text: clearToken ? 'ล้าง Token บอทแล้ว' : 'บันทึกการตั้งค่าเรียบร้อยแล้ว (Settings Saved)',
        });
        showToast('✅ บันทึกการตั้งค่าสำเร็จ');
      } else {
        setTgStatusBanner({ ok: false, text: data.message || data.description || 'บันทึกไม่สำเร็จ' });
        showToast(`❌ ${data.message || data.description || 'บันทึกไม่สำเร็จ'}`);
      }
    } catch (e) {
      showToast(`❌ เชื่อมต่อไม่สำเร็จ (Network error): ${String(e)}`);
    } finally {
      setLoadingAction(null);
    }
  }

  async function handleAddAdminEntry() {
    const cleaned = newAdminInput.trim().replace(/^@/, '').toLowerCase();
    if (!cleaned) return;
    const next = [...new Set([...adminWhitelist, cleaned])];
    setAdminWhitelist(next);
    setNewAdminInput('');
    await handleSaveSettings(false, next);
  }

  async function handleRemoveAdminEntry(target: string) {
    const next = adminWhitelist.filter((x) => x !== target);
    setAdminWhitelist(next);
    await handleSaveSettings(false, next);
  }

  async function handleAddCustomHubLink() {
    const title = newLinkTitle.trim();
    let url = newLinkUrl.trim();
    if (!title || !url) {
      showToast('⚠️ กรุณากรอกชื่อปุ่มและ URL ลิงก์');
      return;
    }
    if (!/^(https?:\/\/|tg:\/\/|\/)/i.test(url)) {
      url = `https://${url}`;
    }
    const next = [
      ...customHubLinks,
      {
        id: `lnk-${Date.now().toString(36)}`,
        title,
        desc: newLinkDesc.trim(),
        badge: newLinkBadge.trim(),
        url,
      },
    ].slice(0, 12);
    setCustomHubLinks(next);
    setNewLinkTitle('');
    setNewLinkUrl('');
    setNewLinkDesc('');
    setNewLinkBadge('');
    await handleSaveSettings(false, undefined, next);
  }

  async function handleRemoveCustomHubLink(id: string) {
    const next = customHubLinks.filter((x) => x.id !== id);
    setCustomHubLinks(next);
    await handleSaveSettings(false, undefined, next);
  }

  async function handleBindCustomerWallet(action: 'set' | 'clear', targetChatId?: string) {
    const cid = (targetChatId ?? cwRoomInput.trim()) || 'MAIN';
    if (action === 'set' && !cwAddressInput.trim()) {
      showToast('⚠️ กรุณาระบุเลขกระเป๋า (TRC20 / BEP20 / Solana / UID)');
      return;
    }
    setLoadingAction('bind-cwallet');
    try {
      const res = await fetch('/api/dashboard/customer-wallet', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action,
          chatId: cid,
          walletInput: action === 'set' ? cwAddressInput.trim() : '',
        }),
      });
      const data = await res.json();
      if (res.ok && data.ok) {
        if (Array.isArray(data.roomWallets)) setRoomWallets(data.roomWallets);
        if (action === 'set') setCwAddressInput('');
        showToast(action === 'clear' ? '🗑️ ล้างกระเป๋ารับเหรียญของห้องแล้ว' : '💎 ผูกกระเป๋ารับเหรียญลูกค้าสำเร็จ!');
      } else {
        showToast(`❌ ${data.message || 'ผูกกระเป๋าไม่สำเร็จ'}`);
      }
    } catch (e) {
      showToast(`❌ เชื่อมต่อไม่สำเร็จ: ${String(e)}`);
    } finally {
      setLoadingAction(null);
    }
  }

  async function handleSendTelegramLive(customText?: string, eventLabel = 'live-test', media?: VaultMediaKey) {
    setLoadingAction(`tg-send:${eventLabel}`);
    try {
      const res = await fetch('/api/telegram/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          botToken: botTokenInput || undefined,
          chatId: chatIdInput || undefined,
          text: customText ?? (customTestMsg.trim() || undefined),
          media,
          event: eventLabel,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setTgStatusBanner({ ok: false, text: data.description || 'ส่งไม่สำเร็จ' });
        showToast(`❌ ส่งไม่สำเร็จ: ${data.description || 'Error'}`);
        return;
      }
      setTgStatusBanner({ ok: true, text: `ส่งเข้า ${data.chatTitle} สำเร็จ! (msg #${data.messageId} · ${data.latencyMs}ms)` });
      showToast(`🚀 ส่งเข้า Telegram สำเร็จ (#${data.messageId})`);
    } catch (e) {
      showToast(`❌ เชื่อมต่อไม่สำเร็จ (Network error): ${String(e)}`);
    } finally {
      setLoadingAction(null);
    }
  }

  async function handleRefreshMarketNow() {
    setLoadingAction('refresh-mkt');
    try {
      const res = await fetch('/api/market?refresh=1');
      if (res.ok) {
        const m = await res.json();
        setMarket(m);
        await fetchVault();
        showToast(`📈 อัปเดต Binance TH: ${m.rate?.toFixed(2) || '—'} THB`);
      } else {
        showToast('❌ ดึงเรทตลาดไม่สำเร็จ (Market unavailable)');
      }
    } catch (e) {
      showToast(`❌ เชื่อมต่อไม่สำเร็จ (Network error): ${String(e)}`);
    } finally {
      setLoadingAction(null);
    }
  }

  async function handlePingApi() {
    setLoadingAction('ping-api');
    try {
      const t0 = performance.now();
      const res = await fetch('/api/healthz');
      const ms = Math.round(performance.now() - t0);
      setApiLatencyMs(ms);
      setApiHealthy(res.ok);
      showToast(res.ok ? `🩺 API ปกติ (200 OK · ${ms}ms)` : `❌ API ผิดปกติ (${res.status})`);
    } catch {
      setApiHealthy(false);
      showToast('❌ เชื่อมต่อ API ไม่ได้');
    } finally {
      setLoadingAction(null);
    }
  }

  async function copyText(txt: string, label = 'คัดลอกข้อความแล้ว') {
    try {
      if (!navigator.clipboard) throw new Error('clipboard unavailable');
      await navigator.clipboard.writeText(txt);
      showToast(`📋 ${label}`);
      return;
    } catch {
      // Fallback for http / in-app browsers / denied permission
      try {
        const ta = document.createElement('textarea');
        ta.value = txt;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        const ok = document.execCommand('copy');
        document.body.removeChild(ta);
        showToast(ok ? `📋 ${label}` : '❌ คัดลอกไม่สำเร็จ — กรุณากดค้างเพื่อคัดลอกเอง');
      } catch {
        showToast('❌ คัดลอกไม่สำเร็จ — กรุณากดค้างเพื่อคัดลอกเอง');
      }
    }
  }

  function renderBotPayloadForTx(tx: Transaction): TelegramCardPayload {
    if (!summary) return MSG_PAYLOAD.OCR_LOADING();
    const slipStamp = tx.slipDate || formatThaiSlipDateTime();
    if (tx.dateMismatch) {
      return MSG_PAYLOAD.SLIP_DATE_MISMATCH({
        thb: fmtThb(tx.thb),
        rate: tx.rate.toFixed(2),
        bank: tx.bank,
        account: tx.account,
        slip_time: slipStamp,
      });
    }
    if (tx.status === 'READY') {
      return MSG_PAYLOAD.OCR_READY({
        thb: fmtThb(tx.thb),
        usdt: fmtUsdt(tx.usdtExpected),
        usdt_expected: fmtUsdt(tx.usdtExpected),
        usdt_sent: fmtUsdt(tx.usdtSent),
        usdt_outstanding: fmtUsdt(Math.max(0, tx.usdtExpected - tx.usdtSent)),
        bank: tx.bank,
        account: tx.account,
        name: tx.sender,
        rate: tx.rate.toFixed(2),
        confidence: tx.confidence,
        slip_time: slipStamp,
      });
    }
    if (tx.status === 'PENDING') {
      return MSG_PAYLOAD.TX_QUEUED({
        id: tx.id,
        thb: fmtThb(tx.thb),
        usdt: fmtUsdt(tx.usdtExpected),
        usdt_sent: fmtUsdt(tx.usdtSent),
        usdt_outstanding: fmtUsdt(Math.max(0, tx.usdtExpected - tx.usdtSent)),
        bank: tx.bank,
        account: tx.account,
        rate: tx.rate.toFixed(2),
        slip_time: slipStamp,
      });
    }
    if (tx.status === 'SETTLED') {
      return MSG_PAYLOAD.TX_SETTLED({
        id: tx.id,
        thb: fmtThb(tx.thb),
        usdt: fmtUsdt(tx.usdtSent),
        usdt_expected: fmtUsdt(tx.usdtExpected),
        bank: tx.bank,
        account: tx.account,
        rate: tx.rate.toFixed(2),
        slip_time: slipStamp,
      });
    }
    if (tx.status === 'SHORT') {
      return MSG_PAYLOAD.TX_SHORT({
        id: tx.id,
        thb: fmtThb(tx.thb),
        rate: tx.rate.toFixed(2),
        bank: tx.bank,
        account: tx.account,
        usdt_expected: fmtUsdt(tx.usdtExpected),
        usdt_sent: fmtUsdt(tx.usdtSent),
        usdt_short: fmtUsdt(Math.max(0, tx.usdtExpected - tx.usdtSent)),
        slip_time: slipStamp,
      });
    }
    if (tx.status === 'MISMATCH') {
      return MSG_PAYLOAD.BANK_MISMATCH({
        thb: fmtThb(tx.thb),
        rate: tx.rate.toFixed(2),
        bank: tx.bank,
        account: tx.account,
        pin_bank: summary.pinnedBank.code,
        pin_account: summary.pinnedBank.account,
        slip_time: slipStamp,
      });
    }
    if (tx.status === 'REVIEW') {
      return MSG_PAYLOAD.OCR_LOW_CONFIDENCE({
        thb: fmtThb(tx.thb),
        bank: tx.bank,
        account: tx.account,
        name: tx.sender,
        rate: tx.rate.toFixed(2),
        confidence: tx.confidence,
        slip_time: slipStamp,
      });
    }
    if (tx.status === 'REJECTED') {
      return MSG_PAYLOAD.TX_REJECTED({ id: tx.id, thb: fmtThb(tx.thb), reason: tx.notes || 'ปฏิเสธรายการ' });
    }
    if (tx.status === 'REVERSED') {
      return MSG_PAYLOAD.TX_REVERSED({ id: tx.id, thb: fmtThb(tx.thb), usdt: fmtUsdt(tx.usdtSent), operator: 'ADMIN', reason: tx.notes || 'ยกเลิก' });
    }
    return MSG_PAYLOAD.OCR_LOADING();
  }

  function renderBotMessageForTx(tx: Transaction): string {
    if (!summary) return '';
    return renderBotPayloadForTx(tx).text;
  }

  const smartPinPreview = parseSmartPinText(smartPinInput, Number(limitInput) || summary?.limitThb || 500000);
  const tgConnected = Boolean((hasSavedToken || botTokenInput.trim()) && chatIdInput.trim());

  const activeDeskRate = summary?.rate && summary.rate > 0 ? summary.rate : 34.23;

  useEffect(() => {
    if (calcSource === 'thb') {
      const n = Number(String(calcThb).replace(/,/g, ''));
      setCalcUsdt(Number.isFinite(n) && n > 0 ? (n / activeDeskRate).toFixed(2) : '');
    } else {
      const u = Number(String(calcUsdt).replace(/,/g, ''));
      setCalcThb(Number.isFinite(u) && u > 0 ? Math.round(u * activeDeskRate).toString() : '');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeDeskRate]);

  function handleCalcThbInput(val: string) {
    setCalcSource('thb');
    setCalcThb(val);
    const n = Number(val.replace(/,/g, ''));
    setCalcUsdt(Number.isFinite(n) && n > 0 ? (n / activeDeskRate).toFixed(2) : '');
  }

  function handleCalcUsdtInput(val: string) {
    setCalcSource('usdt');
    setCalcUsdt(val);
    const u = Number(val.replace(/,/g, ''));
    setCalcThb(Number.isFinite(u) && u > 0 ? Math.round(u * activeDeskRate).toString() : '');
  }

  function copyFullPinForm() {
    if (!summary?.pinnedBank?.account) {
      focusPanel();
      setPanelMode('pin');
      showToast('⚠️ กรุณาตั้งบัญชีรับเงิน (Smart PIN) ก่อนคัดลอก');
      return;
    }
    const asset = resolveBankAsset(summary.pinnedBank.code);
    const fullForm = [
      `ธนาคาร: ${asset.thai} (${summary.pinnedBank.code})`,
      `เลขบัญชี: ${summary.pinnedBank.account}`,
      `ชื่อบัญชี: ${summary.pinnedBank.holder || '-'}`,
      `วงเงินรับ: ${fmtInt(summary.limitThb || 500000)} THB`,
    ].join('\n');
    void copyText(fullForm, 'คัดลอก ชื่อ / ธนาคาร / เลขบัญชี / วงเงิน ทั้งชุดแล้ว');
  }

  function copyCustomerQuote() {
    const thbNum = Number(String(calcThb).replace(/,/g, '')) || 0;
    const usdtNum = Number(String(calcUsdt).replace(/,/g, '')) || 0;
    const pinLine = summary?.pinnedBank?.account
      ? `\n🏦 ${resolveBankAsset(summary.pinnedBank.code).thai} · ${summary.pinnedBank.account} (${summary.pinnedBank.holder || ''})`
      : '';
    const quote = `💱 เรทวันนี้ ${activeDeskRate.toFixed(2)} THB/USDT\n💵 ยอดโอน ฿${fmtThb(thbNum)} ➔ รับ ${fmtUsdt(usdtNum)} USDT${pinLine}`;
    void copyText(quote, 'คัดลอกเรทและยอดคำนวณสำหรับส่งลูกค้าแล้ว');
  }

  const actionNeededCount = useMemo(
    () => transactions.filter((t) => ['READY', 'SHORT', 'MISMATCH', 'REVIEW', 'OCR'].includes(t.status)).length,
    [transactions]
  );

  const searchLower = txSearch.trim().toLowerCase();
  const filteredTransactions = useMemo(() => {
    return transactions.filter((t) => {
      if (queueFilter === 'ACTION' && !['READY', 'SHORT', 'MISMATCH', 'REVIEW', 'OCR'].includes(t.status)) return false;
      if (queueFilter === 'PENDING' && t.status !== 'PENDING') return false;
      if (queueFilter === 'SETTLED' && t.status !== 'SETTLED') return false;
      if (!searchLower) return true;
      const bankMeta = resolveBankAsset(t.bank);
      const hay = `${t.id} ${t.sender || ''} ${t.bank} ${bankMeta.thai} ${t.account || ''} ${t.thb} ${t.usdtExpected}`.toLowerCase();
      return hay.includes(searchLower);
    });
  }, [transactions, queueFilter, searchLower]);

  const defaultScanPayload = useMemo(
    () =>
      MSG_PAYLOAD.OCR_READY({
        thb: fmtThb(Number(scanThb || 10000)),
        usdt: fmtUsdt(Number(scanThb || 10000) / (summary?.rate || 34.23)),
        bank: scanBank,
        account: scanAccount,
        name: scanSender,
        rate: (summary?.rate || 34.23).toFixed(2),
        confidence: Number(scanConfidence || 98.7),
        slip_time: scanSlipDate,
      }),
    [scanThb, summary?.rate, scanBank, scanAccount, scanSender, scanConfidence, scanSlipDate]
  );
  const currentScanCard = scanResultMsg || defaultScanPayload.text;

  const pinnedAsset = resolveBankAsset(summary?.pinnedBank.code);

  return (
    <div className="ce-app-shell" style={{ minHeight: '100vh', background: 'var(--b0)', color: 'var(--t1)', display: 'flex', flexDirection: 'column' }}>
      {/* ── STREAMLINED ZERO-LAG TOP NAVIGATION BAR ── */}
      <header
        className="ce-lux-header"
        style={{
          background: '#08111f',
          borderBottom: '1px solid var(--br)',
          position: 'sticky',
          top: 0,
          zIndex: 50,
        }}
      >
        <div
          className="ce-header-inner"
          style={{
            maxWidth: '1280px',
            margin: '0 auto',
            padding: '10px 18px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '12px',
            flexWrap: 'wrap',
          }}
        >
          {/* Brand */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <img
              src="/ui/ico-bot.webp"
              alt="CE VAULT"
              style={{
                width: '36px',
                height: '36px',
                borderRadius: '50%',
                objectFit: 'cover',
                border: '1.5px solid var(--g)',
                flexShrink: 0,
              }}
            />
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '7px' }}>
                <h1 style={{ margin: 0, fontSize: '15px', fontWeight: 800, letterSpacing: '0.8px', color: 'var(--t1)', lineHeight: 1.2 }}>
                  CE VAULT
                </h1>
                <span
                  style={{
                    fontSize: '10px',
                    fontWeight: 700,
                    padding: '2px 7px',
                    borderRadius: '9999px',
                    background: 'var(--ga)',
                    color: 'var(--g)',
                    fontFamily: "'Space Mono', monospace",
                  }}
                >
                  {summary?.cycle || 'CE44'}
                </span>
              </div>
              <div style={{ fontSize: '10.5px', color: 'var(--t3)' }}>Operator Desk</div>
            </div>
          </div>

          {/* Essential Navigation Menu */}
          <nav
            className="ce-main-nav"
            aria-label="เมนูหลัก"
            style={{
              display: 'flex',
              gap: '5px',
              background: 'var(--b1)',
              padding: '4px',
              borderRadius: '12px',
              border: '1px solid var(--br)',
              flexWrap: 'wrap',
            }}
          >
            {(
              [
                { id: 'desk', label: 'หน้าหลัก', short: 'หน้าหลัก', img: '/ui/ico-home.webp' },
                { id: 'scan', label: 'รับสลิป', short: 'รับสลิป', img: '/ui/ico-scan.webp' },
                { id: 'settings', label: 'ตั้งค่า', short: 'ตั้งค่า', img: '/ui/ico-settings.webp' },
              ] as { id: MainTab; label: string; short: string; img: string }[]
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                id={`nav-${t.id}`}
                onClick={() => setActiveTab(t.id)}
                aria-current={activeTab === t.id ? 'page' : undefined}
                className="ce-nav-img-btn"
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '6px',
                  padding: '6px 13px 6px 9px',
                  borderRadius: '9px',
                  fontSize: '12.5px',
                  fontWeight: 700,
                  cursor: 'pointer',
                  border: activeTab === t.id ? '1px solid rgba(63, 224, 255, 0.45)' : '1px solid transparent',
                  background: activeTab === t.id ? 'var(--c)' : 'transparent',
                  color: activeTab === t.id ? 'var(--on-c)' : 'var(--t1)',
                }}
              >
                <img src={t.img} alt="" className="ce-nav-img-icon" />
                <span className="ce-nav-long">{t.label}</span>
                <span className="ce-nav-short">{t.short}</span>
              </button>
            ))}
            <a
              id="nav-links-hub"
              href="/links"
              className="ce-nav-img-btn"
              title="เปิดหน้ารวมลิงก์หลัก"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '6px',
                padding: '6px 12px',
                borderRadius: '9px',
                fontSize: '12.5px',
                fontWeight: 700,
                cursor: 'pointer',
                textDecoration: 'none',
                border: '1px solid rgba(212,175,55,0.28)',
                background: 'rgba(212, 175, 55, 0.08)',
                color: 'var(--g)',
              }}
            >
              <span aria-hidden="true">🔗</span>
              <span className="ce-nav-long">รวมลิงก์</span>
              <span className="ce-nav-short">ลิงก์</span>
            </a>
          </nav>

          {/* Live Market Rate & Refresh */}
          <button
            id="btn-refresh-market"
            onClick={handleRefreshMarketNow}
            title={`คลิกเพื่ออัปเดตเรทตลาดสดจาก Binance TH${apiLatencyMs !== null ? ` · API ${apiLatencyMs}ms` : ''}`}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '7px',
              padding: '6px 12px',
              borderRadius: '10px',
              background: 'var(--b2)',
              border: '1px solid var(--br)',
              color: 'var(--t1)',
              fontSize: '12px',
              cursor: 'pointer',
            }}
          >
            <span
              style={{
                width: '7px',
                height: '7px',
                borderRadius: '50%',
                background: apiHealthy ? 'var(--s)' : 'var(--d)',
              }}
            />
            <span style={{ color: 'var(--t3)', fontSize: '11px' }}>ตลาด</span>
            <strong style={{ color: 'var(--c)', fontFamily: "'Space Mono', monospace" }}>
              {market?.rate ? market.rate.toFixed(2) : summary?.marketRate ? summary.marketRate.toFixed(2) : '—'}
            </strong>
          </button>
        </div>
      </header>

      {/* ── TOAST ── */}
      {toast && (
        <div
          className="ce-toast-floating"
          style={{
            position: 'fixed',
            bottom: '20px',
            right: '20px',
            zIndex: 100,
            background: '#101a2c',
            border: '1px solid var(--cb)',
            color: 'var(--t1)',
            padding: '10px 16px',
            borderRadius: '10px',
            fontSize: '13px',
            fontWeight: 600,
            maxWidth: '400px',
          }}
        >
          {toast}
        </div>
      )}

      {/* ── MAIN CONTAINER ── */}
      <main style={{ flex: 1, maxWidth: '1280px', width: '100%', margin: '0 auto', padding: '16px 18px' }}>
        {/* ═══════════════════════════════════════════════════════ */}
        {/* TAB 1: หน้าหลัก (ESSENTIAL FAST OPERATOR DESK) */}
        {/* ═══════════════════════════════════════════════════════ */}
        {activeTab === 'desk' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
            {/* INTERACTIVE KPI STRIP: click any KPI to filter queue or adjust rate */}
            <section className="ce-kpi-strip" aria-label="สรุปยอดรอบนี้ (Cycle summary)">
              <button
                type="button"
                className={`ce-kpi ce-kpi--interactive ${queueFilter === 'ALL' && panelMode === 'tx' ? 'is-selected' : ''}`}
                onClick={() => {
                  setQueueFilter('ALL');
                  setPanelMode('tx');
                }}
                title="คลิกเพื่อดูรายการทั้งหมดในรอบนี้"
              >
                <div className="ce-kpi__label">รับเงินวันนี้ (THB In)</div>
                <div className="ce-kpi__value" style={{ color: 'var(--s)' }}>฿{fmtInt(summary?.receivedThb || 0)}</div>
                <div className="ce-kpi__hint">รอบ {summary?.cycle || 'CE44'} · {transactions.length} รายการ</div>
              </button>

              <button
                type="button"
                className={`ce-kpi ce-kpi--interactive ${queueFilter === 'SETTLED' ? 'is-selected' : ''}`}
                onClick={() => {
                  setQueueFilter('SETTLED');
                  setPanelMode('tx');
                }}
                title="คลิกเพื่อกรองเฉพาะรายการที่โอนเหรียญครบแล้ว"
              >
                <div className="ce-kpi__label">ส่งเหรียญแล้ว (USDT Out)</div>
                <div className="ce-kpi__value" style={{ color: 'var(--c)' }}>{fmtUsdt(summary?.sentUsdt || 0)}</div>
                <div className="ce-kpi__hint">สำเร็จ {summary?.counts?.SETTLED || 0} บิล · USDT</div>
              </button>

              <button
                type="button"
                className={`ce-kpi ce-kpi--interactive ${queueFilter === 'ACTION' ? 'is-selected' : ''}`}
                onClick={() => {
                  setQueueFilter('ACTION');
                  setPanelMode('tx');
                }}
                title="คลิกเพื่อกรองเฉพาะบิลที่ค้างส่งหรือต้องตรวจสอบ"
              >
                <div className="ce-kpi__label">ค้างส่ง / ส่งขาด (Pending)</div>
                <div className="ce-kpi__value" style={{ color: (summary?.shortUsdt || 0) > 0 ? 'var(--al)' : 'var(--w)' }}>
                  {fmtUsdt((summary?.pendingUsdt || 0) + (summary?.shortUsdt || 0))}
                </div>
                <div className="ce-kpi__hint">{actionNeededCount} รายการต้องจัดการ</div>
              </button>

              <button
                type="button"
                className={`ce-kpi ce-kpi--interactive ${panelMode === 'rate' ? 'is-selected' : ''}`}
                onClick={() => {
                  focusPanel();
                  setPanelMode('rate');
                }}
                title="คลิกเพื่อปรับเรทโต๊ะหรือสลับโหมดเรทออโต้"
              >
                <div className="ce-kpi__label">กำไรรอบนี้ (Net Profit)</div>
                <div className="ce-kpi__value" style={{ color: 'var(--g)' }}>฿{fmtInt(summary?.profitThb || 0)}</div>
                <div className="ce-kpi__hint">เรทห้อง {summary ? summary.rate.toFixed(2) : '—'} THB/USDT</div>
              </button>
            </section>

            {/* HERO ROW: PINNED BANK + RATE WITH LIVE CALCULATOR */}
            <div className="ce-hero-grid">
              {/* CARD A: บัญชีรับเงินวันนี้ + 1-Tap Copy Full Form */}
              <div
                className="ce-card ce-card--pin"
                style={{
                  background: 'var(--b2)',
                  border: '1px solid var(--br)',
                  borderRadius: '18px',
                  padding: '20px',
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'space-between',
                  gap: '16px',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '14px', minWidth: 0 }}>
                    {summary?.pinnedBank.account ? (
                      <BankLogo code={summary.pinnedBank.code} size={54} />
                    ) : (
                      <div style={{ width: 54, height: 54, borderRadius: 15, display: 'grid', placeItems: 'center', fontSize: 26, background: 'var(--b1)', border: '1px dashed #ff6d35', flexShrink: 0 }}>📌</div>
                    )}
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: '11px', color: 'var(--t3)', fontWeight: 600 }}>
                        📌 บัญชีรับเงินวันนี้ (Today's PIN)
                      </div>
                      {summary?.pinnedBank.account ? (
                        <>
                          <div style={{ fontSize: '17px', fontWeight: 800, color: 'var(--t1)', marginTop: '2px' }}>
                            {pinnedAsset.thai} ({summary.pinnedBank.code})
                          </div>
                          <div style={{ fontSize: '16px', color: 'var(--c)', fontFamily: "'Space Mono', monospace", fontWeight: 700, letterSpacing: '0.5px', marginTop: '2px' }}>
                            {summary.pinnedBank.account}
                          </div>
                          <div style={{ fontSize: '12.5px', color: 'var(--t2)', fontWeight: 600, marginTop: '1px' }}>
                            {summary.pinnedBank.holder || '—'}
                          </div>
                        </>
                      ) : (
                        <>
                          <div style={{ fontSize: '17px', fontWeight: 800, color: '#ff6d35', marginTop: '2px' }}>
                            ⚠️ ยังไม่ได้ตั้งบัญชี (No PIN)
                          </div>
                          <div style={{ fontSize: '12.5px', color: 'var(--t2)', marginTop: '2px' }}>
                            กด "เปลี่ยนบัญชี" เพื่อตั้งบัญชีหลักและปักหมุดเข้ากลุ่ม
                          </div>
                        </>
                      )}
                    </div>
                  </div>

                  <div style={{ display: 'flex', gap: '7px', flexWrap: 'wrap' }}>
                    <CeButton
                      variant="outline"
                      size="sm"
                      onClick={() => void handleSyncPinFromTelegram()}
                      loading={loadingAction === 'pin-sync-telegram'}
                    >
                      🔄 อัปเดต บช จากกลุ่ม
                    </CeButton>
                    {summary?.pinnedBank.account && (
                      <CeButton
                        variant="outline"
                        size="sm"
                        onClick={copyFullPinForm}
                        icon={<CeIcon name="copy" size={13} color="var(--c)" />}
                      >
                        คัดลอกทั้งชุด
                      </CeButton>
                    )}
                    <CeButton
                      variant="primary"
                      size="sm"
                      onClick={() => {
                        focusPanel();
                        setPanelMode('pin');
                      }}
                      icon={<CeIcon name="pin" size={14} color="var(--on-c)" />}
                    >
                      เปลี่ยนบัญชี
                    </CeButton>
                  </div>
                </div>

                {/* Clean Limit Progress Bar */}
                <div style={{ background: 'rgba(6, 16, 32, 0.72)', borderRadius: '13px', padding: '12px 14px', border: '1px solid var(--br)' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap', fontSize: '12px', marginBottom: '7px' }}>
                    <span style={{ color: 'var(--t2)' }}>
                      ใช้ไป <strong style={{ color: 'var(--t1)', fontFamily: "'Space Mono', monospace" }}>฿{fmtInt(summary?.usedThb || 0)}</strong> / ฿{fmtInt(summary?.limitThb || 500000)}
                    </span>
                    <span style={{ color: (summary?.usedPercent || 0) >= 85 ? 'var(--al)' : 'var(--s)', fontWeight: 700, fontFamily: "'Space Mono', monospace" }}>
                      เหลือ ฿{fmtInt(summary?.remainingThb || 0)} ({summary?.usedPercent || 0}%)
                    </span>
                  </div>
                  <div style={{ height: '8px', background: 'var(--b0)', borderRadius: '9999px', overflow: 'hidden' }}>
                    <div
                      style={{
                        width: `${Math.min(100, summary?.usedPercent || 0)}%`,
                        height: '100%',
                        background: (summary?.usedPercent || 0) >= 85 ? 'var(--al)' : 'linear-gradient(90deg, var(--c), var(--s))',
                        borderRadius: '9999px',
                        transition: 'width 0.3s ease',
                      }}
                    />
                  </div>
                </div>
              </div>

              {/* CARD B: เรทโต๊ะ & เครื่องคิดเลขคำนวณยอด THB ↔ USDT สด */}
              <div
                className="ce-card ce-card--rate"
                style={{
                  background: 'var(--b2)',
                  border: '1px solid var(--br)',
                  borderRadius: '18px',
                  padding: '20px',
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'space-between',
                  gap: '14px',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap' }}>
                  <div style={{ display: 'flex', alignItems: 'baseline', gap: '14px', flexWrap: 'wrap' }}>
                    <div>
                      <div style={{ fontSize: '11px', color: 'var(--t3)', fontWeight: 600 }}>💱 เรทโต๊ะวันนี้ (Desk Rate)</div>
                      <div style={{ fontSize: '27px', fontWeight: 800, color: 'var(--g)', fontFamily: "'Space Mono', monospace", lineHeight: 1.15 }}>
                        {activeDeskRate.toFixed(2)} <span style={{ fontSize: '12px', fontWeight: 600, color: 'var(--t2)' }}>THB/USDT</span>
                      </div>
                    </div>
                    <div style={{ fontSize: '12px', color: 'var(--t2)' }}>
                      Binance TH: <strong style={{ color: 'var(--c)', fontFamily: "'Space Mono', monospace" }}>{market?.rate ? market.rate.toFixed(2) : '—'}</strong>
                      <span style={{ marginLeft: '6px', fontSize: '10.5px', color: 'var(--t3)' }}>
                        ({market?.rateMode === 'auto' ? 'AUTO' : 'MANUAL'}
                        {market?.changePercent !== undefined ? ` · ${market.changePercent >= 0 ? '+' : ''}${market.changePercent.toFixed(2)}%` : ''})
                      </span>
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: '7px' }}>
                    <CeButton variant="outline" size="sm" onClick={() => { focusPanel(); setPanelMode('rate'); }}>
                      ปรับเรท
                    </CeButton>
                    <CeButton variant="ghost" size="sm" onClick={() => { focusPanel(); setPanelMode('cycle'); }}>
                      ปิดรอบ {summary?.cycle || 'CE44'}
                    </CeButton>
                  </div>
                </div>

                {/* Live Two-Way THB ↔ USDT Calculator */}
                <div className="ce-calc-box">
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' }}>
                    <span style={{ fontSize: '11.5px', fontWeight: 700, color: 'var(--t2)' }}>
                      ⚡ คำนวณยอดด่วน (พิมพ์ฝั่งไหนก็ได้)
                    </span>
                    <div style={{ display: 'flex', gap: '5px', flexWrap: 'wrap' }}>
                      {[10000, 50000, 100000].map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          className="ce-preset-pill"
                          onClick={() => handleCalcThbInput(String(preset))}
                        >
                          ฿{(preset / 1000).toFixed(0)}k
                        </button>
                      ))}
                      <button
                        type="button"
                        className="ce-preset-pill"
                        style={{ color: 'var(--c)', borderColor: 'var(--cb)' }}
                        onClick={copyCustomerQuote}
                        title="คัดลอกเรทพร้อมยอดคำนวณและเลขบัญชีส่งให้ลูกค้า"
                      >
                        📋 คัดลอกเรทแจ้งลูกค้า
                      </button>
                    </div>
                  </div>

                  <div className="ce-calc-row">
                    <label className="ce-calc-field" aria-label="ยอดเงินบาท THB">
                      <input
                        id="desk-calc-thb"
                        type="number"
                        inputMode="decimal"
                        value={calcThb}
                        onChange={(e) => handleCalcThbInput(e.target.value)}
                        placeholder="0"
                      />
                      <span className="ce-calc-unit">THB</span>
                    </label>
                    <span className="ce-calc-swap" style={{ color: 'var(--t3)', fontSize: '14px', fontWeight: 700 }}>⇄</span>
                    <label className="ce-calc-field" aria-label="ยอดเหรียญ USDT">
                      <input
                        id="desk-calc-usdt"
                        type="number"
                        inputMode="decimal"
                        step="0.01"
                        value={calcUsdt}
                        onChange={(e) => handleCalcUsdtInput(e.target.value)}
                        placeholder="0.00"
                        style={{ color: 'var(--c)' }}
                      />
                      <span className="ce-calc-unit" style={{ color: 'var(--c)' }}>USDT</span>
                    </label>
                  </div>
                </div>
              </div>
            </div>

            {/* WORKSPACE ROW: LEFT QUEUE + RIGHT CLEAR ACTION PANEL */}
            <div className="ce-workspace-grid">
              {/* LEFT: CLEAN TRANSACTION QUEUE WITH INSTANT SEARCH */}
              <div
                className="ce-card"
                style={{
                  background: 'var(--b1)',
                  border: '1px solid var(--br)',
                  borderRadius: '18px',
                  padding: '18px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '13px',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', flexWrap: 'wrap' }}>
                  <div>
                    <div style={{ fontSize: '15px', fontWeight: 800, color: 'var(--t1)' }}>
                      คิวรายการวันนี้ ({filteredTransactions.length})
                    </div>
                    <div style={{ fontSize: '11.5px', color: 'var(--t3)' }}>แตะที่รายการเพื่อโอนเหรียญ ตรวจสอบ หรือส่งใบเสร็จ</div>
                  </div>
                  <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                    <CeButton
                      variant="outline"
                      size="sm"
                      onClick={handleExportTransactionsCsv}
                    >
                      📥 Export CSV
                    </CeButton>
                    <CeButton
                      variant="primary"
                      size="sm"
                      onClick={() => setActiveTab('scan')}
                      icon={<CeIcon name="scan" size={14} color="var(--on-c)" />}
                    >
                      + รับสลิปใหม่
                    </CeButton>
                  </div>
                </div>

                {/* Instant Search Input */}
                <div className="ce-search-wrap">
                  <span className="ce-search-icon">
                    <CeIcon name="search" size={15} color="currentColor" />
                  </span>
                  <input
                    id="tx-queue-search"
                    type="search"
                    className="ce-search-input"
                    value={txSearch}
                    onChange={(e) => setTxSearch(e.target.value)}
                    placeholder="ค้นหาชื่อผู้โอน, ยอดเงิน, ธนาคาร หรือรหัสบิล #TX..."
                  />
                  {txSearch && (
                    <button
                      type="button"
                      className="ce-search-clear"
                      onClick={() => setTxSearch('')}
                      aria-label="ล้างคำค้นหา"
                    >
                      ×
                    </button>
                  )}
                </div>

                {/* Single-Row Scrollable Filter Pills */}
                <div className="ce-filter-scroll">
                  {(
                    [
                      { id: 'ALL', label: `ทั้งหมด (${transactions.length})` },
                      { id: 'ACTION', label: `ต้องจัดการ (${actionNeededCount})` },
                      { id: 'PENDING', label: `รอโอน (${summary?.counts?.PENDING || 0})` },
                      { id: 'SETTLED', label: `เสร็จแล้ว (${summary?.counts?.SETTLED || 0})` },
                    ] as { id: SimpleQueueFilter; label: string }[]
                  ).map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setQueueFilter(f.id)}
                      style={{
                        padding: '6px 13px',
                        borderRadius: '9999px',
                        fontSize: '12px',
                        fontWeight: 700,
                        whiteSpace: 'nowrap',
                        cursor: 'pointer',
                        border: queueFilter === f.id ? '1px solid var(--cb)' : '1px solid var(--br)',
                        background: queueFilter === f.id ? 'var(--ca)' : 'var(--b2)',
                        color: queueFilter === f.id ? 'var(--c)' : 'var(--t2)',
                      }}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>

                {/* Queue List */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  {filteredTransactions.map((tx) => {
                    const rMatch = tx.roomTitle ? tx.roomTitle.match(/\b(CE\s*\d+)\b/i) : null;
                    const roomChip = rMatch ? rMatch[1].replace(/\s+/g, '').toUpperCase() : tx.roomTitle?.slice(0, 10);
                    return (
                      <TxItem
                        key={tx.id}
                        id={tx.id}
                        thb={fmtThb(tx.thb)}
                        usdt={tx.isOutgoingPayout ? `-${fmtUsdt(tx.usdtSent)}` : fmtUsdt(tx.usdtExpected)}
                        isUsdtOnly={tx.thb === 0}
                        bank={tx.bank}
                        sender={tx.sender}
                        time={tx.time}
                        status={tx.status}
                        qrVerified={Boolean(tx.qrVerified || tx.transRef)}
                        qrCrcValid={tx.qrCrcValid}
                        roomLabel={roomChip}
                        selected={selectedTx?.id === tx.id && panelMode === 'tx'}
                        onClick={() => {
                          focusPanel();
                          setSelectedTxId(tx.id);
                          setPanelMode('tx');
                        }}
                      />
                    );
                  })}
                  {filteredTransactions.length === 0 && (
                    <div
                      style={{
                        padding: '32px 20px',
                        textAlign: 'center',
                        borderRadius: '14px',
                        background: 'var(--b2)',
                        border: '1px dashed var(--br)',
                        color: 'var(--t2)',
                        fontSize: '13px',
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'center',
                        gap: '10px',
                      }}
                    >
                      <div>
                        {txSearch
                          ? `ไม่พบรายการที่ตรงกับ "${txSearch}"`
                          : 'ยังไม่มีรายการธุรกรรมในหมวดนี้'}
                      </div>
                      {txSearch ? (
                        <CeButton variant="ghost" size="sm" onClick={() => setTxSearch('')}>
                          ล้างคำค้นหา
                        </CeButton>
                      ) : (
                        <CeButton
                          variant="outline"
                          size="sm"
                          onClick={() => setActiveTab('scan')}
                          icon={<CeIcon name="scan" size={14} color="var(--c)" />}
                        >
                          รับสลิปรายการแรกของรอบ
                        </CeButton>
                      )}
                    </div>
                  )}
                </div>
              </div>

              {/* RIGHT: FOCUSED ACTION PANEL */}
              <div
                ref={actionPanelRef}
                id="action-panel"
                className="ce-card"
                style={{
                  background: 'var(--b2)',
                  border: '1px solid var(--br)',
                  borderRadius: '18px',
                  padding: '22px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '18px',
                  position: 'sticky',
                  top: '76px',
                }}
              >
                {/* ── MODE 1A: READY-FOR-OPS EMPTY STATE (NEVER BLANK!) ── */}
                {panelMode === 'tx' && !selectedTx && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                      <div
                        style={{
                          width: '44px',
                          height: '44px',
                          borderRadius: '13px',
                          background: 'var(--ca)',
                          border: '1px solid var(--cb)',
                          display: 'grid',
                          placeItems: 'center',
                          flexShrink: 0,
                        }}
                      >
                        <CeIcon name="ready" size={22} color="var(--c)" />
                      </div>
                      <div>
                        <div style={{ fontSize: '15px', fontWeight: 800, color: 'var(--t1)' }}>
                          พร้อมรับรายการรอบ {summary?.cycle || 'CE44'}
                        </div>
                        <div style={{ fontSize: '12px', color: 'var(--t2)' }}>
                          ส่งรูปสลิปในกลุ่ม Telegram หรือกดรับสลิปผ่านหน้าเว็บได้ทันที
                        </div>
                      </div>
                    </div>

                    <div
                      style={{
                        background: 'var(--b1)',
                        borderRadius: '14px',
                        padding: '14px',
                        border: '1px solid var(--br)',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '8px',
                        fontSize: '12.5px',
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px' }}>
                        <span style={{ color: 'var(--t3)' }}>สถานะบัญชี PIN วันนี้</span>
                        <strong style={{ color: summary?.pinnedBank.account ? 'var(--s)' : 'var(--al)' }}>
                          {summary?.pinnedBank.account
                            ? `${summary.pinnedBank.code} · ${summary.pinnedBank.account}`
                            : 'ยังไม่ได้ตั้งบัญชีหลัก'}
                        </strong>
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px' }}>
                        <span style={{ color: 'var(--t3)' }}>เรทคำนวณปัจจุบัน</span>
                        <strong style={{ color: 'var(--g)', fontFamily: "'Space Mono', monospace" }}>
                          {activeDeskRate.toFixed(2)} THB/USDT
                        </strong>
                      </div>
                    </div>

                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                      <CeButton
                        variant="primary"
                        fullWidth
                        onClick={() => setActiveTab('scan')}
                        icon={<CeIcon name="scan" size={14} color="var(--on-c)" />}
                      >
                        รับสลิปใหม่
                      </CeButton>
                      <CeButton
                        variant="outline"
                        fullWidth
                        onClick={() => setPanelMode('pin')}
                        icon={<CeIcon name="pin" size={14} color="var(--c)" />}
                      >
                        ตั้งบัญชี PIN
                      </CeButton>
                    </div>
                  </div>
                )}

                {/* ── MODE 1: SELECTED TRANSACTION ── */}
                {panelMode === 'tx' && selectedTx && (
                  <>
                    {/* Header with Real Bank Logo */}
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                        <BankLogo code={selectedTx.bank} size={46} />
                        <div>
                          <div style={{ fontSize: '11px', color: 'var(--t3)', fontFamily: "'Space Mono', monospace" }}>
                            {selectedTx.id} · {selectedTx.slipDate || `${selectedTx.time} น.`}
                          </div>
                          <div style={{ fontSize: '20px', fontWeight: 800, color: 'var(--t1)', fontFamily: "'Space Mono', monospace" }}>
                            ฿{fmtThb(selectedTx.thb)}
                          </div>
                        </div>
                      </div>
                      <StatusBadge status={selectedTx.status} />
                    </div>

                    {/* Clean Key Details */}
                    <div
                      style={{
                        background: 'var(--b1)',
                        borderRadius: '14px',
                        padding: '15px',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '10px',
                        fontSize: '13px',
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                        <span style={{ color: 'var(--t3)' }}>
                          เรทห้องเวลานั้น (Room Rate)
                          {(selectedTxRoom?.title || selectedTx.roomTitle) && (
                            <span style={{ marginLeft: '6px', color: 'var(--g)', fontWeight: 700 }}>
                              · {selectedTxRoom?.title || selectedTx.roomTitle}
                            </span>
                          )}
                        </span>
                        {selectedTxIsUnpaidThb ? (
                          <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                            <input
                              className="ce-input"
                              type="number"
                              step="0.01"
                              value={actionRoomRate}
                              onChange={(e) => {
                                const val = e.target.value;
                                setActionRoomRate(val);
                                const nextR = Number(val);
                                if (Number.isFinite(nextR) && nextR > 0) {
                                  const nextExp = Number((selectedTx.thb / nextR).toFixed(2));
                                  setSettleAmount(String(Math.max(0, Number((nextExp - selectedTx.usdtSent).toFixed(2)))));
                                }
                              }}
                              style={{
                                width: '96px',
                                padding: '4px 8px',
                                fontSize: '13px',
                                fontWeight: 700,
                                textAlign: 'right',
                                fontFamily: "'Space Mono', monospace",
                                color: 'var(--g)',
                              }}
                            />
                            <span style={{ fontSize: '11.5px', color: 'var(--t3)', fontFamily: "'Space Mono', monospace" }}>
                              THB/U
                            </span>
                          </div>
                        ) : (
                          <strong style={{ color: 'var(--g)', fontFamily: "'Space Mono', monospace" }}>
                            {Number(selectedTx.rate || 0).toFixed(2)} THB/USDT
                          </strong>
                        )}
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: '8px' }}>
                        <span style={{ color: 'var(--t3)' }}>
                          ยอดต้องโอน (Expected)
                          {selectedTxIsUnpaidThb && Number.isFinite(parsedActionRate) && parsedActionRate > 0 && (
                            <span style={{ marginLeft: '6px', fontSize: '11px', color: 'var(--t3)', fontFamily: "'Space Mono', monospace" }}>
                              ({fmtThb(selectedTx.thb)} ÷ {parsedActionRate})
                            </span>
                          )}
                        </span>
                        <strong style={{ color: 'var(--c)', fontFamily: "'Space Mono', monospace", fontSize: '15px' }}>
                          {fmtUsdt(selectedTxLiveExpectedUsdt)} USDT
                        </strong>
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                        <span style={{ color: 'var(--t3)' }}>โอนไปแล้ว (Sent)</span>
                        <strong style={{ color: 'var(--s)', fontFamily: "'Space Mono', monospace" }}>
                          {fmtUsdt(selectedTx.usdtSent)} USDT
                        </strong>
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                        <span style={{ color: 'var(--t3)' }}>บัญชีสลิป (Slip Bank)</span>
                        <strong
                          style={{
                            color: selectedTx.bank.toUpperCase() === summary?.pinnedBank.code.toUpperCase() ? 'var(--s)' : '#ff6d35',
                            fontFamily: "'Space Mono', monospace",
                          }}
                        >
                          {resolveBankAsset(selectedTx.bank).thai} ({selectedTx.bank}) · {selectedTx.account}
                        </strong>
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                        <span style={{ color: 'var(--t3)' }}>ผู้โอน (Sender)</span>
                        <span>{selectedTx.sender}</span>
                      </div>
                      {(selectedTx.qrVerified || selectedTx.transRef || selectedTx.qrCrcValid === false) && (
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                          <span style={{ color: 'var(--t3)' }}>🔐 ผลตรวจ Mini-QR</span>
                          {selectedTx.qrCrcValid === false ? (
                            <strong style={{ color: '#ff5252', fontSize: '12px' }}>
                              ⚠️ CRC-16 ไม่ถูกต้อง (เสี่ยงตัดต่อ)
                            </strong>
                          ) : (
                            <span
                              onClick={() => {
                                if (selectedTx.transRef) {
                                  navigator.clipboard?.writeText(selectedTx.transRef);
                                  showToast(`📋 คัดลอกเลขอ้างอิง QR: ${selectedTx.transRef}`);
                                }
                              }}
                              title="คลิกเพื่อคัดลอกเลขอ้างอิงธุรกรรม Mini-QR"
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '6px',
                                padding: '3px 8px',
                                borderRadius: '8px',
                                background: 'rgba(68, 216, 149, 0.12)',
                                border: '1px solid rgba(68, 216, 149, 0.35)',
                                color: '#44d895',
                                fontSize: '11.5px',
                                fontWeight: 700,
                                fontFamily: "'Space Mono', monospace",
                                cursor: selectedTx.transRef ? 'pointer' : 'default',
                              }}
                            >
                              ✓ CRC-16 ผ่าน{selectedTx.sendingBankCode ? ` (${selectedTx.sendingBankCode})` : ''}
                              {selectedTx.transRef ? ` · ${selectedTx.transRef.slice(0, 18)}` : ''}
                            </span>
                          )}
                        </div>
                      )}
                      {selectedTx.notes && (
                        <div style={{ paddingTop: '10px', borderTop: '1px solid var(--br)', fontSize: '12px', color: 'var(--t2)' }}>
                          ℹ️ {selectedTx.notes}
                        </div>
                      )}
                    </div>

                    {/* MISMATCH FLOW WITH VISUAL BANK LOGO COMPARISON */}
                    {selectedTx.status === 'MISMATCH' && (
                      <div
                        style={{
                          background: 'rgba(255, 109, 53, 0.08)',
                          border: '1px solid rgba(255, 109, 53, 0.35)',
                          borderRadius: '14px',
                          padding: '16px',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: '12px',
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                            <BankLogo code={selectedTx.bank} size={38} />
                            <div>
                              <div style={{ fontSize: '10px', color: 'var(--t3)' }}>ในสลิป (Slip)</div>
                              <strong style={{ color: '#ff6d35', fontSize: '13px' }}>{selectedTx.bank}</strong>
                            </div>
                          </div>
                          <span style={{ fontSize: '20px', fontWeight: 800, color: '#ff6d35' }}>≠</span>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                            <div style={{ textAlign: 'right' }}>
                              <div style={{ fontSize: '10px', color: 'var(--t3)' }}>บัญชี PIN วันนี้</div>
                              <strong style={{ color: 'var(--s)', fontSize: '13px' }}>{summary?.pinnedBank.code}</strong>
                            </div>
                            <BankLogo code={summary?.pinnedBank.code} size={38} />
                          </div>
                        </div>

                        <input
                          className="ce-input"
                          value={overrideReason}
                          onChange={(e) => setOverrideReason(e.target.value)}
                          placeholder="เหตุผลอนุมัติพิเศษ (Override Reason)"
                        />

                        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                          <CeButton
                            variant="warning"
                            fullWidth
                            onClick={() =>
                              handleTxAction(selectedTx.id, 'override', {
                                reason: overrideReason,
                                rate: selectedTxRatePayload,
                              })
                            }
                            loading={loadingAction === `${selectedTx.id}:override`}
                          >
                            ⚡ อนุมัติพิเศษ (Override → Ready)
                          </CeButton>
                          <CeButton
                            variant="outline"
                            size="sm"
                            onClick={() => handleTxAction(selectedTx.id, 'recheck', { rate: selectedTxRatePayload })}
                            loading={loadingAction === `${selectedTx.id}:recheck`}
                          >
                            ตรวจซ้ำ (Recheck)
                          </CeButton>
                          <CeButton
                            variant="danger"
                            size="sm"
                            onClick={() => handleTxAction(selectedTx.id, 'reject', { reason: 'บัญชีไม่ตรง' })}
                            loading={loadingAction === `${selectedTx.id}:reject`}
                          >
                            ปฏิเสธ (Reject)
                          </CeButton>
                        </div>
                      </div>
                    )}

                    {/* REVIEW / DATE MISMATCH FLOW */}
                    {(selectedTx.status === 'REVIEW' || selectedTx.status === 'OCR') && (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                        <CeButton
                          variant="success"
                          fullWidth
                          onClick={() => handleTxAction(selectedTx.id, 'confirm', { rate: selectedTxRatePayload })}
                          loading={loadingAction === `${selectedTx.id}:confirm`}
                          icon={<CeIcon name="check" size={15} color="var(--on-c)" />}
                        >
                          ✓ ยืนยันสลิปถูกต้อง (Confirm → Ready)
                        </CeButton>
                        <CeButton
                          variant="danger"
                          size="sm"
                          fullWidth
                          onClick={() => handleTxAction(selectedTx.id, 'reject', { reason: 'สลิปไม่ผ่านการตรวจสอบ' })}
                          loading={loadingAction === `${selectedTx.id}:reject`}
                        >
                          ❌ ปฏิเสธรายการ (Reject)
                        </CeButton>
                      </div>
                    )}

                    {/* SETTLEMENT / SHORT RECOVERY */}
                    {(selectedTx.status === 'READY' || selectedTx.status === 'PENDING' || selectedTx.status === 'SHORT') && (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap', fontSize: '12px' }}>
                          <span style={{ color: selectedTx.status === 'SHORT' ? 'var(--al)' : 'var(--t2)', fontWeight: 700 }}>
                            {selectedTx.status === 'SHORT'
                              ? `ยอดส่งขาด (Shortfall): ${fmtUsdt(selectedTxLiveExpectedUsdt - selectedTx.usdtSent)} USDT`
                              : `ยอดโอนครั้งนี้ (Remaining: ${fmtUsdt(selectedTxLiveExpectedUsdt - selectedTx.usdtSent)} USDT)`}
                          </span>
                          <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                            <button
                              type="button"
                              className="ce-preset-pill"
                              style={{ color: 'var(--s)', borderColor: 'var(--sb)' }}
                              onClick={() =>
                                setSettleAmount(
                                  String(Number(Math.max(0, selectedTxLiveExpectedUsdt - selectedTx.usdtSent).toFixed(2)))
                                )
                              }
                            >
                              เต็มยอด 100%
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setSettleAmount(
                                  String(Number(Math.max(1, selectedTxLiveExpectedUsdt - selectedTx.usdtSent - 2.56).toFixed(2)))
                                )
                              }
                              style={{ background: 'none', border: 'none', color: 'var(--t3)', fontSize: '11px', cursor: 'pointer', textDecoration: 'underline' }}
                            >
                              จำลองส่งขาด
                            </button>
                          </div>
                        </div>

                        <div style={{ display: 'flex', gap: '10px', alignItems: 'center' }}>
                          <input
                            className="ce-input"
                            type="number"
                            step="0.01"
                            value={settleAmount}
                            onChange={(e) => setSettleAmount(e.target.value)}
                            style={{ fontFamily: "'Space Mono', monospace", fontSize: '16px', fontWeight: 700 }}
                          />
                          <span style={{ fontFamily: "'Space Mono', monospace", fontWeight: 700, color: 'var(--c)' }}>USDT</span>
                        </div>

                        <CeButton
                          variant="success"
                          size="lg"
                          fullWidth
                          onClick={() =>
                            handleTxAction(
                              selectedTx.id,
                              selectedTx.status === 'SHORT' ? 'recover-short' : 'settle',
                              selectedTx.status === 'SHORT'
                                ? { usdt: Number(settleAmount) }
                                : { usdt: Number(settleAmount), rate: selectedTxRatePayload }
                            )
                          }
                          loading={loadingAction === `${selectedTx.id}:settle` || loadingAction === `${selectedTx.id}:recover-short`}
                          icon={<CeIcon name="check" size={16} color="var(--on-c)" />}
                        >
                          {selectedTx.status === 'SHORT'
                            ? 'โอนชดเชยยอดขาด (Recover Short)'
                            : 'ยืนยันโอนเหรียญ (Submit Settlement)'}
                        </CeButton>
                      </div>
                    )}

                    {/* SETTLED */}
                    {selectedTx.status === 'SETTLED' && (
                      <div
                        style={{
                          background: 'var(--sa)',
                          border: '1px solid var(--sb)',
                          borderRadius: '14px',
                          padding: '15px',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: '10px',
                        }}
                      >
                        <div>
                          <div style={{ fontSize: '14px', fontWeight: 800, color: 'var(--s)' }}>โอนเหรียญครบแล้ว ✓</div>
                          <div style={{ fontSize: '12px', color: 'var(--t2)' }}>
                            ยอดโอนรวม {fmtUsdt(selectedTx.usdtSent)} USDT
                          </div>
                        </div>
                        <CeButton
                          variant="ghost"
                          size="sm"
                          onClick={() => handleTxAction(selectedTx.id, 'reverse', { reason: 'Admin Reverse' })}
                          loading={loadingAction === `${selectedTx.id}:reverse`}
                        >
                          ย้อนกลับ
                        </CeButton>
                      </div>
                    )}

                    {/* ACCIDENT FIX: EDIT AMOUNTS / CLEAR BALANCE */}
                    {['READY', 'PENDING', 'SETTLED', 'SHORT', 'REVIEW', 'OCR', 'MISMATCH'].includes(selectedTx.status) && (
                      <div
                        style={{
                          border: '1px dashed var(--br)',
                          borderRadius: '14px',
                          padding: '14px',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: '10px',
                        }}
                      >
                        <div style={{ fontSize: '13px', fontWeight: 800, color: 'var(--g, #d4af37)' }}>✏️ แก้ไขบิล / ยกเลิกบิล</div>
                        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                          <input
                            type="number"
                            placeholder={`THB (ปัจจุบัน ${selectedTx.thb})`}
                            value={editThb}
                            onChange={(e) => setEditThb(e.target.value)}
                            style={{ flex: 1, minWidth: '120px', padding: '8px', borderRadius: '8px', border: '1px solid var(--br)', background: 'transparent', color: 'inherit' }}
                          />
                          <input
                            type="number"
                            placeholder={`USDT ส่งแล้ว (ปัจจุบัน ${selectedTx.usdtSent})`}
                            value={editUsdt}
                            onChange={(e) => setEditUsdt(e.target.value)}
                            style={{ flex: 1, minWidth: '120px', padding: '8px', borderRadius: '8px', border: '1px solid var(--br)', background: 'transparent', color: 'inherit' }}
                          />
                        </div>
                        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                          <CeButton
                            variant="ghost"
                            size="sm"
                            onClick={async () => {
                              const payload: Record<string, unknown> = { reason: 'Desk edit' };
                              if (editThb !== '') payload.thb = Number(editThb);
                              if (editUsdt !== '') payload.usdtSent = Number(editUsdt);
                              await handleTxAction(selectedTx.id, 'edit', payload);
                              setEditThb('');
                              setEditUsdt('');
                            }}
                            loading={loadingAction === `${selectedTx.id}:edit`}
                          >
                            ✏️ บันทึกแก้ไขบิล
                          </CeButton>
                          <CeButton
                            variant="danger"
                            size="sm"
                            onClick={async () => {
                              if (!window.confirm(`ยืนยันยกเลิกบิล ${selectedTx.id} (${selectedTx.thb.toLocaleString()} THB)?`)) return;
                              await handleTxAction(selectedTx.id, 'cancel', { reason: 'ยกเลิกบิลจาก Desk' });
                            }}
                            loading={loadingAction === `${selectedTx.id}:cancel`}
                          >
                            🚫 ยกเลิกบิล
                          </CeButton>
                          <CeButton
                            variant="ghost"
                            size="sm"
                            onClick={() => void handleClearBalance()}
                            loading={loadingAction === (selectedTx.chatId ? `clear-balance:${selectedTx.chatId}` : 'clear-balance')}
                          >
                            🧹 ล้างยอดทั้งหมด
                          </CeButton>
                        </div>
                      </div>
                    )}

                    {/* CLOSED STATES → REOPEN */}
                    {(selectedTx.status === 'REJECTED' || selectedTx.status === 'REVERSED' || selectedTx.status === 'DUPLICATE') && (
                      <div
                        style={{
                          background: 'var(--b1)',
                          border: '1px solid var(--br)',
                          borderRadius: '14px',
                          padding: '15px',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: '10px',
                          flexWrap: 'wrap',
                        }}
                      >
                        <div>
                          <div style={{ fontSize: '14px', fontWeight: 800, color: 'var(--t1)' }}>
                            {selectedTx.status === 'REJECTED' ? 'รายการถูกปฏิเสธ' : selectedTx.status === 'REVERSED' ? 'รายการถูกย้อนกลับ' : 'สลิปซ้ำ'}
                          </div>
                          <div style={{ fontSize: '12px', color: 'var(--t2)' }}>{selectedTx.notes || '—'}</div>
                        </div>
                        <CeButton
                          variant="outline"
                          size="sm"
                          onClick={() => handleTxAction(selectedTx.id, 'reopen')}
                          loading={loadingAction === `${selectedTx.id}:reopen`}
                          icon={<CeIcon name="recheck" size={14} color="var(--c)" />}
                        >
                          เปิดใหม่เพื่อตรวจ (Reopen)
                        </CeButton>
                      </div>
                    )}

                    {/* CLEAN COLLAPSIBLE TELEGRAM PREVIEW */}
                    <div style={{ borderTop: '1px solid var(--br)', paddingTop: '12px' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                        <button
                          onClick={() => setShowBotCardPreview((v) => !v)}
                          style={{
                            background: 'none',
                            border: 'none',
                            color: 'var(--t2)',
                            fontSize: '12px',
                            fontWeight: 700,
                            cursor: 'pointer',
                            padding: 0,
                          }}
                        >
                          {showBotCardPreview ? '▾ ซ่อนการ์ดข้อความ Telegram' : '▸ ดูการ์ดข้อความ Telegram (◈ CE ·)'}
                        </button>
                        <div style={{ display: 'flex', gap: '8px' }}>
                          <CeButton
                            variant="outline"
                            size="sm"
                            loading={loadingAction === `tg-send:tx:${selectedTx.id}`}
                            onClick={() => {
                              const p = renderBotPayloadForTx(selectedTx);
                              handleSendTelegramLive(p.text, `tx:${selectedTx.id}`, p.media);
                            }}
                          >
                            📨 ส่งเข้า Telegram
                          </CeButton>
                          <CeButton variant="ghost" size="sm" onClick={() => copyText(renderBotMessageForTx(selectedTx))}>
                            คัดลอก
                          </CeButton>
                        </div>
                      </div>
                      {showBotCardPreview && (
                        <pre
                          style={{
                            margin: '12px 0 0',
                            padding: '14px',
                            borderRadius: '12px',
                            background: 'var(--b0)',
                            border: '1px solid var(--br)',
                            color: 'var(--t1)',
                            fontFamily: "'Space Mono', monospace",
                            fontSize: '12px',
                            lineHeight: 1.6,
                            whiteSpace: 'pre-wrap',
                          }}
                        >
                          {renderBotMessageForTx(selectedTx)}
                        </pre>
                      )}
                    </div>
                  </>
                )}

                {/* ── MODE 2: SMART PIN AUTO-FORMATTER ── */}
                {panelMode === 'pin' && summary && (
                  <>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <div style={{ fontSize: '16px', fontWeight: 800, color: 'var(--t1)' }}>
                        📌 ปักหมุดบัญชีอัจฉริยะ (Smart PIN)
                      </div>
                      <CeButton variant="ghost" size="sm" onClick={() => setPanelMode('tx')}>
                        ปิด
                      </CeButton>
                    </div>

                    <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                      <div style={{ fontSize: '12px', color: 'var(--t2)' }}>
                        พิมพ์ข้อมูลดิบแบบอิสระ เช่น <code>ธิติ ทองมี 1230004444 กสิกร วงเงิน 50000</code>
                      </div>
                      {activeRooms.length > 0 && (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                          <label style={{ fontSize: '11px', fontWeight: 700, color: 'var(--t3)' }}>
                            ห้อง Telegram เป้าหมาย (Target Room):
                          </label>
                          <select
                            className="ce-input"
                            value={smartPinRoomId}
                            onChange={(e) => setSmartPinRoomId(e.target.value)}
                            style={{ fontSize: '12px', padding: '8px 10px' }}
                          >
                            <option value="">📌 ห้องหลักของระบบ (Main Ops Room)</option>
                            {activeRooms
                              .filter((r) => r.chatId && r.chatId !== '12345')
                              .map((r) => (
                                <option key={r.chatId} value={r.chatId}>
                                  💬 {r.title || r.chatId} ({r.chatId}) · เรท {Number(r.rate || summary.rate).toFixed(2)}
                                </option>
                              ))}
                          </select>
                        </div>
                      )}
                      <textarea
                        className="ce-input"
                        rows={2}
                        value={smartPinInput}
                        onChange={(e) => setSmartPinInput(e.target.value)}
                        placeholder="ชื่อ-สกุล เลขบัญชี ธนาคาร วงเงิน..."
                      />

                      {smartPinInput.trim() && !smartPinPreview && (
                        <div style={{ fontSize: '11.5px', color: 'var(--w)', padding: '6px 10px', borderRadius: '10px', background: 'rgba(245, 205, 94, 0.08)', border: '1px solid rgba(245, 205, 94, 0.25)' }}>
                          ⚠️ กรุณาระบุเลขบัญชี 9–15 หลักพร้อมชื่อธนาคาร เช่น <code>กสิกร 0661424885 เจตนา จินดา 500000</code>
                        </div>
                      )}

                      {smartPinPreview && (
                        <div
                          style={{
                            background: 'var(--b0)',
                            border: '1px solid var(--sb)',
                            borderRadius: '14px',
                            padding: '14px',
                            display: 'flex',
                            gap: '14px',
                            alignItems: 'flex-start',
                          }}
                        >
                          <BankLogo code={smartPinPreview.code} size={46} />
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <div style={{ fontSize: '12px', fontWeight: 800, color: 'var(--c)', marginBottom: '4px' }}>
                              ◈ CE VAULT · ตัวอย่างการ์ดปักหมุดบัญชีรับเงิน
                            </div>
                            <pre
                              style={{
                                margin: 0,
                                color: 'var(--t1)',
                                fontFamily: "'Space Mono', monospace",
                                fontSize: '12px',
                                lineHeight: 1.65,
                                whiteSpace: 'pre-wrap',
                              }}
                            >
                              {smartPinPreview.plainPreview}
                            </pre>
                          </div>
                        </div>
                      )}

                      <CeButton
                        variant="primary"
                        size="lg"
                        fullWidth
                        disabled={!smartPinPreview}
                        loading={loadingAction === 'smart-pin-tg'}
                        onClick={() => handleSmartPinSubmit(true, true)}
                        icon={<CeIcon name="pin" size={16} color="var(--on-c)" />}
                      >
                        📌 บันทึก & ปักหมุดเข้า Telegram อัตโนมัติ
                      </CeButton>
                      <CeButton
                        variant="ghost"
                        size="sm"
                        fullWidth
                        disabled={!smartPinPreview}
                        loading={loadingAction === 'smart-pin'}
                        onClick={() => handleSmartPinSubmit(false, false)}
                      >
                        บันทึกเฉพาะในเว็บนี้ (ไม่ส่ง Telegram)
                      </CeButton>
                    </div>

                    {/* Visual Bank Logo Quick Switcher */}
                    <div style={{ borderTop: '1px solid var(--br)', paddingTop: '14px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
                      <div style={{ fontSize: '12px', fontWeight: 700, color: 'var(--t2)' }}>
                        หรือเลือกจากบัญชีที่บันทึกไว้:
                      </div>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                        {banks.slice(0, 6).map((b, i) => (
                          <button
                            key={`${b.code}-${b.account}-${i}`}
                            onClick={() => {
                              setPinCodeInput(b.code);
                              setSmartPinInput(`${b.holder} ${b.account} ${resolveBankAsset(b.code).thai} วงเงิน ${limitInput}`);
                            }}
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: '12px',
                              padding: '10px 12px',
                              borderRadius: '12px',
                              background: pinCodeInput.toUpperCase() === b.code.toUpperCase() ? 'var(--ca)' : 'var(--b1)',
                              border: pinCodeInput.toUpperCase() === b.code.toUpperCase() ? '1px solid var(--cb)' : '1px solid var(--br)',
                              color: 'var(--t1)',
                              cursor: 'pointer',
                              textAlign: 'left',
                            }}
                          >
                            <BankLogo code={b.code} size={34} />
                            <div style={{ flex: 1, minWidth: 0 }}>
                              <div style={{ fontSize: '13px', fontWeight: 700 }}>{resolveBankAsset(b.code).thai} ({b.code})</div>
                              <div style={{ fontSize: '11px', color: 'var(--t3)', fontFamily: "'Space Mono', monospace" }}>
                                {b.account} · {b.holder}
                              </div>
                            </div>
                          </button>
                        ))}
                      </div>
                      <div style={{ display: 'flex', gap: '8px' }}>
                        <CeButton variant="outline" size="sm" fullWidth onClick={() => handleUpdatePin(true)} loading={loadingAction === 'pin-tg'}>
                          ปักหมุดบัญชีที่เลือกเข้า TG
                        </CeButton>
                      </div>
                    </div>
                  </>
                )}

                {/* ── MODE 3: RATE MANAGER ── */}
                {panelMode === 'rate' && summary && (
                  <>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <div style={{ fontSize: '16px', fontWeight: 800, color: 'var(--t1)' }}>💱 ปรับเรทโต๊ะ (Desk Rate)</div>
                      <CeButton variant="ghost" size="sm" onClick={() => setPanelMode('tx')}>ปิด</CeButton>
                    </div>
                    <div style={{ background: 'var(--b1)', borderRadius: '12px', padding: '14px', fontSize: '13px', display: 'flex', justifyContent: 'space-between' }}>
                      <span style={{ color: 'var(--t2)' }}>เรทตลาด Binance TH ล่าสุด</span>
                      <strong style={{ color: 'var(--c)', fontFamily: "'Space Mono', monospace" }}>
                        {market?.rate ? `${market.rate.toFixed(2)} THB` : '—'}
                      </strong>
                    </div>
                    <input
                      className="ce-input"
                      type="number"
                      step="0.05"
                      value={rateInput}
                      onChange={(e) => setRateInput(e.target.value)}
                      style={{ fontFamily: "'Space Mono', monospace", fontSize: '20px', fontWeight: 800, color: 'var(--g)' }}
                    />
                    <CeButton variant="gold" size="lg" fullWidth onClick={handleUpdateRate} loading={loadingAction === 'rate'}>
                      บันทึกเรทโต๊ะ ({rateInput} THB)
                    </CeButton>
                    <CeButton variant="outline" fullWidth onClick={handleAutoRate} loading={loadingAction === 'rate-auto'}>
                      🤖 ใช้เรทออโต้ตาม Binance TH (+{autoCfg?.rateSpread ?? 0.3})
                    </CeButton>
                  </>
                )}

                {/* ── MODE 4: NEW CYCLE ── */}
                {panelMode === 'cycle' && summary && (
                  <>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <div style={{ fontSize: '16px', fontWeight: 800, color: 'var(--t1)' }}>🔄 ปิดรอบ {summary.cycle}</div>
                      <CeButton variant="ghost" size="sm" onClick={() => setPanelMode('tx')}>ปิด</CeButton>
                    </div>
                    <div style={{ fontSize: '13px', color: 'var(--t2)', lineHeight: 1.6 }}>
                      สรุปยอดรับ <strong>฿{fmtInt(summary.receivedThb)}</strong> · โอนแล้ว <strong>{fmtUsdt(summary.sentUsdt)} USDT</strong> · กำไร <strong>฿{fmtInt(summary.profitThb)}</strong> แล้วเปิดรอบใหม่ (รายการค้างโอนจะยังอยู่ครบ)
                    </div>
                    <CeButton variant="gold" size="lg" fullWidth onClick={handleNewCycle} loading={loadingAction === 'cycle'}>
                      ยืนยันปิดรอบ & เปิดรอบใหม่
                    </CeButton>
                    <CeButton variant="ghost" size="sm" fullWidth onClick={handleGoLive} loading={loadingAction === 'reset'}>
                      🟢 เริ่มใช้งานจริง · ล้างข้อมูลทั้งหมด (Start Live)
                    </CeButton>
                    {cycleHistory.length > 0 && (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                        <div style={{ fontSize: '11px', color: 'var(--t3)' }}>รอบที่ปิดแล้ว</div>
                        {cycleHistory.map((ch) => (
                          <div key={ch.cycle} style={{ display: 'flex', justifyContent: 'space-between', padding: '9px 12px', borderRadius: '10px', background: 'var(--b1)', fontSize: '12px' }}>
                            <strong>{ch.cycle} · {ch.closedAt}</strong>
                            <span style={{ color: 'var(--s)', fontFamily: "'Space Mono', monospace" }}>฿{fmtInt(ch.receivedThb)}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </>
                )}
              </div>
            </div>
          </div>
        )}

        {/* ═══════════════════════════════════════════════════════ */}
        {/* TAB 2: รับสลิป (SCAN SLIP WITH VISUAL REAL BANK PICKER) */}
        {/* ═══════════════════════════════════════════════════════ */}
        {activeTab === 'scan' && (
          <div className="ce-workspace-grid">
            <div
              style={{
                background: 'var(--b2)',
                border: '1px solid var(--br)',
                borderRadius: '18px',
                padding: '22px',
                display: 'flex',
                flexDirection: 'column',
                gap: '18px',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
                <div>
                  <div style={{ fontSize: '18px', fontWeight: 800, color: 'var(--t1)' }}>📷 รับสลิปใหม่ · ◈ CE VISION</div>
                  <div style={{ fontSize: '12px', color: 'var(--t3)' }}>
                    ระบบอ่านรูปสลิปอัตโนมัติ (CE VISION) · สลิปชัดเจนยืนยันเข้าคิวให้อัตโนมัติ · PIN ({summary?.pinnedBank.code || 'ยังไม่ตั้ง'})
                  </div>
                </div>
                <label
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '8px',
                    padding: '9px 14px',
                    borderRadius: '10px',
                    background: 'var(--c)',
                    color: 'var(--on-c)',
                    fontWeight: 700,
                    fontSize: '13px',
                    cursor: loadingAction === 'scan-ocr' ? 'wait' : 'pointer',
                    opacity: loadingAction === 'scan-ocr' ? 0.7 : 1,
                  }}
                >
                  {loadingAction === 'scan-ocr' ? '⏳ กำลังอ่านสลิป...' : '🐇 อัปโหลดรูปสลิป (CE VISION)'}
                  <input
                    type="file"
                    accept="image/*"
                    style={{ display: 'none' }}
                    disabled={loadingAction === 'scan-ocr'}
                    onChange={handleSlipImageUpload}
                  />
                </label>
              </div>

              {scanQrInfo && (
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '10px',
                    padding: '10px 14px',
                    borderRadius: '12px',
                    background:
                      scanQrInfo.crcValid === false
                        ? 'rgba(255, 82, 82, 0.12)'
                        : 'rgba(68, 216, 149, 0.1)',
                    border:
                      scanQrInfo.crcValid === false
                        ? '1px solid rgba(255, 82, 82, 0.4)'
                        : '1px solid rgba(68, 216, 149, 0.35)',
                    fontSize: '12px',
                  }}
                >
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                    <strong style={{ color: scanQrInfo.crcValid === false ? '#ff5252' : '#44d895' }}>
                      {scanQrInfo.crcValid === false
                        ? '🚨 ตรวจพบ Mini-QR ไม่ผ่าน CRC-16 มาตรฐานธนาคาร (จะถูกส่งเข้าคิว REVIEW)'
                        : `🔐 ยืนยัน Mini-QR สำเร็จ · CRC-16 ✓${scanQrInfo.sendingBankCode ? ` · ต้นทาง ${scanQrInfo.sendingBankCode}` : ''}`}
                    </strong>
                    {scanQrInfo.transRef && (
                      <span style={{ color: 'var(--t2)', fontFamily: "'Space Mono', monospace", fontSize: '11px' }}>
                        TransRef (เชื่อมกันซ้ำทุกห้อง Telegram): {scanQrInfo.transRef}
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => setScanQrInfo(null)}
                    style={{
                      background: 'transparent',
                      border: '1px solid var(--br)',
                      color: 'var(--t3)',
                      borderRadius: '8px',
                      padding: '4px 8px',
                      fontSize: '11px',
                      cursor: 'pointer',
                    }}
                  >
                    ✕ ล้าง
                  </button>
                </div>
              )}

              {/* 1-Click Quick Scenarios (demo only — hidden in live mode so test values never enter the real ledger) */}
              {!summary?.live && (
              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                <CeButton
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setScanQrInfo(null);
                    setScanThb('10000');
                    setScanBank(summary?.pinnedBank.code || 'KBANK');
                    setScanAccount(summary?.pinnedBank.account || '');
                    setScanSender('นาย สมชาย ใจดี');
                    setScanConfidence('98.7');
                    setScanSlipDate(formatThaiSlipDateTime());
                  }}
                >
                  🟢 สลิปปกติ
                </CeButton>
                <CeButton
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setScanQrInfo(null);
                    setScanThb('5000');
                    setScanBank('KTB');
                    setScanAccount('••••1670');
                    setScanSender('ลูกค้า (วันที่ไม่ตรง)');
                    setScanConfidence('99.1');
                    setScanSlipDate('13/12/2569 19:39');
                  }}
                >
                  🔴 วันที่ไม่ตรง (13/12/2569)
                </CeButton>
                <CeButton
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setScanQrInfo(null);
                    setScanThb('15000');
                    setScanBank('KTB');
                    setScanAccount('xxx-x-x7413-x');
                    setScanSender('นาย ประเสริฐ มั่งมี');
                    setScanConfidence('96.4');
                    setScanSlipDate(formatThaiSlipDateTime());
                  }}
                >
                  🟠 บัญชีไม่ตรง
                </CeButton>
                <CeButton
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setScanQrInfo(null);
                    setScanThb('8500');
                    setScanBank(summary?.pinnedBank.code || 'KBANK');
                    setScanAccount(summary?.pinnedBank.account || '');
                    setScanSender('นาย สม...ย ใจดี');
                    setScanConfidence('72.0');
                    setScanSlipDate(formatThaiSlipDateTime());
                  }}
                >
                  🟡 สลิปไม่ชัด
                </CeButton>
              </div>
              )}

              {/* Visual Real Thai Bank Logo Picker */}
              <div>
                <div style={{ fontSize: '12px', fontWeight: 700, color: 'var(--t2)', marginBottom: '8px' }}>
                  🏦 เลือกธนาคารในสลิป (Select Bank)
                </div>
                <div className="ce-bank-picker">
                  {POPULAR_BANK_CODES.map((code) => {
                    const asset = resolveBankAsset(code);
                    const active = scanBank.toUpperCase() === code;
                    return (
                      <button
                        key={code}
                        type="button"
                        onClick={() => setScanBank(code)}
                        className={`ce-bank-tile ${active ? 'is-active' : ''}`}
                      >
                        <BankLogo code={code} size={34} />
                        <span style={{ fontSize: '10px', fontWeight: 700 }}>{asset.short}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                <div>
                  <label style={{ fontSize: '12px', color: 'var(--t2)', display: 'block', marginBottom: '5px' }}>💵 ยอดโอน (THB)</label>
                  <input
                    className="ce-input"
                    type="number"
                    value={scanThb}
                    onChange={(e) => setScanThb(e.target.value)}
                    style={{ fontFamily: "'Space Mono', monospace", fontSize: '16px', fontWeight: 700, color: 'var(--g)' }}
                  />
                </div>
                <div>
                  <label style={{ fontSize: '12px', color: 'var(--t2)', display: 'block', marginBottom: '5px' }}>💳 เลขบัญชีในสลิป</label>
                  <input
                    className="ce-input"
                    value={scanAccount}
                    onChange={(e) => setScanAccount(e.target.value)}
                    style={{ fontFamily: "'Space Mono', monospace" }}
                  />
                </div>
                <div>
                  <label style={{ fontSize: '12px', color: 'var(--t2)', display: 'block', marginBottom: '5px' }}>👤 ชื่อผู้โอน</label>
                  <input className="ce-input" value={scanSender} onChange={(e) => setScanSender(e.target.value)} />
                </div>
                <div>
                  <label style={{ fontSize: '12px', color: 'var(--t2)', display: 'block', marginBottom: '5px' }}>🕐 วันที่/เวลาสลิป (พ.ศ.)</label>
                  <input
                    className="ce-input"
                    value={scanSlipDate}
                    onChange={(e) => setScanSlipDate(e.target.value)}
                    style={{ fontFamily: "'Space Mono', monospace" }}
                  />
                </div>
              </div>

              <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
                <CeButton
                  variant="success"
                  size="lg"
                  onClick={() => handleScanSubmit(false)}
                  loading={loadingAction === 'scan'}
                  icon={<CeIcon name="scan" size={16} color="var(--on-c)" />}
                >
                  ตรวจสอบและรับสลิปเข้าคิว
                </CeButton>
                <CeButton variant="ghost" onClick={() => handleScanSubmit(true)} loading={loadingAction === 'scan'}>
                  ทดสอบสลิปซ้ำ
                </CeButton>
              </div>
            </div>

            {/* Right Live CE Card Output */}
            <div
              style={{
                background: 'var(--b2)',
                border: '1px solid var(--br)',
                borderRadius: '18px',
                padding: '22px',
                display: 'flex',
                flexDirection: 'column',
                gap: '14px',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <BankLogo code={scanBank} size={34} />
                  <span style={{ fontSize: '14px', fontWeight: 800 }}>ตัวอย่างการ์ดบอท (◈ CE ·)</span>
                </div>
                <CeButton
                  variant="primary"
                  size="sm"
                  loading={loadingAction === 'tg-send:scan-card'}
                  onClick={() => handleSendTelegramLive(currentScanCard, 'scan-card', defaultScanPayload.media)}
                >
                  📨 ส่งเข้า Telegram
                </CeButton>
              </div>
              <pre
                style={{
                  margin: 0,
                  padding: '16px',
                  borderRadius: '14px',
                  background: 'var(--b0)',
                  border: '1px solid var(--br)',
                  color: 'var(--t1)',
                  fontFamily: "'Space Mono', monospace",
                  fontSize: '12.5px',
                  lineHeight: 1.65,
                  whiteSpace: 'pre-wrap',
                }}
              >
                {currentScanCard}
              </pre>
              <CeButton variant="ghost" size="sm" onClick={() => setActiveTab('desk')}>
                ← กลับไปหน้าหลัก (Desk)
              </CeButton>
            </div>
          </div>
        )}

        {/* ═══════════════════════════════════════════════════════ */}
        {/* TAB: ลงทะเบียนทีมงานล่วงหน้า & บัตรพนักงาน (LAZY LOADED) */}
        {/* ═══════════════════════════════════════════════════════ */}
        {activeTab === 'register' && (
          <Suspense
            fallback={
              <div style={{ padding: '40px', textAlign: 'center', color: 'var(--t2)', fontSize: '13px' }}>
                กำลังโหลดระบบออกบัตรพนักงาน...
              </div>
            }
          >
            <PreRegistrationView
              defaultRoom={summary?.cycle || 'CE43'}
              onToast={showToast}
              onBanksUpdated={() => void fetchVault()}
            />
          </Suspense>
        )}

        {/* ═══════════════════════════════════════════════════════ */}
        {/* TAB: ตั้งค่า (ESSENTIAL OPERATIONAL CONTROLS ONLY) */}
        {/* ═══════════════════════════════════════════════════════ */}
        {activeTab === 'settings' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            {tgStatusBanner && (
              <div
                style={{
                  padding: '11px 15px',
                  borderRadius: '11px',
                  background: tgStatusBanner.ok ? 'var(--sa)' : 'var(--ala)',
                  border: `1px solid ${tgStatusBanner.ok ? 'var(--sb)' : 'var(--alb)'}`,
                  color: tgStatusBanner.ok ? 'var(--s)' : 'var(--al)',
                  fontSize: '13px',
                  fontWeight: 700,
                }}
              >
                {tgStatusBanner.ok ? '✅ ' : '⚠️ '}
                {tgStatusBanner.text}
              </div>
            )}

            <div className="ce-workspace-grid">
              {/* 1. Telegram Bot Setup */}
              <div
                style={{
                  background: 'var(--b2)',
                  border: '1px solid var(--br)',
                  borderRadius: '16px',
                  padding: '20px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '13px',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <div style={{ fontSize: '15.5px', fontWeight: 800 }}>🤖 ตั้งค่าบอท Telegram หลัก</div>
                  <span style={{ fontSize: '11px', fontWeight: 700, color: tgConnected ? 'var(--s)' : 'var(--w)' }}>
                    {tgConnected ? '🟢 พร้อมส่ง' : '🟡 รอตั้งค่า'}
                  </span>
                </div>

                {botInfo && (
                  <div
                    style={{
                      padding: '10px 12px',
                      borderRadius: '10px',
                      background:
                        botInfo.webhookUrl && !botInfo.webhookUrl.includes('ce-vault-operator-desk')
                          ? 'var(--ala)'
                          : 'var(--sa)',
                      border: `1px solid ${
                        botInfo.webhookUrl && !botInfo.webhookUrl.includes('ce-vault-operator-desk')
                          ? 'var(--alb)'
                          : 'var(--sb)'
                      }`,
                      fontSize: '12px',
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: '10px',
                      flexWrap: 'wrap',
                    }}
                  >
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div style={{ fontWeight: 800, color: 'var(--s)' }}>
                        {botInfo.firstName} (@{botInfo.username})
                      </div>
                      <div style={{ fontSize: '11px', color: 'var(--t2)', marginTop: '2px', fontFamily: "'Space Mono', monospace", wordBreak: 'break-all' }}>
                        Webhook: {botInfo.webhookUrl || 'ยังไม่ได้ผูก'}
                      </div>
                    </div>
                    <CeButton variant="gold" size="sm" onClick={handleBindWebhook} loading={loadingAction === 'tg-bind-wh'}>
                      🔗 ผูก Webhook
                    </CeButton>
                  </div>
                )}

                <div>
                  <label style={{ fontSize: '12px', color: 'var(--t2)', display: 'block', marginBottom: '5px' }}>
                    Bot Token {hasSavedToken && <span style={{ color: 'var(--s)' }}>· บันทึกแล้ว ({maskedToken})</span>}
                  </label>
                  <div style={{ display: 'flex', gap: '8px' }}>
                    <input
                      className="ce-input"
                      type={showBotToken ? 'text' : 'password'}
                      placeholder={hasSavedToken ? `ใช้ค่าเดิม (${maskedToken}) หรือวางใหม่` : '1234567890:AAH...'}
                      value={botTokenInput}
                      onChange={(e) => setBotTokenInput(e.target.value)}
                      style={{ fontFamily: "'Space Mono', monospace" }}
                    />
                    <CeButton variant="ghost" size="sm" onClick={() => setShowBotToken((v) => !v)}>
                      {showBotToken ? 'ซ่อน' : 'ดู'}
                    </CeButton>
                    <CeButton variant="outline" size="sm" onClick={handleVerifyBot} loading={loadingAction === 'tg-verify'}>
                      ตรวจบอท
                    </CeButton>
                  </div>
                </div>

                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '5px' }}>
                    <label style={{ fontSize: '12px', color: 'var(--t2)' }}>Chat ID ห้องหลัก</label>
                    <button onClick={handleDetectChats} style={{ background: 'none', border: 'none', color: 'var(--c)', fontSize: '11px', fontWeight: 700, cursor: 'pointer' }}>
                      📡 ดึงแชทอัตโนมัติ
                    </button>
                  </div>
                  <input
                    className="ce-input"
                    placeholder="-5532107732"
                    value={chatIdInput}
                    onChange={(e) => setChatIdInput(e.target.value)}
                    style={{ fontFamily: "'Space Mono', monospace", fontWeight: 700, color: 'var(--g)' }}
                  />
                  {detectedChats.length > 0 && (
                    <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', marginTop: '8px' }}>
                      {detectedChats.map((c) => (
                        <button
                          key={c.id}
                          onClick={() => setChatIdInput(c.id)}
                          style={{
                            padding: '5px 10px',
                            borderRadius: '8px',
                            background: 'var(--b1)',
                            border: '1px solid var(--cb)',
                            color: 'var(--c)',
                            fontSize: '11px',
                            cursor: 'pointer',
                          }}
                        >
                          {c.title} ({c.id})
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <textarea
                  className="ce-input"
                  rows={2}
                  placeholder="ข้อความทดสอบกำหนดเอง (เว้นว่างเพื่อส่งการ์ดมาตรฐาน)"
                  value={customTestMsg}
                  onChange={(e) => setCustomTestMsg(e.target.value)}
                />

                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                  <CeButton variant="success" onClick={() => handleSaveSettings(false)} loading={loadingAction === 'save-settings'}>
                    💾 บันทึกการตั้งค่า
                  </CeButton>
                  <CeButton variant="primary" onClick={() => handleSendTelegramLive(undefined, 'live-test')} loading={loadingAction === 'tg-send:live-test'}>
                    🚀 ทดสอบส่งเข้า Telegram
                  </CeButton>
                  {hasSavedToken && (
                    <CeButton variant="danger" size="sm" onClick={() => handleSaveSettings(true)}>
                      ล้าง Token
                    </CeButton>
                  )}
                </div>
              </div>

              {/* 2. Market Spread + Custom Bot Notice */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                <div
                  style={{
                    background: 'var(--b2)',
                    border: '1px solid var(--br)',
                    borderRadius: '16px',
                    padding: '20px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '12px',
                  }}
                >
                  <div style={{ fontSize: '15.5px', fontWeight: 800 }}>🌐 เรทตลาด Binance TH & API</div>
                  <div style={{ fontSize: '12px', color: 'var(--t2)' }}>
                    โหมด: <strong>{engineMode === 'browser-standalone' ? 'Browser Engine' : 'Backend API'}</strong> · สถานะ:{' '}
                    <strong style={{ color: apiHealthy ? 'var(--s)' : 'var(--d)' }}>
                      {apiHealthy ? `ออนไลน์ (${apiLatencyMs ?? '—'}ms)` : 'OFFLINE'}
                    </strong>
                  </div>
                  <input
                    className="ce-input"
                    placeholder="URL Backend ภายนอก (เว้นว่าง = อัตโนมัติ)"
                    value={customApiUrlInput}
                    onChange={(e) => setCustomApiUrlInput(e.target.value)}
                    style={{ fontFamily: "'Space Mono', monospace" }}
                  />
                  <div style={{ display: 'flex', gap: '10px', alignItems: 'center' }}>
                    <label style={{ fontSize: '12px', color: 'var(--t2)', whiteSpace: 'nowrap' }}>ส่วนต่างบวกจากตลาด:</label>
                    <input
                      className="ce-input"
                      type="number"
                      step="0.05"
                      value={spreadInput}
                      onChange={(e) => setSpreadInput(e.target.value)}
                      style={{ maxWidth: '110px', fontFamily: "'Space Mono', monospace", fontWeight: 700, color: 'var(--g)' }}
                    />
                    <span style={{ fontSize: '12px', color: 'var(--t3)' }}>THB</span>
                  </div>
                  <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                    <CeButton variant="gold" size="sm" onClick={() => handleSaveSettings(false)} loading={loadingAction === 'save-settings'}>
                      บันทึกค่าเรท
                    </CeButton>
                    <CeButton variant="outline" size="sm" onClick={handlePingApi} loading={loadingAction === 'ping-api'}>
                      ทดสอบ API
                    </CeButton>
                    <CeButton variant="ghost" size="sm" onClick={handleRefreshMarketNow} loading={loadingAction === 'refresh-mkt'}>
                      รีเฟรชเรทตลาด
                    </CeButton>
                  </div>
                </div>

                <div
                  style={{
                    background: 'var(--b2)',
                    border: '1px solid var(--gb)',
                    borderRadius: '16px',
                    padding: '18px 20px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '10px',
                  }}
                >
                  <div style={{ fontSize: '14.5px', fontWeight: 800, color: 'var(--g)' }}>
                    📢 ข้อความประกาศท้ายการ์ดบอท
                  </div>
                  <div style={{ fontSize: '12px', color: 'var(--t2)' }}>
                    แสดงท้ายการ์ด <code>/pin</code>, <code>/rate</code>, <code>/welcome</code> ใน Telegram อัตโนมัติ
                  </div>
                  <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                    <input
                      className="ce-input"
                      placeholder="ข้อความประกาศสั้นๆ (เว้นว่างหากไม่ต้องการแสดง)"
                      value={customBotNoticeInput}
                      onChange={(e) => setCustomBotNoticeInput(e.target.value)}
                      style={{ flex: '1 1 220px' }}
                    />
                    <CeButton
                      variant="gold"
                      size="sm"
                      onClick={() => handleSaveSettings(false)}
                      loading={loadingAction === 'save-settings'}
                    >
                      บันทึกประกาศ
                    </CeButton>
                  </div>
                </div>
              </div>
            </div>

            {/* 3 & 4. Admin Guard + Room Customer Wallet Management */}
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))',
                gap: '16px',
              }}
            >
              <div
                style={{
                  background: 'var(--b2)',
                  border: '1px solid var(--gb)',
                  borderRadius: '16px',
                  padding: '20px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '12px',
                }}
              >
                <div>
                  <div style={{ fontSize: '14.5px', fontWeight: 800, color: 'var(--g)' }}>
                    🛡️ สิทธิ์แอดมินเสริม (Admin Guard)
                  </div>
                  <div style={{ fontSize: '12px', color: 'var(--t2)', marginTop: '2px' }}>
                    แอดมินกลุ่มกดปุ่มจัดการบิลได้อัตโนมัติ · เพิ่มรายชื่อเสริม (<code>@username</code> หรือ ID) ได้ที่นี่
                  </div>
                </div>
                <div style={{ display: 'flex', gap: '8px' }}>
                  <input
                    className="ce-input"
                    placeholder="@username หรือ Telegram User ID"
                    value={newAdminInput}
                    onChange={(e) => setNewAdminInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') void handleAddAdminEntry();
                    }}
                    style={{ flex: 1, fontFamily: "'Space Mono', monospace" }}
                  />
                  <CeButton variant="gold" size="sm" onClick={handleAddAdminEntry} loading={loadingAction === 'save-settings'}>
                    + เพิ่ม
                  </CeButton>
                </div>
                {adminWhitelist.length === 0 ? (
                  <div style={{ fontSize: '12px', color: 'var(--t3)' }}>
                    ใช้สิทธิ์แอดมินของกลุ่ม Telegram อัตโนมัติ
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                    {adminWhitelist.map((adm) => (
                      <span
                        key={adm}
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '6px',
                          padding: '5px 10px',
                          borderRadius: '999px',
                          background: 'var(--b1)',
                          border: '1px solid var(--gb)',
                          fontSize: '12px',
                          fontFamily: "'Space Mono', monospace",
                        }}
                      >
                        🛡️ {/^\d+$/.test(adm) ? adm : `@${adm}`}
                        <button
                          onClick={() => void handleRemoveAdminEntry(adm)}
                          style={{
                            background: 'none',
                            border: 'none',
                            color: 'var(--al)',
                            cursor: 'pointer',
                            fontWeight: 800,
                            padding: '0 2px',
                          }}
                          title="ลบรายชื่อแอดมิน"
                        >
                          ✕
                        </button>
                      </span>
                    ))}
                  </div>
                )}
              </div>

              <div
                style={{
                  background: 'var(--b2)',
                  border: '1px solid var(--cb)',
                  borderRadius: '16px',
                  padding: '20px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '12px',
                }}
              >
                <div>
                  <div style={{ fontSize: '14.5px', fontWeight: 800, color: 'var(--c)' }}>
                    💎 กระเป๋าลูกค้าประจำห้อง (<code>/setwallet</code>)
                  </div>
                  <div style={{ fontSize: '12px', color: 'var(--t2)', marginTop: '2px' }}>
                    แสดง Address คัดลอก 1 คลิกบนการ์ดสลิป และจับคู่ยอดโอนออกเข้าห้องอัตโนมัติ
                  </div>
                </div>
                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                  <input
                    className="ce-input"
                    placeholder="Chat ID ห้อง (ว่าง = ห้องหลัก)"
                    value={cwRoomInput}
                    onChange={(e) => setCwRoomInput(e.target.value)}
                    style={{ flex: '1 1 130px', fontFamily: "'Space Mono', monospace" }}
                  />
                  <input
                    className="ce-input"
                    placeholder="T... / 0x... / binance UID"
                    value={cwAddressInput}
                    onChange={(e) => setCwAddressInput(e.target.value)}
                    style={{ flex: '2 1 200px', fontFamily: "'Space Mono', monospace" }}
                  />
                  <CeButton
                    variant="primary"
                    size="sm"
                    onClick={() => void handleBindCustomerWallet('set')}
                    loading={loadingAction === 'bind-cwallet'}
                  >
                    💾 ผูกกระเป๋า
                  </CeButton>
                </div>
                {roomWallets.filter((r) => r.customerWallet?.address).length === 0 ? (
                  <div style={{ fontSize: '12px', color: 'var(--t3)' }}>
                    ยังไม่มีกระเป๋าที่ผูกไว้ · ลูกค้าพิมพ์ <code>/setwallet &lt;Address&gt;</code> ในกลุ่มได้ทันที
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', maxHeight: '150px', overflowY: 'auto' }}>
                    {roomWallets
                      .filter((r) => r.customerWallet?.address)
                      .map((r) => (
                        <div
                          key={r.chatId}
                          style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            gap: '8px',
                            padding: '8px 10px',
                            borderRadius: '10px',
                            background: 'var(--b1)',
                            fontSize: '11.5px',
                          }}
                        >
                          <div style={{ minWidth: 0, flex: 1 }}>
                            <strong>{r.title}</strong> · <span style={{ color: 'var(--c)' }}>{r.customerWallet?.network}</span>
                            <div
                              onClick={() => copyText(r.customerWallet?.address || '')}
                              style={{
                                fontFamily: "'Space Mono', monospace",
                                color: 'var(--g)',
                                cursor: 'pointer',
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                              }}
                              title="แตะคัดลอก Address"
                            >
                              📋 {r.customerWallet?.address}
                            </div>
                          </div>
                          <CeButton
                            variant="ghost"
                            size="sm"
                            onClick={() => void handleBindCustomerWallet('clear', r.chatId)}
                          >
                            ลบ
                          </CeButton>
                        </div>
                      ))}
                  </div>
                )}
              </div>
            </div>

            {/* 5. Official Link Hub (/links) & Extra Social Channels Manager */}
            <div
              style={{
                background: 'var(--b2)',
                border: '1px solid var(--gb)',
                borderRadius: '16px',
                padding: '20px',
                display: 'flex',
                flexDirection: 'column',
                gap: '12px',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                <div>
                  <div style={{ fontSize: '14.5px', fontWeight: 800, color: 'var(--g)' }}>
                    🔗 จัดการหน้ารวมลิงก์ (<code>/links</code>) & ช่องทางติดต่อเสริม
                  </div>
                  <div style={{ fontSize: '12px', color: 'var(--t2)', marginTop: '2px' }}>
                    เพิ่มปุ่มช่องทางเสริม (เช่น LINE OA, กลุ่มสำรอง Telegram, ช่องประกาศ) ให้แสดงบนหน้า <code>/links</code> และคำสั่ง <code>/links</code> ในบอทอัตโนมัติ
                  </div>
                </div>
                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                  <CeButton
                    variant="outline"
                    size="sm"
                    onClick={() => copyText(`${window.location.origin}/links?lock=vip`)}
                  >
                    📋 คัดลอกลิงก์ส่งลูกค้า
                  </CeButton>
                  <a
                    href="/links"
                    target="_blank"
                    rel="noopener noreferrer"
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      padding: '6px 12px',
                      borderRadius: '9px',
                      border: '1px solid var(--gb)',
                      background: 'var(--ga)',
                      color: 'var(--g)',
                      fontSize: '12px',
                      fontWeight: 800,
                      textDecoration: 'none',
                    }}
                  >
                    ↗ เปิดหน้า /links
                  </a>
                </div>
              </div>

              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                <input
                  className="ce-input"
                  placeholder="ชื่อปุ่ม (เช่น LINE Official 24 ชม.)"
                  value={newLinkTitle}
                  onChange={(e) => setNewLinkTitle(e.target.value)}
                  style={{ flex: '1 1 170px' }}
                />
                <input
                  className="ce-input"
                  placeholder="URL (เช่น https://lin.ee/... หรือ https://t.me/...)"
                  value={newLinkUrl}
                  onChange={(e) => setNewLinkUrl(e.target.value)}
                  style={{ flex: '2 1 220px', fontFamily: "'Space Mono', monospace" }}
                />
                <input
                  className="ce-input"
                  placeholder="คำอธิบายสั้น (ไม่บังคับ)"
                  value={newLinkDesc}
                  onChange={(e) => setNewLinkDesc(e.target.value)}
                  style={{ flex: '1 1 160px' }}
                />
                <input
                  className="ce-input"
                  placeholder="ป้าย (เช่น VIP)"
                  value={newLinkBadge}
                  onChange={(e) => setNewLinkBadge(e.target.value)}
                  style={{ flex: '0 1 105px' }}
                />
                <CeButton
                  variant="gold"
                  size="sm"
                  onClick={() => void handleAddCustomHubLink()}
                  loading={loadingAction === 'save-settings'}
                >
                  + เพิ่มลิงก์
                </CeButton>
              </div>

              {customHubLinks.length > 0 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  {customHubLinks.map((lnk) => (
                    <div
                      key={lnk.id}
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        gap: '10px',
                        padding: '8px 12px',
                        borderRadius: '10px',
                        background: 'var(--b1)',
                        fontSize: '12px',
                      }}
                    >
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <strong>{lnk.title}</strong>
                        {lnk.badge && (
                          <span style={{ marginLeft: '6px', color: 'var(--g)', fontWeight: 700 }}>[{lnk.badge}]</span>
                        )}
                        {lnk.desc && <span style={{ color: 'var(--t2)' }}> · {lnk.desc}</span>}
                        <div
                          style={{
                            fontFamily: "'Space Mono', monospace",
                            fontSize: '11px',
                            color: 'var(--c)',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                          }}
                        >
                          {lnk.url}
                        </div>
                      </div>
                      <CeButton variant="ghost" size="sm" onClick={() => void handleRemoveCustomHubLink(lnk.id)}>
                        ลบ
                      </CeButton>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Self-Service: Notification Event Toggles */}
            <div
              style={{
                background: 'var(--b0)',
                border: '1px solid var(--br)',
                borderRadius: '16px',
                padding: '16px',
                display: 'flex',
                flexDirection: 'column',
                gap: '10px',
              }}
            >
              <div style={{ fontSize: '14.5px', fontWeight: 800, color: 'var(--c)' }}>
                🔔 เปิด/ปิดการแจ้งเตือนอัตโนมัติ (แก้เองได้ทันที)
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: '8px' }}>
                {(
                  [
                    ['onScan', 'สแกนสลิปใหม่'],
                    ['onSettle', 'โอนเหรียญ / ปิดบิล'],
                    ['onMismatch', 'บัญชี / วันที่ไม่ตรง'],
                    ['onNewCycle', 'ปิดกะ / เปิดรอบใหม่'],
                  ] as Array<[keyof NotifyEvents, string]>
                ).map(([key, label]) => (
                  <label
                    key={key}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '10px',
                      padding: '10px 12px',
                      borderRadius: '10px',
                      background: 'var(--b1)',
                      fontSize: '12.5px',
                      cursor: 'pointer',
                    }}
                  >
                    <span>{label}</span>
                    <input
                      type="checkbox"
                      checked={Boolean(notifyEvents[key])}
                      onChange={(e) => {
                        const next: NotifyEvents = { ...notifyEvents, [key]: e.target.checked };
                        setNotifyEvents(next);
                        void handleSaveSettings(false, undefined, undefined, next);
                      }}
                    />
                  </label>
                ))}
              </div>
            </div>

            {/* Self-Service: Per-Room Balance Clear */}
            <div
              style={{
                background: 'var(--b0)',
                border: '1px solid var(--br)',
                borderRadius: '16px',
                padding: '16px',
                display: 'flex',
                flexDirection: 'column',
                gap: '10px',
              }}
            >
              <div style={{ fontSize: '14.5px', fontWeight: 800, color: 'var(--g)' }}>
                🏠 จัดการห้อง &amp; ล้างยอดรายห้อง (เก็บประวัติบิลไว้)
              </div>
              {activeRooms.length === 0 ? (
                <div style={{ fontSize: '12px', color: 'var(--t2)' }}>
                  ยังไม่มีห้องที่เชื่อมต่อ — หรือกดล้างยอดห้องหลักได้จากปุ่มด้านล่าง
                  <div style={{ marginTop: '8px' }}>
                    <CeButton
                      variant="ghost"
                      size="sm"
                      onClick={() => void handleClearBalance(chatIdInput || undefined, 'ห้องหลัก')}
                      loading={loadingAction === (chatIdInput ? `clear-balance:${chatIdInput}` : 'clear-balance')}
                    >
                      🧹 ล้างยอดห้องหลัก
                    </CeButton>
                  </div>
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  {activeRooms.map((r) => (
                    <div
                      key={r.chatId}
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        gap: '10px',
                        padding: '9px 12px',
                        borderRadius: '10px',
                        background: 'var(--b1)',
                        fontSize: '12.5px',
                      }}
                    >
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <strong>{r.title || r.chatId}</strong>
                        <span style={{ color: 'var(--t2)', marginLeft: '8px' }}>
                          เรท {r.rate} ({r.rateMode})
                        </span>
                      </div>
                      <CeButton
                        variant="ghost"
                        size="sm"
                        onClick={() => void handleClearBalance(r.chatId, r.title || r.chatId)}
                        loading={loadingAction === `clear-balance:${r.chatId}`}
                      >
                        🧹 ล้างยอด
                      </CeButton>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Self-Service: Config Backup & Restore JSON */}
            <div
              style={{
                background: 'var(--b0)',
                border: '1px solid var(--br)',
                borderRadius: '16px',
                padding: '16px',
                display: 'flex',
                flexDirection: 'column',
                gap: '10px',
              }}
            >
              <div style={{ fontSize: '14.5px', fontWeight: 800, color: 'var(--c)' }}>
                💾 สำรอง / นำเข้าการตั้งค่าทั้งหมด (JSON)
              </div>
              <div style={{ fontSize: '12px', color: 'var(--t2)' }}>
                บันทึกค่า spread, ประกาศบอท, ลิงก์ /links, รายชื่อแอดมิน และการเปิด/ปิดแจ้งเตือนไว้สำรองหรือย้ายเครื่องได้เอง
              </div>
              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                <CeButton
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    const payload = {
                      exportedAt: new Date().toISOString(),
                      rateSpread: Number(spreadInput),
                      customBotNotice: customBotNoticeInput,
                      customHubLinks,
                      adminWhitelist,
                      notifyEvents,
                    };
                    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement('a');
                    a.href = url;
                    a.download = `ce-vault-settings-${new Date().toISOString().slice(0, 10)}.json`;
                    a.click();
                    URL.revokeObjectURL(url);
                    showToast('💾 ดาวน์โหลดไฟล์ตั้งค่า JSON สำเร็จ');
                  }}
                >
                  ⬇️ ดาวน์โหลดตั้งค่า (JSON)
                </CeButton>
                <label
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    padding: '6px 12px',
                    borderRadius: '10px',
                    border: '1px solid var(--br)',
                    fontSize: '12px',
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  ⬆️ นำเข้าตั้งค่า (JSON)
                  <input
                    type="file"
                    accept="application/json,.json"
                    style={{ display: 'none' }}
                    onChange={async (e) => {
                      const file = e.target.files?.[0];
                      e.target.value = '';
                      if (!file) return;
                      try {
                        const parsed = JSON.parse(await file.text());
                        const nextAdmins = Array.isArray(parsed.adminWhitelist) ? parsed.adminWhitelist.map(String) : adminWhitelist;
                        const nextLinks = Array.isArray(parsed.customHubLinks) ? parsed.customHubLinks : customHubLinks;
                        const nextNotify: NotifyEvents =
                          parsed.notifyEvents && typeof parsed.notifyEvents === 'object'
                            ? { ...notifyEvents, ...parsed.notifyEvents }
                            : notifyEvents;
                        if (parsed.rateSpread !== undefined && !isNaN(Number(parsed.rateSpread))) {
                          setSpreadInput(String(parsed.rateSpread));
                        }
                        if (typeof parsed.customBotNotice === 'string') setCustomBotNoticeInput(parsed.customBotNotice);
                        setAdminWhitelist(nextAdmins);
                        setCustomHubLinks(nextLinks);
                        setNotifyEvents(nextNotify);
                        await fetch('/api/settings', {
                          method: 'POST',
                          headers: { 'Content-Type': 'application/json' },
                          body: JSON.stringify({
                            rateSpread: parsed.rateSpread !== undefined ? Number(parsed.rateSpread) : Number(spreadInput),
                            customBotNotice: typeof parsed.customBotNotice === 'string' ? parsed.customBotNotice : customBotNoticeInput,
                            customHubLinks: nextLinks,
                            adminWhitelist: nextAdmins,
                            notifyEvents: nextNotify,
                          }),
                        });
                        showToast('✅ นำเข้าและบันทึกการตั้งค่าจากไฟล์ JSON สำเร็จ');
                      } catch (err) {
                        showToast(`❌ ไฟล์ JSON ไม่ถูกต้อง: ${String(err)}`);
                      }
                    }}
                  />
                </label>
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
