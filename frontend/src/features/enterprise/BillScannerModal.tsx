"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { prepareZXingModule, readBarcodes, type ReaderOptions } from "zxing-wasm/reader";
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
  Focus,
} from "lucide-react";
import {
  lookupBarcodeRemote,
  posCheckoutRemote,
  posReceiveRemote,
  scanSupplierBillRemote,
  type ScannedBillItem,
} from "@/lib/api";
import { formatINR } from "@/lib/format";
import { triggerHaptic } from "@/lib/applePhysics";
import { AppleButton, AppleSheetModal } from "@/components/ui/LedgerPrimitives";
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

const ALL_POS_FORMATS: NonNullable<ReaderOptions["formats"]> = [
  "EAN-13",
  "EAN-8",
  "UPC-A",
  "UPC-E",
  "Code128",
  "Code39",
  "ITF",
  "QRCode",
];

// Checksum-enforced formats safe for single-line (minLineCount: 1) macro recovery
const RETAIL_CHECKSUM_FORMATS: NonNullable<ReaderOptions["formats"]> = [
  "EAN-13",
  "EAN-8",
  "UPC-A",
  "UPC-E",
  "Code128",
  "QRCode",
];

/**
 * Normalizes contrast via 3%-97% luminance stretch and applies a 1D horizontal
 * unsharp mask so tightly packed, slightly blurred bars separate cleanly.
 */
