"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  CameraIcon,
  FlashlightIcon,
  FlashlightOffIcon,
  FlipHorizontalIcon,
  ImageIcon,
  KeyboardIcon,
  Loader2Icon,
  RefreshCwIcon,
  ScanBarcodeIcon,
  XIcon,
} from "lucide-react";
import { cn } from "cn";
import { parseCode } from "@/lib/barcode/codes";
import { loadDetector, type Detector } from "@/lib/barcode/detector";
import { UPLOAD_ACCEPT } from "@/lib/images/config";
import { addHref, newItemsHref } from "@/lib/areas/links";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

// 摄像头现在是什么情况
type Stage =
  | "starting" // 正在打开
  | "camera" // 开着，正在看
  | "unsupported" // 这个浏览器或者访问方式下用不了（调摄像头要有 HTTPS）
  | "denied" // 没给权限
  | "failed"; // 别的原因没打开

interface BarcodeScannerProps {
  // 在哪个盒子里扫码。扫到了带着它进表单，表单知道新藏品放进哪儿；返回也回这个盒子
  box: { id: string; name: string };
  // 从表单过来时已经拍好的照片，扫到了也带着走
  photoIds: string[];
}

// 摄像头没开着时那句说明
const HINTS: Record<Exclude<Stage, "camera" | "starting">, string> = {
  unsupported: "这里用不了摄像头。可以拍一张条形码的照片，或者把号码输进去。",
  denied: "没有拿到摄像头的权限。在浏览器的设置里允许它访问摄像头，再刷新一次；也可以先拍一张条形码的照片。",
  failed: "摄像头没有打开。可以再试一次，或者拍一张条形码的照片。",
};

/** 认出来时响一声。浏览器不让响就算了，不影响使用。 */
function beep() {
  try {
    const AudioContextClass = window.AudioContext;
    const context = new AudioContextClass();
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.connect(gain).connect(context.destination);
    oscillator.frequency.value = 880;
    gain.gain.setValueAtTime(0.08, context.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, context.currentTime + 0.15);
    oscillator.start();
    oscillator.stop(context.currentTime + 0.16);
    oscillator.addEventListener("ended", () => void context.close());
  } catch {
    // 响不出来就算了
  }
}

/** 把摄像头关掉。 */
function releaseCamera(stream: MediaStream | null) {
  stream?.getTracks().forEach((track) => track.stop());
}

/**
 * 把一帧画面画到画布上：按给定的大小，转 90 度的倍数。条码横着竖着都能认。
 * 返回画好的画布，画不出来时是 null。
 */
function drawFrame(
  canvas: HTMLCanvasElement,
  source: CanvasImageSource,
  width: number,
  height: number,
  quarters: number,
) {
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) return null;
  const turned = quarters % 2 === 1;
  canvas.width = Math.round(turned ? height : width);
  canvas.height = Math.round(turned ? width : height);
  context.save();
  context.translate(canvas.width / 2, canvas.height / 2);
  context.rotate((quarters * Math.PI) / 2);
  context.drawImage(source, -width / 2, -height / 2, width, height);
  context.restore();
  return canvas;
}

/** 看一眼画布，认出一个校验位对得上的码。没认出来返回 null。 */
async function read(detector: Detector, canvas: HTMLCanvasElement | null): Promise<string | null> {
  if (!canvas) return null;
  try {
    const codes = await detector.detect(canvas);
    return codes.map((code) => parseCode(code.rawValue)).find((parsed) => parsed.valid)?.code ?? null;
  } catch {
    // 这一帧没看成，下一帧再看
    return null;
  }
}

/**
 * 扫条形码。开着摄像头一帧一帧地看，连着两帧读到同一个码才认，然后带着它进表单。
 * 拿不到摄像头时，可以拍一张条形码的照片来认，或者把号码输进去。
 */
