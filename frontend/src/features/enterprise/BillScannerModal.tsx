"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { BarcodeDetector } from "barcode-detector/ponyfill";
import {
  Camera,
  QrCode,
  Upload,
  Check,
  X,
  Loader2,
  Sparkles,
  Plus,
  Minus,
  Trash2,
  ShoppingCart,
  PackagePlus,
  StopCircle,
  Volume2,
  VolumeX,
  Flashlight,
} from "lucide-react";
import {
  lookupBarcodeRemote,
  posCheckoutRemote,
  posReceiveRemote,
  scanSupplierBillRemote,
  type ScannedBillItem,
} from "@/lib/api";
import { formatINR } from "@/lib/format";
import { useCueWorkspace } from "@/store/CueWorkspaceContext";
import type { BaseUnit, Product } from "@/types/cue";

interface CartLine {
  product: Product;
  quantity: number;
  unitPrice: number;
}

function getAudioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const Ctx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  return Ctx ? new Ctx() : null;
}

function playScanningPulse(muted: boolean) {
  if (muted) return;
  try {
    const ctx = getAudioContext();
    if (!ctx) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(660, ctx.currentTime);
    gain.gain.setValueAtTime(0.018, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.05);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.055);
  } catch {
    // ignore audio restrictions
  }
}

function playScanSuccess(muted: boolean) {
  try {
    if (navigator.vibrate) navigator.vibrate(45);
    if (muted) return;
    const ctx = getAudioContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(1180, now);
    osc.frequency.setValueAtTime(1680, now + 0.06);
    gain.gain.setValueAtTime(0.11, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.17);
  } catch {
    // ignore
  }
}

function playScanError(muted: boolean) {
  try {
    if (navigator.vibrate) navigator.vibrate([70, 40, 70]);
    if (muted) return;
    const ctx = getAudioContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sawtooth";
    osc.frequency.setValueAtTime(300, now);
    osc.frequency.setValueAtTime(210, now + 0.09);
    gain.gain.setValueAtTime(0.08, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.21);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.22);
  } catch {
    // ignore
  }
}