function enhanceBarcodeStrip(imageData: ImageData): void {
  const { data, width, height } = imageData;
  const total = width * height;
  if (total === 0) return;

  const luma = new Uint8Array(total);
  const hist = new Uint32Array(256);

  for (let i = 0, p = 0; i < total; i += 1, p += 4) {
    const y = (77 * data[p] + 150 * data[p + 1] + 29 * data[p + 2]) >> 8;
    luma[i] = y;
    hist[y] += 1;
  }

  const lowTarget = Math.floor(total * 0.03);
  const highTarget = Math.floor(total * 0.97);
  let acc = 0;
  let low = 0;
  let high = 255;
  for (let v = 0; v < 256; v += 1) {
    acc += hist[v];
    if (acc >= lowTarget) {
      low = v;
      break;
    }
  }
  acc = 0;
  for (let v = 0; v < 256; v += 1) {
    acc += hist[v];
    if (acc >= highTarget) {
      high = v;
      break;
    }
  }
  const span = Math.max(24, high - low);
  const scale = 255 / span;

  for (let i = 0; i < total; i += 1) {
    const s = (luma[i] - low) * scale;
    luma[i] = s <= 0 ? 0 : s >= 255 ? 255 : s | 0;
  }

  // Step 2 pixels when upscaled so narrow 2-3px bars sharpen without ringing
  const step = width >= 720 ? 2 : 1;
  for (let row = 0; row < height; row += 1) {
    const rowOff = row * width;
    for (let col = 0; col < width; col += 1) {
      const idx = rowOff + col;
      const c = luma[idx];
      const l = luma[rowOff + (col >= step ? col - step : 0)];
      const r = luma[rowOff + (col + step < width ? col + step : width - 1)];
      const sharp = Math.round(2.5 * c - 0.75 * l - 0.75 * r);
      const val = sharp <= 0 ? 0 : sharp >= 255 ? 255 : sharp;
      const p = idx * 4;
      data[p] = val;
      data[p + 1] = val;
      data[p + 2] = val;
      data[p + 3] = 255;
    }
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
  const [zoomLevel, setZoomLevel] = useState<number>(1);
  const [hwZoomSupported, setHwZoomSupported] = useState(false);
  const [focusRing, setFocusRing] = useState<{ xPct: number; yPct: number } | null>(null);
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
  const lastDecodeAtRef = useRef<number>(0);
  const zoomRef = useRef<number>(1);
  const zoomCapsRef = useRef<{ min: number; max: number; hwSupported: boolean }>({
    min: 1,
    max: 3,
    hwSupported: false,
  });
  const focusBusyRef = useRef<boolean>(false);
  const focusRingTimerRef = useRef<number | null>(null);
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
    if (focusRingTimerRef.current) {
      window.clearTimeout(focusRingTimerRef.current);
      focusRingTimerRef.current = null;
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
    setHwZoomSupported(false);
    setZoomLevel(1);
    zoomRef.current = 1;
    zoomCapsRef.current = { min: 1, max: 3, hwSupported: false };
    setFocusRing(null);
    setCameraActive(false);
    lastScanRef.current = { code: "", at: 0 };
  }, []);

  useEffect(() => {
    if (!open) {
      stopCamera();
      setStatusNote(null);
    } else if (tab === "pos") {
      prepareZXingModule({ fireImmediately: true }).catch(() => {});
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

  const applyCameraZoom = useCallback(async (nextZoom: number) => {
    const caps = zoomCapsRef.current;
    const clamped = caps.hwSupported
      ? Math.min(caps.max, Math.max(caps.min, nextZoom))
      : nextZoom;
    setZoomLevel(clamped);
    zoomRef.current = clamped;
    const track = streamRef.current?.getVideoTracks()?.[0];
    if (track && caps.hwSupported) {
      try {
        await track.applyConstraints({
          advanced: [{ zoom: clamped } as unknown as MediaTrackConstraintSet],
        });
      } catch {
        // fallback to software ROI zoom seamlessly
      }
    }
  }, []);

  const triggerCameraFocus = useCallback(async (normPoint?: { x: number; y: number }) => {
    const track = streamRef.current?.getVideoTracks()?.[0];
    if (!track || focusBusyRef.current) return;
    const caps = track.getCapabilities?.() as
      | { focusMode?: string[]; pointsOfInterest?: unknown }
      | undefined;
    if (!caps?.focusMode?.length) return;
    focusBusyRef.current = true;
    try {
      if (caps.focusMode.includes("single-shot")) {
        try {
          const singleShot: Record<string, unknown> = { focusMode: "single-shot" };
          if (normPoint) singleShot.pointsOfInterest = [normPoint];
          await track.applyConstraints({
            advanced: [singleShot as unknown as MediaTrackConstraintSet],
          });
        } catch {
          await track.applyConstraints({
            advanced: [{ focusMode: "single-shot" } as unknown as MediaTrackConstraintSet],
          });
        }
        await new Promise((r) => setTimeout(r, 320));
      }
      if (caps.focusMode.includes("continuous")) {
        await track.applyConstraints({
          advanced: [{ focusMode: "continuous" } as unknown as MediaTrackConstraintSet],
        });
      }
    } catch {
      // ignore unsupported focus constraints
    } finally {
      focusBusyRef.current = false;
    }
  }, []);

  const handleViewfinderTap = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const nx = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
    const ny = Math.min(1, Math.max(0, (e.clientY - rect.top) / rect.height));
    setFocusRing({ xPct: nx * 100, yPct: ny * 100 });
    if (focusRingTimerRef.current) window.clearTimeout(focusRingTimerRef.current);
    focusRingTimerRef.current = window.setTimeout(() => setFocusRing(null), 850);
    void triggerCameraFocus({ x: nx, y: ny });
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

      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: "environment" },
            width: { ideal: 2560, min: 1280 },
            height: { ideal: 1440, min: 720 },
            advanced: [{ focusMode: "continuous" } as unknown as MediaTrackConstraintSet],
          },
          audio: false,
        });
      } catch {
        stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: "environment" },
            width: { ideal: 1920 },
            height: { ideal: 1080 },
          },
          audio: false,
        });
      }
      streamRef.current = stream;
      videoRef.current.srcObject = stream;
      await videoRef.current.play();

      const track = stream.getVideoTracks()[0];
      const caps = track?.getCapabilities?.() as
        | {
            torch?: boolean;
            focusMode?: string[];
            zoom?: { min: number; max: number; step?: number };
          }
        | undefined;
      setTorchSupported(Boolean(caps?.torch));

      if (caps?.focusMode?.includes("continuous")) {
        try {
          await track.applyConstraints({
            advanced: [{ focusMode: "continuous" } as unknown as MediaTrackConstraintSet],
          });
        } catch {
          // ignore
        }
      }

      // Auto-engage gentle 1.8x hardware macro zoom on phone rear cameras so small barcodes
      // stay comfortably outside the lens minimum focus distance while filling the reticle.
      if (caps?.zoom && caps.zoom.max >= 1.5) {
        const defaultZoom = caps.zoom.max >= 2 ? 1.8 : Math.min(caps.zoom.max, 1.5);
        zoomCapsRef.current = {
          min: caps.zoom.min ?? 1,
          max: caps.zoom.max,
          hwSupported: true,
        };
        setHwZoomSupported(true);
        await applyCameraZoom(defaultZoom);
      } else {
        zoomCapsRef.current = { min: 1, max: 3, hwSupported: false };
        setHwZoomSupported(false);
        setZoomLevel(1);
        zoomRef.current = 1;
      }

      lastDecodeAtRef.current = Date.now();
      let lastRefocusKickAt = Date.now();

      // Continuous subtle scanning pulse so shopkeeper hears scanner is active
      pulseTimerRef.current = window.setInterval(() => {
        playScanningPulse(soundMuted);
      }, 1250);

      // Multi-stage ZXing-C++ WASM scanner tuned for both full barcodes and tiny blurred lines
      const canvas = document.createElement("canvas");
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      const macroCanvas = document.createElement("canvas");
      const macroCtx = macroCanvas.getContext("2d", { willReadFrequently: true });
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
        const swZoom = !zoomCapsRef.current.hwSupported ? zoomRef.current : 1;

        try {
          const mode = frameTick % 4;
          if ((mode === 1 || mode === 2) && macroCtx) {
            // Tight macro strip upscaled + 1D horizontally sharpened to separate 3+ close lines
            const cropW = Math.max(120, Math.round((vw * 0.48) / swZoom));
            const cropH = Math.max(80, Math.round((vh * 0.28) / swZoom));
            const sx = Math.round((vw - cropW) / 2);
            const sy = Math.round((vh - cropH) / 2);
            const targetW = Math.min(1080, Math.max(760, Math.round(cropW * 1.85)));
            const targetH = Math.round((cropH / cropW) * targetW);
            if (macroCanvas.width !== targetW || macroCanvas.height !== targetH) {
              macroCanvas.width = targetW;
              macroCanvas.height = targetH;
            }
            macroCtx.imageSmoothingEnabled = true;
            macroCtx.imageSmoothingQuality = "high";
            macroCtx.filter = "none";
            macroCtx.drawImage(vid, sx, sy, cropW, cropH, 0, 0, targetW, targetH);
            const imgData = macroCtx.getImageData(0, 0, targetW, targetH);
            enhanceBarcodeStrip(imgData);

            const results = await readBarcodes(imgData, {
              formats: RETAIL_CHECKSUM_FORMATS,
              tryHarder: true,
              tryRotate: true,
              tryInvert: true,
              tryDownscale: false,
              binarizer: mode === 1 ? "GlobalHistogram" : "LocalAverage",
              minLineCount: 1,
              maxNumberOfSymbols: 1,
            });
            const hit = results.find((r) => r.isValid && r.text);
            if (hit) {
              lastDecodeAtRef.current = Date.now();
              handleBarcodeDetected(hit.text, true);
              return;
            }
          } else if (ctx) {
            // Full native resolution ROI (normal + anti-glare pass)
            const wFrac = mode === 0 ? 0.84 : 0.72;
            const hFrac = mode === 0 ? 0.62 : 0.48;
            const cropW = Math.max(160, Math.round((vw * wFrac) / swZoom));
            const cropH = Math.max(120, Math.round((vh * hFrac) / swZoom));
            const sx = Math.round((vw - cropW) / 2);
            const sy = Math.round((vh - cropH) / 2);
            const targetW = Math.min(1440, cropW);
            const targetH = Math.round((cropH / cropW) * targetW);
            if (canvas.width !== targetW || canvas.height !== targetH) {
              canvas.width = targetW;
              canvas.height = targetH;
            }
            ctx.filter = mode === 3 ? "contrast(1.8) brightness(1.04) grayscale(1)" : "none";
            ctx.drawImage(vid, sx, sy, cropW, cropH, 0, 0, targetW, targetH);
            const imgData = ctx.getImageData(0, 0, targetW, targetH);

            const results = await readBarcodes(imgData, {
              formats: ALL_POS_FORMATS,
              tryHarder: true,
              tryRotate: true,
              tryInvert: true,
              tryDownscale: true,
              binarizer: "LocalAverage",
              minLineCount: 2,
              maxNumberOfSymbols: 1,
            });
            const hit = results.find((r) => r.isValid && r.text);
            if (hit) {
              lastDecodeAtRef.current = Date.now();
              handleBarcodeDetected(hit.text, true);
              return;
            }
          }

          // Auto-kick phone lens autofocus if 3.2s elapse without a lock
          const now = Date.now();
          if (now - lastDecodeAtRef.current > 3200 && now - lastRefocusKickAt > 3600) {
            lastRefocusKickAt = now;
            void triggerCameraFocus({ x: 0.5, y: 0.5 });
          }
        } catch {
          // ignore transient frame error
        } finally {
          busy = false;
        }
      }, 55);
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

  const cartTotal = cart.reduce((acc, l) => acc + l.quantity * l.unitPrice, 0);

  return (
    <AppleSheetModal
      open={open}
      onClose={() => {
        stopCamera();
        onClose();
      }}
      variant="adaptive"
      maxWidthClass="sm:max-w-xl"
      ariaLabel="POS Barcode & AI Bill Scanner"
    >
      {/* Header */}
      <div className="px-4 sm:px-5 py-3.5 border-b border-rule/80 flex items-center justify-between shrink-0">
        <div className="flex items-center gap-2">
          <Sparkles className="w-4 h-4 text-vermilion" />
          <h2 className="type-title-3 text-ink">POS Barcode &amp; AI Bill Scanner</h2>
        </div>
        <div className="flex items-center gap-1">
          <AppleButton
            variant="ghost"
            size="icon"
            hitPadding
            onClick={() => {
              triggerHaptic("selection");
              setSoundMuted((m) => !m);
            }}
            title={soundMuted ? "Unmute POS sound effects" : "Mute POS sound effects"}
            aria-label={soundMuted ? "Unmute POS sound effects" : "Mute POS sound effects"}
          >
            {soundMuted ? <VolumeX className="w-4 h-4 text-crimson" /> : <Volume2 className="w-4 h-4 text-sage" />}
          </AppleButton>
          <AppleButton
            variant="ghost"
            size="icon"
            hitPadding
            onClick={() => {
              stopCamera();
              onClose();
            }}
            aria-label="Close scanner"
          >
            <X className="w-4 h-4" />
          </AppleButton>
        </div>
      </div>

      {/* Top Tabs */}
      <div className="px-4 sm:px-5 flex gap-3 border-b border-rule/80 bg-paper-subtle/60 shrink-0">
        <button
          type="button"
          onClick={() => {
            triggerHaptic("selection");
            setTab("pos");
          }}
          className={`px-2 py-2.5 text-xs font-medium border-b-2 apple-pressable apple-focus-ring transition-colors ${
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
            triggerHaptic("selection");
            stopCamera();
            setTab("invoice");
          }}
          className={`px-2 py-2.5 text-xs font-medium border-b-2 apple-pressable apple-focus-ring transition-colors ${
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
      <div className="p-4 sm:p-5 space-y-4">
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

              {/* Camera Preview with Kinetic Lock-On Reticle, Macro Zoom & Tap-to-Focus */}
              {cameraActive && (
                <div
                  onClick={handleViewfinderTap}
                  className="relative rounded-2xl overflow-hidden border border-rule-strong bg-black cursor-crosshair select-none"
                >
                  <video
                    ref={videoRef}
                    style={
                      !hwZoomSupported && zoomLevel > 1
                        ? { transform: `scale(${zoomLevel})` }
                        : undefined
                    }
                    className="w-full h-56 sm:h-60 object-cover transition-transform duration-200"
                    muted
                    playsInline
                  />

                  {/* Subtle dark vignette around target zone */}
                  <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-black/35 via-transparent to-black/45" />

                  {/* Tap-to-Focus Precision Aperture Indicator */}
                  {focusRing && (
                    <div
                      style={{ left: `${focusRing.xPct}%`, top: `${focusRing.yPct}%` }}
                      className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 flex items-center justify-center"
                    >
                      <span className="w-10 h-10 rounded-full border border-white/90 animate-cue-iris-lock" />
                      <span className="absolute w-1.5 h-1.5 rounded-full bg-white shadow-[0_0_8px_rgba(255,255,255,0.9)]" />
                    </div>
                  )}

                  {/* Precision Optical Caliper Reticle (Stops immediately on barcode lock) */}
                  <div
                    className={`pointer-events-none absolute inset-6 sm:inset-x-14 sm:inset-y-7 transition-all duration-300 ease-out ${
                      scanLockedLabel ? "scale-[0.94]" : "animate-cue-reticle"
                    }`}
                  >
                    <span
                      className={`absolute top-0 left-0 w-4 h-4 border-t-[1.5px] border-l-[1.5px] rounded-tl-md transition-colors duration-200 ${
                        scanLockedLabel ? "border-emerald-400" : "border-white/85"
                      }`}
                    />
                    <span
                      className={`absolute top-0 right-0 w-4 h-4 border-t-[1.5px] border-r-[1.5px] rounded-tr-md transition-colors duration-200 ${
                        scanLockedLabel ? "border-emerald-400" : "border-white/85"
                      }`}
                    />
                    <span
                      className={`absolute bottom-0 left-0 w-4 h-4 border-b-[1.5px] border-l-[1.5px] rounded-bl-md transition-colors duration-200 ${
                        scanLockedLabel ? "border-emerald-400" : "border-white/85"
                      }`}
                    />
                    <span
                      className={`absolute bottom-0 right-0 w-4 h-4 border-b-[1.5px] border-r-[1.5px] rounded-br-md transition-colors duration-200 ${
                        scanLockedLabel ? "border-emerald-400" : "border-white/85"
                      }`}
                    />

                    {/* Side Caliper Alignment Notches */}
                    <span
                      className={`absolute left-0 top-1/2 -translate-y-1/2 w-1.5 h-[1px] transition-colors duration-200 ${
                        scanLockedLabel ? "bg-emerald-400" : "bg-white/60"
                      }`}
                    />
                    <span
                      className={`absolute right-0 top-1/2 -translate-y-1/2 w-1.5 h-[1px] transition-colors duration-200 ${
                        scanLockedLabel ? "bg-emerald-400" : "bg-white/60"
                      }`}
                    />

                    {/* Optical Thread + Gliding Photon Bead & Harmonic Bar Ticks — STOPS on lock */}
                    {!scanLockedLabel && (
                      <div className="absolute inset-x-3 top-1/2 -translate-y-1/2 flex items-center justify-center">
                        {/* Crystal-thin 1px alignment thread (never obscures thin barcode lines) */}
                        <div className="w-full h-[1px] bg-gradient-to-r from-transparent via-white/35 to-transparent" />

                        {/* Travelling luminous photon aperture (symmetrical comet for bidirectional glide) */}
                        <div className="absolute top-1/2 -translate-y-1/2 w-14 h-[2px] animate-cue-photon">
                          <div className="w-full h-full rounded-full bg-gradient-to-r from-transparent via-vermilion to-transparent shadow-[0_0_10px_rgba(232,93,58,0.8)]" />
                          <span className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-1.5 h-1.5 rounded-full bg-white shadow-[0_0_8px_#fff]" />
                        </div>

                        {/* Subtle harmonic micro-bars sampling in center */}
                        <div className="absolute flex items-center gap-[5px]">
                          {[0, 1, 2, 3, 4, 5, 6].map((idx) => (
                            <span
                              key={idx}
                              style={{ animationDelay: `${idx * 110}ms` }}
                              className={`w-[1px] rounded-full bg-white/80 animate-cue-bar-harmonic ${
                                idx % 2 === 0 ? "h-2.5" : "h-3.5"
                              }`}
                            />
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Clean Radial Iris Lock & Frosted Glass Confirmation Pill */}
                    {scanLockedLabel && (
                      <div className="absolute inset-0 flex items-center justify-center">
                        <div className="absolute inset-x-6 inset-y-4 rounded-xl border border-emerald-400/80 animate-cue-iris-lock" />
                        <div className="relative px-3.5 py-1.5 rounded-full bg-black/75 backdrop-blur-md border border-emerald-400/45 text-white text-xs font-medium shadow-xl inline-flex items-center gap-2">
                          <span className="w-4 h-4 rounded-full bg-emerald-500 text-white inline-flex items-center justify-center">
                            <Check className="w-2.5 h-2.5 stroke-[3]" />
                          </span>
                          <span className="tracking-tight">{scanLockedLabel}</span>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Top-Left Macro Zoom Pills (lets lens stay back in crisp focus for tiny barcodes) */}
                  <div
                    onClick={(e) => e.stopPropagation()}
                    className="absolute top-2.5 left-2.5 flex items-center gap-1 bg-black/60 backdrop-blur-sm border border-white/15 rounded-full p-0.5"
                  >
                    {[1, 1.8, 2.8].map((z) => {
                      const active = Math.abs(zoomLevel - z) < 0.25;
                      return (
                        <button
                          key={z}
                          type="button"
                          onClick={() => void applyCameraZoom(z)}
                          className={`px-2 py-0.5 rounded-full text-[10px] font-mono font-medium transition-colors ${
                            active
                              ? "bg-vermilion text-white"
                              : "text-white/80 hover:text-white"
                          }`}
                          title={z === 1 ? "Standard 1x" : `Macro ${z}x for tiny barcodes`}
                        >
                          {z === 1 ? "1x" : `${z}x`}
                        </button>
                      );
                    })}
                  </div>

                  {/* Top-Right Refocus & Torch Controls */}
                  <div
                    onClick={(e) => e.stopPropagation()}
                    className="absolute top-2.5 right-2.5 flex items-center gap-1.5"
                  >
                    <button
                      type="button"
                      onClick={() => void triggerCameraFocus({ x: 0.5, y: 0.5 })}
                      className="p-2 rounded-full border bg-black/60 text-white border-white/20 hover:bg-black/80"
                      title="Refocus center"
                    >
                      <Focus className="w-4 h-4" />
                    </button>
                    {torchSupported && (
                      <button
                        type="button"
                        onClick={toggleTorch}
                        className={`p-2 rounded-full border ${
                          torchOn
                            ? "bg-ochre text-white border-ochre"
                            : "bg-black/60 text-white border-white/20"
                        }`}
                        title="Toggle Flashlight"
                      >
                        <Flashlight className="w-4 h-4" />
                      </button>
                    )}
                  </div>

                  <span
                    className={`pointer-events-none absolute bottom-2 left-3 text-[10px] font-mono px-2.5 py-0.5 rounded-full backdrop-blur-sm ${
                      scanLockedLabel
                        ? "bg-emerald-500/90 text-white"
                        : "bg-black/60 text-white/90"
                    }`}
                  >
                    {scanLockedLabel
                      ? "Captured — Scan next item"
                      : "Hold back slightly + use 1.8x/2.8x or tap to focus"}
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
                    className="w-full py-2.5 px-4 rounded-[0.75rem] bg-sage text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 hover:opacity-90 apple-pressable apple-focus-ring"
                  >
                    {receiving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
                    Confirm &amp; Receive All into Stock
                  </button>
                </div>
              )}
            </>
          )}
      </div>
    </AppleSheetModal>
  );
}