export function BarcodeScanner({ box, photoIds }: BarcodeScannerProps) {
  const router = useRouter();
  const videoRef = useRef<HTMLVideoElement>(null);
  // 看之前先把画面画在这里：缩小、转方向
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  // “从图片里认”用的输入框
  const fileRef = useRef<HTMLInputElement>(null);

  const [stage, setStage] = useState<Stage>("starting");
  const [facing, setFacing] = useState<"environment" | "user">("environment");
  // 每加一就重新打开一次摄像头
  const [attempt, setAttempt] = useState(0);
  const [torch, setTorch] = useState(false);
  const [torchable, setTorchable] = useState(false);
  // 认出来时白光一闪
  const [flash, setFlash] = useState(false);
  const [manual, setManual] = useState(false);
  const [typed, setTyped] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const [reading, setReading] = useState(false);
  // 认出来之后锁住，免得连着跳好几次
  const locked = useRef(false);

  const photos = photoIds.length > 0 ? photoIds.join(",") : undefined;
  const backHref = addHref(box.id, { photos });

  const stopCamera = () => {
    releaseCamera(streamRef.current);
    streamRef.current = null;
  };

  /** 认出来了：震一下、响一声、闪一下，然后带着它进表单。 */
  const found = (code: string) => {
    if (locked.current) return;
    locked.current = true;
    stopCamera();
    navigator.vibrate?.(80);
    beep();
    setFlash(true);
    window.setTimeout(
      () => router.replace(newItemsHref(box.id, { entry: "scan", barcode: code, photos })),
      350,
    );
  };

  // ---------- 摄像头 ----------
  useEffect(() => {
    locked.current = false;
    let cancelled = false;
    let frame = 0;
    let detector: Detector | null = null;
    let lastAt = 0;
    let lastCode = "";
    let streak = 0;
    let busy = false;
    // 隔一帧转 90 度看
    let sideways = false;

    const stop = () => {
      releaseCamera(streamRef.current);
      streamRef.current = null;
    };

    const look = async (video: HTMLVideoElement) => {
      // 画面缩小一点再看，条码照样认得出来，省很多计算
      const scale = Math.min(1, 1280 / video.videoWidth);
      const canvas = canvasRef.current
        ? drawFrame(
            canvasRef.current,
            video,
            video.videoWidth * scale,
            video.videoHeight * scale,
            sideways ? 1 : 0,
          )
        : null;
      sideways = !sideways;
      const code = await read(detector!, canvas);
      busy = false;
      if (cancelled || !code) {
        lastCode = "";
        streak = 0;
        return;
      }
      // 连着两帧读到同一个才认，免得看错一位
      if (code === lastCode) streak += 1;
      else {
        lastCode = code;
        streak = 1;
      }
      if (streak >= 2) found(code);
    };

    const tick = (now: number) => {
      if (cancelled) return;
      frame = requestAnimationFrame(tick);
      const video = videoRef.current;
      // 一秒钟看八次左右就够了，看太快费电
      if (!detector || busy || !video || video.readyState < 2 || now - lastAt < 120) return;
      lastAt = now;
      busy = true;
      void look(video);
    };

    const start = async () => {
      stop();
      // 调摄像头只能是 HTTPS（或者本机），而且要浏览器支持
      if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
        setStage("unsupported");
        return;
      }
      setStage("starting");
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: {
            facingMode: { ideal: facing },
            width: { ideal: 1920 },
            height: { ideal: 1080 },
          },
        });
        if (cancelled) {
          releaseCamera(stream);
          return;
        }
        streamRef.current = stream;
        const track = stream.getVideoTracks()[0];
        const capabilities = track.getCapabilities?.() as { torch?: boolean } | undefined;
        setTorchable(Boolean(capabilities?.torch));
        setTorch(false);

        const video = videoRef.current;
        if (!video) return;
        video.srcObject = stream;
        await video.play().catch(() => {});
        // 解码器先准备好，再开始看
        detector = await loadDetector();
        if (cancelled) return;
        setStage("camera");
        frame = requestAnimationFrame(tick);
      } catch (error) {
        if (cancelled) return;
        stop();
        const refused =
          error instanceof DOMException && ["NotAllowedError", "SecurityError"].includes(error.name);
        setStage(refused ? "denied" : "failed");
      }
    };

    void start();
    // 页面藏起来或者离开时把摄像头关掉
    return () => {
      cancelled = true;
      cancelAnimationFrame(frame);
      stop();
    };
    // found 没有放进依赖：它每次渲染都是新的函数，放进去摄像头会不停地重开
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [facing, attempt]);

  // ---------- 手电筒 ----------
  const toggleTorch = async () => {
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track) return;
    const next = !torch;
    try {
      await track.applyConstraints({
        advanced: [{ torch: next }],
      } as unknown as MediaTrackConstraints);
      setTorch(next);
    } catch {
      setTorchable(false);
    }
  };

  // ---------- 拍一张照片来认 ----------
  const readImage = async (file: File) => {
    setNotice(null);
    setReading(true);
    try {
      const detector = await loadDetector();
      const bitmap = await createImageBitmap(file);
      try {
        // 照片比摄像头的画面看得细一点。四个方向都试一遍
        const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
        for (let quarters = 0; quarters < 4; quarters++) {
          const canvas = canvasRef.current
            ? drawFrame(
                canvasRef.current,
                bitmap,
                bitmap.width * scale,
                bitmap.height * scale,
                quarters,
              )
            : null;
          const code = await read(detector, canvas);
          if (code) {
            found(code);
            return;
          }
        }
      } finally {
        bitmap.close();
      }
      setNotice("这张图里没认出条码。凑近一点，让条码占满画面，再拍一张。");
    } catch {
      setNotice("这张图读不出来，换一张试试。");
    } finally {
      setReading(false);
    }
  };

  const pickImage = (input: HTMLInputElement | null) => {
    const file = input?.files?.[0];
    // 清空，这样连续选同一张也会触发
    if (input) input.value = "";
    if (file) void readImage(file);
  };

  const submitTyped = () => {
    const parsed = parseCode(typed);
    if (!parsed.valid) {
      setNotice("这个号码没读对：位数或者最后一位对不上。核对一下再输，或者回去重扫。");
      return;
    }
    found(parsed.code);
  };

  const cameraOff = stage !== "camera";
  const opening = stage === "starting";

  return (
    <div className="fixed inset-0 z-40 flex flex-col bg-black text-white">
      <video
        ref={videoRef}
        playsInline
        muted
        autoPlay
        // 摄像头没开着的时候不露出上一回的画面
        className={cn(
          "absolute inset-0 size-full object-cover transition-opacity duration-300",
          cameraOff ? "opacity-0" : "opacity-100",
        )}
      />
      <canvas ref={canvasRef} className="hidden" />

      {cameraOff && (
        <div className="absolute inset-0 flex items-center justify-center bg-black">
          {/* 摄像头没开着的时候中间别空着：放一个大大的、淡淡的图标 */}
          {!opening && <ScanBarcodeIcon className="size-28 text-white/15" />}
        </div>
      )}

      {/* 认出来时白光一闪 */}
      <span
        aria-hidden="true"
        className={cn(
          "pointer-events-none absolute inset-0 bg-white transition-opacity duration-150",
          flash ? "opacity-80" : "opacity-0",
        )}
      />

      <div className="relative flex items-center justify-between p-4">
        <Link
          href={backHref}
          aria-label="返回"
          className="flex size-10 items-center justify-center rounded-full bg-black/50 outline-none transition-colors hover:bg-black/70 focus-visible:ring-3 focus-visible:ring-white/60"
        >
          <XIcon className="size-5" />
        </Link>
        <div className="flex flex-col items-center gap-0.5">
          <p className="font-serif text-lg leading-tight tracking-wide">扫码</p>
          <p className="text-xs text-white/70">录到「{box.name}」</p>
        </div>
        <span className="size-10" />
      </div>

      {/* 取景框：把条码放到中间那条带子里 */}
      <div
        aria-hidden="true"
        className={cn(
          "relative aspect-[4/3] w-[min(100%-2rem,28rem)] self-center overflow-hidden rounded-3xl transition-opacity duration-300",
          cameraOff ? "opacity-0" : "opacity-100",
        )}
      >
        <span className="absolute top-0 left-0 size-8 rounded-tl-3xl border-t-4 border-l-4 border-gold" />
        <span className="absolute top-0 right-0 size-8 rounded-tr-3xl border-t-4 border-r-4 border-gold" />
        <span className="absolute bottom-0 left-0 size-8 rounded-bl-3xl border-b-4 border-l-4 border-gold" />
        <span className="absolute bottom-0 right-0 size-8 rounded-br-3xl border-b-4 border-r-4 border-gold" />
        <span className="absolute inset-x-6 top-1/2 h-1/3 -translate-y-1/2 border-y border-white/50 bg-white/10" />
      </div>

      <div className="relative flex-1" />

      <div className="relative flex flex-col gap-4 rounded-t-3xl bg-popover/95 p-5 text-popover-foreground backdrop-blur-md">
        <p className="text-sm leading-relaxed text-muted-foreground">
          {stage === "camera" ? (
            "把条码放进框里：书的封底、唱片的背面。对准了会自己认，不用按。"
          ) : opening ? (
            <span className="inline-flex items-center gap-2">
              <Loader2Icon className="size-4 animate-spin" /> 正在打开摄像头…
            </span>
          ) : (
            <span className="inline-flex items-start gap-2">
              <ScanBarcodeIcon className="mt-0.5 size-4 shrink-0" />
              {HINTS[stage]}
            </span>
          )}
        </p>

        <div className="flex flex-wrap items-center gap-2">
          {/* 手机上点了直接调起摄像头，拍一张来认 */}
          <Button type="button" variant={cameraOff ? "default" : "outline"} asChild className="shrink-0">
            <label className="cursor-pointer">
              <CameraIcon />
              拍一张条形码
              <input
                type="file"
                accept={UPLOAD_ACCEPT}
                capture="environment"
                className="sr-only"
                onChange={(event) => pickImage(event.target)}
              />
            </label>
          </Button>

          <Button
            type="button"
            variant="outline"
            className="shrink-0"
            disabled={reading}
            onClick={() => fileRef.current?.click()}
          >
            {reading ? <Loader2Icon className="animate-spin" /> : <ImageIcon />}
            {reading ? "正在认…" : "从图片里认"}
          </Button>
          <input
            ref={fileRef}
            type="file"
            accept={UPLOAD_ACCEPT}
            className="sr-only"
            onChange={(event) => pickImage(event.target)}
          />

          <Button
            type="button"
            variant="outline"
            className="shrink-0"
            aria-pressed={manual}
            onClick={() => setManual((open) => !open)}
          >
            <KeyboardIcon />
            手输号码
          </Button>

          {stage !== "unsupported" && !opening && (
            <Button
              type="button"
              variant="ghost"
              className="shrink-0"
              onClick={() => setAttempt((value) => value + 1)}
            >
              <RefreshCwIcon />
              再试一次
            </Button>
          )}
        </div>

        {stage === "camera" && (
          <div className="flex gap-2">
            {torchable && (
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label="手电筒"
                aria-pressed={torch}
                onClick={() => void toggleTorch()}
              >
                {torch ? <FlashlightOffIcon /> : <FlashlightIcon />}
              </Button>
            )}
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label="换一个摄像头"
              onClick={() => setFacing((value) => (value === "environment" ? "user" : "environment"))}
            >
              <FlipHorizontalIcon />
            </Button>
          </div>
        )}

        {manual && (
          <form
            className="flex flex-col gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              submitTyped();
            }}
          >
            <label htmlFor="typed-code" className="text-[13px] font-medium">
              条码下面那一串号码
            </label>
            <div className="flex gap-2">
              <Input
                id="typed-code"
                value={typed}
                autoComplete="off"
                placeholder="书的 ISBN 是 13 位或者 10 位，最后一位可能是 X"
                onChange={(event) => setTyped(event.target.value)}
              />
              <Button type="submit" className="shrink-0" disabled={typed.trim() === ""}>
                查一下
              </Button>
            </div>
          </form>
        )}

        {notice && (
          <p role="status" className="text-sm leading-relaxed text-muted-foreground">
            {notice}
          </p>
        )}
      </div>
    </div>
  );
}
