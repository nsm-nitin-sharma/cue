"use client";

import React, { useRef, useState } from "react";
import { Camera, QrCode, Upload, Check, X, Loader2, Sparkles, Plus, ShoppingBag } from "lucide-react";
import { scanSupplierBillRemote, type ScannedBillItem } from "@/lib/api";
import { formatINR } from "@/lib/format";
import { useCueWorkspace } from "@/store/CueWorkspaceContext";
import type { Product } from "@/types/cue";

export function BillScannerModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const { products, isLiveBackend, submitCommand, addManualProduct } = useCueWorkspace();
  const [tab, setTab] = useState<"invoice" | "barcode">("invoice");
  const [scanning, setScanning] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);
  const [supplierName, setSupplierName] = useState<string | null>(null);
  const [items, setItems] = useState<ScannedBillItem[]>([]);
  const [receiving, setReceiving] = useState(false);
  const [barcodeInput, setBarcodeInput] = useState("");
  const [matchedBarcodeProd, setMatchedBarcodeProd] = useState<Product | null>(null);
  const [cameraActive, setCameraActive] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  if (!open) return null;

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
      onClose();
    } finally {
      setReceiving(false);
    }
  };

  const lookupBarcode = (codeRaw: string) => {
    const code = codeRaw.trim().toLowerCase();
    if (!code) {
      setMatchedBarcodeProd(null);
      return;
    }
    const found =
      products.find(
        (p) =>
          p.skuCode.toLowerCase() === code ||
          p.aliases.some((a) => a.toLowerCase() === code) ||
          p.name.toLowerCase().includes(code)
      ) || null;
    setMatchedBarcodeProd(found);
  };

  const startCameraBarcode = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
      setCameraActive(true);
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      const win = window as unknown as {
        BarcodeDetector?: new (opts: { formats: string[] }) => {
          detect: (src: HTMLVideoElement) => Promise<{ rawValue: string }[]>;
        };
      };
      if (win.BarcodeDetector && videoRef.current) {
        const detector = new win.BarcodeDetector({
          formats: ["ean_13", "ean_8", "upc_a", "code_128", "qr_code"],
        });
        const tick = async () => {
          if (!videoRef.current || !videoRef.current.srcObject) return;
          try {
            const detected = await detector.detect(videoRef.current);
            if (detected.length > 0 && detected[0].rawValue) {
              const code = detected[0].rawValue;
              setBarcodeInput(code);
              lookupBarcode(code);
              stream.getTracks().forEach((t) => t.stop());
              setCameraActive(false);
              return;
            }
          } catch {
            // ignore frame detection error
          }
          requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      }
    } catch {
      setScanError("Camera access unavailable. Type or scan with a USB barcode gun below.");
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-ink/40 backdrop-blur-sm p-4">
      <div className="w-full max-w-lg bg-paper-elevated border border-rule-strong rounded-2xl shadow-dock overflow-hidden">
        <div className="px-5 py-3.5 border-b border-rule flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-vermilion" />
            <h2 className="text-sm font-semibold text-ink">AI Bill & Barcode Scanner</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-ink-muted hover:text-ink hover:bg-paper-subtle"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-5 pt-3 flex gap-2 border-b border-rule bg-paper-subtle">
          <button
            type="button"
            onClick={() => setTab("invoice")}
            className={`px-3 py-2 text-xs font-medium border-b-2 transition-colors ${
              tab === "invoice"
                ? "border-vermilion text-ink"
                : "border-transparent text-ink-muted hover:text-ink"
            }`}
          >
            <span className="inline-flex items-center gap-1.5">
              <Camera className="w-3.5 h-3.5" />
              Supplier Bill OCR (Gemini Vision)
            </span>
          </button>
          <button
            type="button"
            onClick={() => setTab("barcode")}
            className={`px-3 py-2 text-xs font-medium border-b-2 transition-colors ${
              tab === "barcode"
                ? "border-vermilion text-ink"
                : "border-transparent text-ink-muted hover:text-ink"
            }`}
          >
            <span className="inline-flex items-center gap-1.5">
              <QrCode className="w-3.5 h-3.5" />
              Barcode Quick-Ring
            </span>
          </button>
        </div>

        <div className="p-5 space-y-4 max-h-[70vh] overflow-y-auto">
          {tab === "invoice" ? (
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
                    Confirm & Receive All into Stock
                  </button>
                </div>
              )}
            </>
          ) : (
            <div className="space-y-3">
              <div className="flex gap-2">
                <input
                  type="text"
                  value={barcodeInput}
                  onChange={(e) => {
                    setBarcodeInput(e.target.value);
                    lookupBarcode(e.target.value);
                  }}
                  placeholder="Scan with USB scanner or type SKU / barcode..."
                  className="flex-1 px-3 py-2 rounded-lg bg-paper border border-rule text-xs text-ink focus:outline-none focus:border-vermilion"
                />
                <button
                  type="button"
                  onClick={startCameraBarcode}
                  className="px-3 py-2 rounded-lg bg-ink text-paper text-xs font-medium inline-flex items-center gap-1.5"
                >
                  <Camera className="w-3.5 h-3.5" />
                  Camera
                </button>
              </div>

              {cameraActive && (
                <video
                  ref={videoRef}
                  className="w-full h-44 object-cover rounded-xl border border-rule bg-black"
                  muted
                  playsInline
                />
              )}

              {matchedBarcodeProd ? (
                <div className="p-3.5 rounded-xl bg-paper border border-sage/30 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-sm font-semibold text-ink">{matchedBarcodeProd.name}</p>
                      <p className="text-[11px] font-mono text-ink-muted">
                        Stock: {matchedBarcodeProd.stock} {matchedBarcodeProd.baseUnit} · MRP{" "}
                        {formatINR(matchedBarcodeProd.sellingPrice)}
                      </p>
                    </div>
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        submitCommand(`1 ${matchedBarcodeProd.baseUnit} ${matchedBarcodeProd.name} bik gayi`);
                        onClose();
                      }}
                      className="flex-1 py-2 px-3 rounded-lg bg-ink text-paper text-xs font-medium inline-flex items-center justify-center gap-1"
                    >
                      <ShoppingBag className="w-3.5 h-3.5" />
                      Quick Sell 1
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        submitCommand(`10 ${matchedBarcodeProd.baseUnit} ${matchedBarcodeProd.name} aayi hai`);
                        onClose();
                      }}
                      className="flex-1 py-2 px-3 rounded-lg bg-sage text-white text-xs font-medium inline-flex items-center justify-center gap-1"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Receive +10
                    </button>
                  </div>
                </div>
              ) : barcodeInput.trim() ? (
                <p className="text-xs text-ink-muted">No catalog item matched &ldquo;{barcodeInput}&rdquo;.</p>
              ) : null}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