export function BillScannerModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const {
    products,
    customers,
    isLiveBackend,
    submitCommand,
    addManualProduct,
    refreshWorkspace,
    broadcastWorkspaceSync,
  } = useCueWorkspace();

  const [tab, setTab] = useState<"pos" | "invoice">("pos");
  const [posMode, setPosMode] = useState<"sell" | "receive">("sell");
  const [barcodeInput, setBarcodeInput] = useState("");
  const [cameraActive, setCameraActive] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [torchSupported, setTorchSupported] = useState(false);
  const [soundMuted, setSoundMuted] = useState(false);
  const [lookingUp, setLookingUp] = useState(false);
  const [scanLockedLabel, setScanLockedLabel] = useState<string | null>(null);
  const [statusNote, setStatusNote] = useState<{ tone: "sage" | "ochre" | "crimson"; text: string } | null>(null);

  const [cart, setCart] = useState<CartLine[]>([]);
  const [payMethod, setPayMethod] = useState<"cash" | "upi" | "credit">("cash");
  const [selectedCustomerId, setSelectedCustomerId] = useState<string>("");
  const [checkingOut, setCheckingOut] = useState(false);

  const [newProdDraft, setNewProdDraft] = useState<{
    barcode: string;
    name: string;
    category: string;
    baseUnit: BaseUnit;
    sizeLabel: string;
    costPrice: string;
    sellingPrice: string;
    openingStock: string;
    sourceLabel?: string;
    imageUrl?: string | null;
  } | null>(null);

  const [scanning, setScanning] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);
  const [supplierName, setSupplierName] = useState<string | null>(null);
  const [items, setItems] = useState<ScannedBillItem[]>([]);
  const [receiving, setReceiving] = useState(false);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const controlsRef = useRef<{ stop: () => void } | null>(null);
  const timerRef = useRef<number | null>(null);
  const pulseTimerRef = useRef<number | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const lastScanRef = useRef<{ code: string; at: number }>({ code: "", at: 0 });
  const lockTimerRef = useRef<number | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const triggerLockAnimation = useCallback((label: string) => {
    setScanLockedLabel(label);
    if (lockTimerRef.current) window.clearTimeout(lockTimerRef.current);
    lockTimerRef.current = window.setTimeout(() => {
      setScanLockedLabel(null);
    }, 950);
  }, []);

  const stopCamera = useCallback(() => {
    if (timerRef.current) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (pulseTimerRef.current) {
      window.clearInterval(pulseTimerRef.current);
      pulseTimerRef.current = null;
    }
    try {
      controlsRef.current?.stop();
    } catch {
      // ignore
    }
    controlsRef.current = null;
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current?.srcObject) {
      const s = videoRef.current.srcObject as MediaStream;
      s.getTracks().forEach((t) => t.stop());
      videoRef.current.srcObject = null;
    }
    setTorchOn(false);
    setTorchSupported(false);
    setCameraActive(false);
    lastScanRef.current = { code: "", at: 0 };
  }, []);

  useEffect(() => {
    if (!open) {
      stopCamera();
      setStatusNote(null);
    } else if (tab === "pos") {
      window.setTimeout(() => inputRef.current?.focus(), 120);
    }
  }, [open, stopCamera, tab]);

  const addProductToCart = useCallback(
    (prod: Product) => {
      let stockOk = true;
      setCart((prev) => {
        const existing = prev.find((l) => l.product.id === prod.id);
        if (posMode === "sell" && ((existing?.quantity ?? 0) + 1) > prod.stock) {
          stockOk = false;
          return prev;
        }
        if (existing) {
          return prev.map((l) =>
            l.product.id === prod.id ? { ...l, quantity: l.quantity + 1 } : l
          );
        }
        return [
          ...prev,
          {
            product: prod,
            quantity: 1,
            unitPrice: posMode === "sell" ? prod.sellingPrice : prod.costPrice,
          },
        ];
      });
      if (!stockOk) {
        playScanError(soundMuted);
        setStatusNote({
          tone: "crimson",
          text: `Only ${prod.stock} ${prod.baseUnit} of ${prod.name} in stock.`,
        });
        return;
      }
      playScanSuccess(soundMuted);
      triggerLockAnimation(
        `${prod.name}${prod.sizeLabel ? ` ${prod.sizeLabel}` : ""} · ${
          posMode === "sell" ? formatINR(prod.sellingPrice) : "+1"
        }`
      );
      setStatusNote({
        tone: "sage",
        text: `Scanned ${prod.name}${prod.sizeLabel ? ` (${prod.sizeLabel})` : ""} · ${
          posMode === "sell" ? formatINR(prod.sellingPrice) : "Added to receive batch"
        }`,
      });
    },
    [posMode, soundMuted, triggerLockAnimation]
  );

  const handleBarcodeDetected = useCallback(
    async (rawCode: string, fromCamera = false) => {
      const code = rawCode.trim();
      if (!code) return;
      const now = Date.now();
      // First scan of any barcode (or switching to a different barcode) runs immediately.
      // Holding the same barcode in front of the camera pauses 2s before incrementing quantity again.
      const repeatCooldownMs = fromCamera ? 2000 : 250;
      if (lastScanRef.current.code === code && now - lastScanRef.current.at < repeatCooldownMs) {
        return;
      }
      lastScanRef.current = { code, at: now };
      setBarcodeInput(code);
      setStatusNote(null);

      const norm = code.replace(/^0+/, "") || code;
      const localMatch = products.find((p) => {
        const bc = (p.barcode || "").trim();
        const sku = p.skuCode.trim();
        return (
          (bc && (bc === code || (bc.replace(/^0+/, "") || bc) === norm)) ||
          sku.toLowerCase() === code.toLowerCase() ||
          p.aliases.some((a) => a.toLowerCase() === code.toLowerCase())
        );
      });
      if (localMatch) {
        addProductToCart(localMatch);
        setBarcodeInput("");
        return;
      }

      setLookingUp(true);
      try {
        if (isLiveBackend) {
          const res = await lookupBarcodeRemote(code);
          if (res.found_in_store && res.product) {
            const mapped: Product = {
              id: res.product.id,
              skuCode: res.product.sku_code,
              barcode: res.product.barcode,
              sizeLabel: res.product.size_label || undefined,
              name: res.product.name,
              category: res.product.category,
              baseUnit: res.product.base_unit,
              costPrice: res.product.cost_price,
              sellingPrice: res.product.selling_price,
              stock: res.product.stock,
              lowStockThreshold: 5,
              aliases: [],
            };
            addProductToCart(mapped);
            setBarcodeInput("");
            return;
          }
          playScanSuccess(soundMuted);
          setNewProdDraft({
            barcode: code,
            name: res.suggestion?.name || "",
            category: res.suggestion?.category || "General",
            baseUnit: res.suggestion?.base_unit || "piece",
            sizeLabel: res.suggestion?.size_label || res.suggestion?.pack_label || "",
            costPrice: "",
            sellingPrice: "",
            openingStock: posMode === "receive" ? "10" : "1",
            sourceLabel: res.suggestion ? "Auto-filled via Open Food Facts" : "New barcode — enter details",
            imageUrl: res.suggestion?.image_url,
          });
          setStatusNote({
            tone: "ochre",
            text: res.suggestion
              ? `Found "${res.suggestion.name}"! Enter MRP & stock to add.`
              : `Barcode ${code} not in inventory. Enter product details & MRP.`,
          });
          return;
        }
      } catch {
        playScanError(soundMuted);
      } finally {
        setLookingUp(false);
      }

      playScanSuccess(soundMuted);
      setNewProdDraft({
        barcode: code,
        name: "",
        category: "General",
        baseUnit: "piece",
        sizeLabel: "",
        costPrice: "",
        sellingPrice: "",
        openingStock: "1",
        sourceLabel: "New barcode — enter details",
      });
    },
    [addProductToCart, isLiveBackend, posMode, products, soundMuted]
  );

  const toggleTorch = async () => {
    const track = streamRef.current?.getVideoTracks()?.[0];
    if (!track) return;
    try {
      const next = !torchOn;
      await track.applyConstraints({
        advanced: [{ torch: next } as unknown as MediaTrackConstraintSet],
      });
      setTorchOn(next);
    } catch {
      // ignore unsupported torch
    }
  };

  const startCameraScanner = async () => {
    setStatusNote(null);
    setCameraActive(true);
    try {
      await new Promise((r) => setTimeout(r, 80));
      if (!videoRef.current) {
        setCameraActive(false);
        return;
      }

      const constraints: MediaStreamConstraints = {
        video: {
          facingMode: { ideal: "environment" },
          width: { ideal: 1920, min: 1280 },
          height: { ideal: 1080, min: 720 },
          advanced: [{ focusMode: "continuous" } as unknown as MediaTrackConstraintSet],
        },
        audio: false,
      };

      const stream = await navigator.mediaDevices.getUserMedia(constraints);
      streamRef.current = stream;
      videoRef.current.srcObject = stream;
      await videoRef.current.play();

      const track = stream.getVideoTracks()[0];
      const caps = track?.getCapabilities?.() as { torch?: boolean } | undefined;
      setTorchSupported(Boolean(caps?.torch));

      // Continuous subtle scanning pulse so shopkeeper hears scanner is active
      pulseTimerRef.current = window.setInterval(() => {
        playScanningPulse(soundMuted);
      }, 1250);

      // ZXing-C++ WebAssembly BarcodeDetector (instant on Android, iOS, Windows, macOS)
      // Alternates raw center-ROI crop and high-contrast grayscale crop to beat plastic glare
      const detector = new BarcodeDetector({
        formats: ["ean_13", "ean_8", "upc_a", "upc_e", "code_128", "code_39", "itf", "qr_code"],
      });
      const canvas = document.createElement("canvas");
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      let busy = false;
      let frameTick = 0;

      timerRef.current = window.setInterval(async () => {
        if (busy || !videoRef.current || videoRef.current.readyState < 2) return;
        const vid = videoRef.current;
        const vw = vid.videoWidth;
        const vh = vid.videoHeight;
        if (!vw || !vh) return;
        busy = true;
        frameTick += 1;
        try {
          if (ctx) {
            const cropW = Math.round(vw * 0.82);
            const cropH = Math.round(vh * 0.65);
            const sx = Math.round((vw - cropW) / 2);
            const sy = Math.round((vh - cropH) / 2);
            const targetW = Math.min(960, cropW);
            const targetH = Math.round((cropH / cropW) * targetW);
            if (canvas.width !== targetW || canvas.height !== targetH) {
              canvas.width = targetW;
              canvas.height = targetH;
            }
            ctx.filter = frameTick % 2 === 0 ? "contrast(1.65) grayscale(1)" : "none";
            ctx.drawImage(vid, sx, sy, cropW, cropH, 0, 0, targetW, targetH);
            const found = await detector.detect(canvas);
            if (found.length > 0 && found[0].rawValue) {
              handleBarcodeDetected(found[0].rawValue, true);
              return;
            }
          } else {
            const found = await detector.detect(vid);
            if (found.length > 0 && found[0].rawValue) {
              handleBarcodeDetected(found[0].rawValue, true);
            }
          }
        } catch {
          // ignore transient frame error
        } finally {
          busy = false;
        }
      }, 65);
    } catch {
      stopCamera();
      playScanError(soundMuted);
      setStatusNote({
        tone: "crimson",
        text: "Camera unavailable or permission denied. Use USB barcode gun or type barcode.",
      });
    }
  };

  const handleSaveNewProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newProdDraft || !newProdDraft.name.trim()) return;
    const mrp = Number(newProdDraft.sellingPrice || 0);
    const cost = Number(newProdDraft.costPrice || (mrp > 0 ? Math.round(mrp * 0.85) : 0));
    const stock = Math.max(0, Number(newProdDraft.openingStock || 1));
    const cleanSku =
      newProdDraft.name
        .toUpperCase()
        .replace(/[^A-Z0-9]/g, "")
        .slice(0, 6) || "ITEM";

    addManualProduct({
      skuCode: `${cleanSku}-${newProdDraft.barcode.slice(-4)}`,
      barcode: newProdDraft.barcode,
      sizeLabel: newProdDraft.sizeLabel.trim() || undefined,
      name: newProdDraft.name.trim(),
      category: newProdDraft.category.trim() || "General",
      baseUnit: newProdDraft.baseUnit,
      costPrice: cost,
      sellingPrice: mrp,
      stock,
      lowStockThreshold: 5,
      aliases: [newProdDraft.barcode],
    });
    playScanSuccess(soundMuted);
    setStatusNote({
      tone: "sage",
      text: `Added "${newProdDraft.name.trim()}" (${stock} ${newProdDraft.baseUnit} @ ${formatINR(mrp)}) to inventory & synced!`,
    });
    setNewProdDraft(null);
    setBarcodeInput("");
  };

  const handleConfirmPosAction = async () => {
    if (cart.length === 0) return;
    if (posMode === "sell" && payMethod === "credit" && !selectedCustomerId) {
      playScanError(soundMuted);
      setStatusNote({ tone: "crimson", text: "Please select a customer for Udhaar checkout." });
      return;
    }
    setCheckingOut(true);
    setStatusNote(null);
    try {
      if (posMode === "sell") {
        if (isLiveBackend) {
          await posCheckoutRemote({
            items: cart.map((l) => ({
              product_id: l.product.id,
              quantity: l.quantity,
              unit_price: l.unitPrice,
            })),
            payment_status: payMethod === "credit" ? "credit" : "paid",
            payment_method: payMethod,
            customer_id: payMethod === "credit" ? selectedCustomerId : undefined,
            notes: "Mobile/POS Barcode Checkout",
          });
          void refreshWorkspace().then(() => broadcastWorkspaceSync());
        } else {
          for (const l of cart) {
            await submitCommand(
              `${l.quantity} ${l.product.baseUnit} ${l.product.name} ${payMethod === "upi" ? "online" : "cash"} mein bik gayi`
            );
          }
        }
        playScanSuccess(soundMuted);
        setStatusNote({ tone: "sage", text: `Sold ${cart.length} item(s) & synced across all devices!` });
      } else {
        if (isLiveBackend) {
          await posReceiveRemote({
            items: cart.map((l) => ({
              product_id: l.product.id,
              quantity: l.quantity,
              unit_cost: l.unitPrice,
            })),
            notes: "Barcode POS Stock Receive",
          });
          void refreshWorkspace().then(() => broadcastWorkspaceSync());
        } else {
          for (const l of cart) {
            await submitCommand(
              `${l.quantity} ${l.product.baseUnit} ${l.product.name} aaya hai ${l.unitPrice} rupaye ke rate par`
            );
          }
        }
        playScanSuccess(soundMuted);
        setStatusNote({ tone: "sage", text: `Received ${cart.length} item(s) into stock & synced!` });
      }
      setCart([]);
    } catch (err) {
      playScanError(soundMuted);
      setStatusNote({
        tone: "crimson",
        text: err instanceof Error ? err.message : "Checkout failed. Please retry.",
      });
    } finally {
      setCheckingOut(false);
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!isLiveBackend) {
      setScanError("Sign in (or use 1-Click Evaluator Login) to scan invoices with Gemini Vision.");
      return;
    }
    setScanning(true);
    setScanError(null);
    setItems([]);
    try {
      const res = await scanSupplierBillRemote(file);
      setSupplierName(res.supplier_name);
      setItems(res.items || []);
      if (res.note && (!res.items || res.items.length === 0)) {
        setScanError(res.note);
      }
    } catch (err) {
      setScanError(err instanceof Error ? err.message : "Failed to scan bill.");
    } finally {
      setScanning(false);
    }
  };

  const handleReceiveAll = async () => {
    if (items.length === 0) return;
    setReceiving(true);
    try {
      for (const it of items) {
        const name = it.matched_product_name || it.spoken_name;
        if (!it.matched_product_id) {
          addManualProduct({
            skuCode: name.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8) || "SKU",
            name,
            category: "General",
            baseUnit: it.unit,
            costPrice: it.unit_cost || 0,
            sellingPrice: it.unit_cost > 0 ? Math.round(it.unit_cost * 1.15) : 0,
            stock: it.quantity,
            lowStockThreshold: 5,
            aliases: [],
          });
        } else {
          await submitCommand(
            `${it.quantity} ${it.unit} ${name} aaya hai ${it.unit_cost} rupaye ke rate par`
          );
        }
      }
      broadcastWorkspaceSync();
      onClose();
    } finally {
      setReceiving(false);
    }
  };

  if (!open) return null;

  const cartTotal = cart.reduce((acc, l) => acc + l.quantity * l.unitPrice, 0);

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-ink/45 backdrop-blur-sm sm:p-4">
      <div className="w-full h-[92vh] sm:h-auto sm:max-h-[88vh] sm:max-w-xl bg-paper-elevated border border-rule-strong rounded-t-2xl sm:rounded-2xl shadow-dock flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-4 sm:px-5 py-3.5 border-b border-rule flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-vermilion" />
            <h2 className="text-sm font-semibold text-ink">POS Barcode &amp; AI Bill Scanner</h2>
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setSoundMuted((m) => !m)}
              className="p-1.5 rounded-lg text-ink-muted hover:text-ink hover:bg-paper-subtle"
              title={soundMuted ? "Unmute POS sound effects" : "Mute POS sound effects"}
            >
              {soundMuted ? <VolumeX className="w-4 h-4 text-crimson" /> : <Volume2 className="w-4 h-4 text-sage" />}
            </button>
            <button
              type="button"
              onClick={() => {
                stopCamera();
                onClose();
              }}
              className="p-1.5 rounded-lg text-ink-muted hover:text-ink hover:bg-paper-subtle"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Top Tabs */}
        <div className="px-4 sm:px-5 flex gap-3 border-b border-rule bg-paper-subtle shrink-0">
          <button
            type="button"
            onClick={() => setTab("pos")}
            className={`px-2 py-2.5 text-xs font-medium border-b-2 transition-colors ${
              tab === "pos"
                ? "border-vermilion text-ink"
                : "border-transparent text-ink-muted hover:text-ink"
            }`}
          >
            <span className="inline-flex items-center gap-1.5">
              <QrCode className="w-3.5 h-3.5" />
              Barcode POS &amp; Add
            </span>
          </button>
          <button
            type="button"
            onClick={() => {
              stopCamera();
              setTab("invoice");
            }}
            className={`px-2 py-2.5 text-xs font-medium border-b-2 transition-colors ${
              tab === "invoice"
                ? "border-vermilion text-ink"
                : "border-transparent text-ink-muted hover:text-ink"
            }`}
          >
            <span className="inline-flex items-center gap-1.5">
              <Camera className="w-3.5 h-3.5" />
              Supplier Bill OCR
            </span>
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
          {tab === "pos" ? (
            <>
              <div className="flex items-center justify-between gap-2">
                <div className="inline-flex p-0.5 rounded-xl bg-paper border border-rule">
                  <button
                    type="button"
                    onClick={() => {
                      setPosMode("sell");
                      setCart([]);
                    }}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 transition-colors ${
                      posMode === "sell" ? "bg-ink text-paper" : "text-ink-secondary"
                    }`}
                  >
                    <ShoppingCart className="w-3.5 h-3.5" />
                    Sell Cart
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setPosMode("receive");
                      setCart([]);
                    }}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 transition-colors ${
                      posMode === "receive" ? "bg-sage text-white" : "text-ink-secondary"
                    }`}
                  >
                    <PackagePlus className="w-3.5 h-3.5" />
                    Receive Stock
                  </button>
                </div>

                <span className="text-[10px] font-mono text-ink-muted">
                  {cameraActive ? "Scanning Active..." : "Live Sync Ready"}
                </span>
              </div>

              {/* USB Barcode Gun Input + Camera Trigger */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  handleBarcodeDetected(barcodeInput);
                }}
                className="flex gap-2"
              >
                <input
                  ref={inputRef}
                  type="text"
                  value={barcodeInput}
                  onChange={(e) => setBarcodeInput(e.target.value)}
                  placeholder="USB barcode gun or type barcode + Enter..."
                  className="flex-1 px-3 py-2.5 rounded-xl bg-paper border border-rule text-xs font-mono text-ink focus:outline-none focus:border-vermilion"
                />
                {!cameraActive ? (
                  <button
                    type="button"
                    onClick={startCameraScanner}
                    className="px-3.5 py-2.5 rounded-xl bg-ink text-paper text-xs font-medium inline-flex items-center gap-1.5 shrink-0"
                  >
                    <Camera className="w-4 h-4" />
                    <span>Scan Cam</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={stopCamera}
                    className="px-3.5 py-2.5 rounded-xl bg-crimson text-white text-xs font-medium inline-flex items-center gap-1.5 shrink-0"
                  >
                    <StopCircle className="w-4 h-4" />
                    <span>Stop</span>
                  </button>
                )}
              </form>

              {/* Camera Preview with Kinetic Lock-On Reticle */}
              {cameraActive && (
                <div className="relative rounded-2xl overflow-hidden border border-rule-strong bg-black">
                  <video
                    ref={videoRef}
                    className="w-full h-56 sm:h-60 object-cover"
                    muted
                    playsInline
                  />

                  {/* Subtle dark vignette around target zone */}
                  <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-black/35 via-transparent to-black/45" />

                  {/* Kinetic 4-Corner Reticle (Breathes while scanning, snaps tight emerald when locked) */}
                  <div
                    className={`pointer-events-none absolute inset-6 sm:inset-x-14 sm:inset-y-7 transition-all duration-200 ${
                      scanLockedLabel ? "scale-90" : "animate-cue-reticle"
                    }`}
                  >
                    <span
                      className={`absolute top-0 left-0 w-6 h-6 border-t-[3px] border-l-[3px] rounded-tl-lg transition-colors duration-150 ${
                        scanLockedLabel ? "border-emerald-400" : "border-white/90"
                      }`}
                    />
                    <span
                      className={`absolute top-0 right-0 w-6 h-6 border-t-[3px] border-r-[3px] rounded-tr-lg transition-colors duration-150 ${
                        scanLockedLabel ? "border-emerald-400" : "border-white/90"
                      }`}
                    />
                    <span
                      className={`absolute bottom-0 left-0 w-6 h-6 border-b-[3px] border-l-[3px] rounded-bl-lg transition-colors duration-150 ${
                        scanLockedLabel ? "border-emerald-400" : "border-white/90"
                      }`}
                    />
                    <span
                      className={`absolute bottom-0 right-0 w-6 h-6 border-b-[3px] border-r-[3px] rounded-br-lg transition-colors duration-150 ${
                        scanLockedLabel ? "border-emerald-400" : "border-white/90"
                      }`}
                    />

                    {/* Curved Prism Wave Sweep — STOPS immediately when scanLockedLabel is active */}
                    {!scanLockedLabel && (
                      <div className="absolute inset-0 overflow-hidden rounded-lg">
                        <div className="w-full h-12 bg-gradient-to-b from-transparent via-vermilion/45 to-emerald-400/25 blur-[2px] animate-cue-sweep rounded-full" />
                      </div>
                    )}

                    {/* Lock-On Shockwave & Floating Item Pill */}
                    {scanLockedLabel && (
                      <div className="absolute inset-0 flex items-center justify-center">
                        <div className="absolute w-24 h-24 rounded-full border-2 border-emerald-400/80 animate-ping" />
                        <div className="relative px-3.5 py-1.5 rounded-full bg-emerald-500 text-white text-xs font-semibold shadow-lg inline-flex items-center gap-1.5">
                          <Check className="w-3.5 h-3.5 stroke-[3]" />
                          <span>LOCKED · {scanLockedLabel}</span>
                        </div>
                      </div>
                    )}
                  </div>

                  {torchSupported && (
                    <button
                      type="button"
                      onClick={toggleTorch}
                      className={`absolute top-2.5 right-2.5 p-2 rounded-full border ${
                        torchOn
                          ? "bg-ochre text-white border-ochre"
                          : "bg-black/60 text-white border-white/20"
                      }`}
                      title="Toggle Flashlight"
                    >
                      <Flashlight className="w-4 h-4" />
                    </button>
                  )}
                  <span
                    className={`absolute bottom-2 left-3 text-[10px] font-mono px-2.5 py-0.5 rounded-full backdrop-blur-sm ${
                      scanLockedLabel
                        ? "bg-emerald-500/90 text-white"
                        : "bg-black/60 text-white/90"
                    }`}
                  >
                    {scanLockedLabel ? "Captured — Scan next item" : "Listening for barcode..."}
                  </span>
                </div>
              )}

              {lookingUp && (
                <div className="flex items-center gap-2 text-xs text-ink-secondary">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-vermilion" />
                  Looking up barcode in store &amp; global catalog...
                </div>
              )}

              {statusNote && (
                <p
                  className={`text-xs px-3 py-2 rounded-xl border ${
                    statusNote.tone === "sage"
                      ? "bg-sage-soft text-sage border-sage/25"
                      : statusNote.tone === "crimson"
                        ? "bg-crimson-soft text-crimson border-crimson/25"
                        : "bg-ochre-soft text-ochre border-ochre/25"
                  }`}
                >
                  {statusNote.text}
                </p>
              )}

              {/* New Product Auto-Fill Form */}
              {newProdDraft && (
                <form
                  onSubmit={handleSaveNewProduct}
                  className="p-4 rounded-2xl bg-paper border border-vermilion/35 space-y-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-[10px] font-mono uppercase tracking-wider text-vermilion">
                        {newProdDraft.sourceLabel} · {newProdDraft.barcode}
                      </p>
                      <h3 className="text-sm font-semibold text-ink">Add New Scanned Product</h3>
                    </div>
                    <button
                      type="button"
                      onClick={() => setNewProdDraft(null)}
                      className="text-ink-muted hover:text-ink"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                    <div className="sm:col-span-2">
                      <label className="text-[10px] font-mono text-ink-muted">Product Name</label>
                      <input
                        required
                        value={newProdDraft.name}
                        onChange={(e) => setNewProdDraft({ ...newProdDraft, name: e.target.value })}
                        placeholder="e.g. Coca-Cola"
                        className="w-full mt-0.5 px-3 py-2 rounded-lg bg-paper-elevated border border-rule text-ink"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] font-mono text-ink-muted">Weight / Size</label>
                      <input
                        value={newProdDraft.sizeLabel}
                        onChange={(e) => setNewProdDraft({ ...newProdDraft, sizeLabel: e.target.value })}
                        placeholder="e.g. 750ml, 70g, 1kg"
                        className="w-full mt-0.5 px-3 py-2 rounded-lg bg-paper-elevated border border-rule font-mono text-ink"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] font-mono text-ink-muted">Category</label>
                      <input
                        value={newProdDraft.category}
                        onChange={(e) => setNewProdDraft({ ...newProdDraft, category: e.target.value })}
                        className="w-full mt-0.5 px-3 py-2 rounded-lg bg-paper-elevated border border-rule text-ink"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] font-mono text-ink-muted">Unit</label>
                      <select
                        value={newProdDraft.baseUnit}
                        onChange={(e) =>
                          setNewProdDraft({ ...newProdDraft, baseUnit: e.target.value as BaseUnit })
                        }
                        className="w-full mt-0.5 px-3 py-2 rounded-lg bg-paper-elevated border border-rule text-ink"
                      >
                        <option value="piece">piece</option>
                        <option value="packet">packet</option>
                        <option value="kg">kg</option>
                        <option value="litre">litre</option>
                        <option value="box">box</option>
                      </select>
                    </div>
                    <div>
                      <label className="text-[10px] font-mono text-ink-muted">Selling Price / MRP (₹) *</label>
                      <input
                        required
                        type="number"
                        min={0}
                        step="0.01"
                        value={newProdDraft.sellingPrice}
                        onChange={(e) => setNewProdDraft({ ...newProdDraft, sellingPrice: e.target.value })}
                        placeholder="Enter MRP"
                        className="w-full mt-0.5 px-3 py-2 rounded-lg bg-paper-elevated border border-rule font-mono text-ink"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="text-[10px] font-mono text-ink-muted">Opening Stock Qty *</label>
                      <input
                        required
                        type="number"
                        min={0}
                        step="0.01"
                        value={newProdDraft.openingStock}
                        onChange={(e) => setNewProdDraft({ ...newProdDraft, openingStock: e.target.value })}
                        className="w-full mt-0.5 px-3 py-2 rounded-lg bg-paper-elevated border border-rule font-mono text-ink"
                      />
                    </div>
                  </div>
                  <button
                    type="submit"
                    className="w-full py-2.5 rounded-xl bg-sage text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5"
                  >
                    <Plus className="w-4 h-4" />
                    Save Product to Inventory
                  </button>
                </form>
              )}

              {/* Scanned Cart Items */}
              {cart.length > 0 && (
                <div className="space-y-3 pt-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-ink">
                      {posMode === "sell" ? "Selling Cart" : "Receive Batch"} ({cart.length} items)
                    </span>
                    <span className="font-mono font-bold text-sm text-ink">
                      {formatINR(cartTotal)}
                    </span>
                  </div>

                  <div className="divide-y divide-rule border border-rule rounded-xl overflow-hidden">
                    {cart.map((line) => (
                      <div
                        key={line.product.id}
                        className="px-3 py-2.5 bg-paper flex items-center justify-between gap-2 text-xs"
                      >
                        <div className="min-w-0">
                          <p className="font-medium text-ink truncate">
                            {line.product.name}
                            {line.product.sizeLabel ? ` (${line.product.sizeLabel})` : ""}
                          </p>
                          <p className="text-[10px] font-mono text-ink-muted">
                            {formatINR(line.unitPrice)} / {line.product.baseUnit} · Stock: {line.product.stock}
                          </p>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() =>
                              setCart((prev) =>
                                prev
                                  .map((l) =>
                                    l.product.id === line.product.id
                                      ? { ...l, quantity: Math.max(0, l.quantity - 1) }
                                      : l
                                  )
                                  .filter((l) => l.quantity > 0)
                              )
                            }
                            className="p-1 rounded-md border border-rule bg-paper-elevated"
                          >
                            <Minus className="w-3 h-3" />
                          </button>
                          <span className="font-mono font-semibold w-6 text-center">{line.quantity}</span>
                          <button
                            type="button"
                            onClick={() => addProductToCart(line.product)}
                            className="p-1 rounded-md border border-rule bg-paper-elevated"
                          >
                            <Plus className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setCart((prev) => prev.filter((l) => l.product.id !== line.product.id))
                            }
                            className="p-1 text-ink-muted hover:text-crimson"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>

                  {posMode === "sell" && (
                    <div className="grid grid-cols-3 gap-1.5">
                      {(
                        [
                          { id: "cash", label: "Cash" },
                          { id: "upi", label: "Online / UPI" },
                          { id: "credit", label: "Udhaar" },
                        ] as const
                      ).map((pm) => (
                        <button
                          key={pm.id}
                          type="button"
                          onClick={() => setPayMethod(pm.id)}
                          className={`py-2 rounded-xl text-xs font-medium border ${
                            payMethod === pm.id
                              ? "bg-ink text-paper border-ink"
                              : "bg-paper text-ink-secondary border-rule"
                          }`}
                        >
                          {pm.label}
                        </button>
                      ))}
                    </div>
                  )}

                  {posMode === "sell" && payMethod === "credit" && (
                    <select
                      value={selectedCustomerId}
                      onChange={(e) => setSelectedCustomerId(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl bg-paper border border-rule text-xs text-ink"
                    >
                      <option value="">Select Khata Customer...</option>
                      {customers.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name} (Due {formatINR(c.outstandingBalance)})
                        </option>
                      ))}
                    </select>
                  )}

                  <button
                    type="button"
                    disabled={checkingOut}
                    onClick={handleConfirmPosAction}
                    className={`w-full py-3 px-4 rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-1.5 ${
                      posMode === "sell" ? "bg-ink text-paper" : "bg-sage text-white"
                    }`}
                  >
                    {checkingOut ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Check className="w-4 h-4" />
                    )}
                    {posMode === "sell"
                      ? `Confirm & Sell (${formatINR(cartTotal)})`
                      : `Confirm & Receive All (${cart.length} items)`}
                  </button>
                </div>
              )}
            </>
          ) : (
            <>
              <input
                ref={fileRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                capture="environment"
                onChange={handleFileChange}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                disabled={scanning}
                className="w-full py-6 px-4 rounded-xl border-2 border-dashed border-rule-strong hover:border-vermilion/60 bg-paper-subtle/60 flex flex-col items-center justify-center gap-2 transition-colors"
              >
                {scanning ? (
                  <>
                    <Loader2 className="w-6 h-6 text-vermilion animate-spin" />
                    <span className="text-xs font-medium text-ink">
                      Reading invoice items with Gemini Vision...
                    </span>
                  </>
                ) : (
                  <>
                    <Upload className="w-6 h-6 text-vermilion" />
                    <span className="text-xs font-semibold text-ink">
                      Snap or Upload Supplier Bill Photo
                    </span>
                    <span className="text-[11px] text-ink-muted">
                      Extracts items, quantities, and purchase prices into inventory
                    </span>
                  </>
                )}
              </button>

              {scanError && (
                <p className="text-xs text-crimson bg-crimson-soft border border-crimson/25 rounded-lg px-3 py-2">
                  {scanError}
                </p>
              )}

              {items.length > 0 && (
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-ink">
                      Extracted {items.length} Items {supplierName ? `· ${supplierName}` : ""}
                    </span>
                  </div>
                  <div className="divide-y divide-rule border border-rule rounded-xl overflow-hidden">
                    {items.map((it, idx) => (
                      <div key={idx} className="px-3 py-2 bg-paper flex items-center justify-between gap-2 text-xs">
                        <div className="min-w-0">
                          <p className="font-medium text-ink truncate">
                            {it.matched_product_name || it.spoken_name}
                          </p>
                          <p className="text-[10px] text-ink-muted">
                            {it.matched_product_id ? "Matched in catalog" : "Will add as new item"} ·{" "}
                            {it.quantity} {it.unit} @ {formatINR(it.unit_cost)}
                          </p>
                        </div>
                        <span className="font-mono font-semibold text-ink shrink-0">
                          {formatINR(it.line_total)}
                        </span>
                      </div>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={handleReceiveAll}
                    disabled={receiving}
                    className="w-full py-2.5 px-4 rounded-xl bg-sage text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 hover:opacity-90"
                  >
                    {receiving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
                    Confirm &amp; Receive All into Stock
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
