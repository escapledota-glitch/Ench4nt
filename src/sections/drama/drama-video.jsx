'use client';

import { useRef, useEffect, forwardRef } from 'react';

import Box from '@mui/material/Box';

import { DEFAULT_SUB_MASK } from 'src/lib/subtitles';

// ----------------------------------------------------------------------
// <video> + Bunny Stream (HLS .m3u8) дэмжлэг.
// iPhone/Safari HLS-ийг шууд тоглуулна (чанарыг автоматаар сонгоно);
// Chrome, Android, компьютер дээр hls.js ашиглаж, чанар сонгох боломжтой.
// ----------------------------------------------------------------------

export const isHls = (url) => /\.m3u8(\?|$)/i.test(url ?? '');

// Босоо видеонд 1080x1920 → "1080p" (богино талаар нь)
const labelOf = (level) => Math.min(level.width || level.height, level.height || level.width);

/**
 * quality: -1 = автомат, эсвэл сонгосон өндөр (ж: 720)
 * onLevels([{ index, p }])   — боломжит чанарууд (hls.js үед л)
 * onLevelSwitched(p)          — автомат горимд одоо тоглож буй чанар
 */
// Хятад хөтчүүд (QQ/WeChat-ийн X5, UC, Baidu, Quark) видеог өөрийн "native" тоглуулагчаар
// дэлгэцийн хамгийн дээд давхаргад тоглуулдаг — хадмал, товчнууд харагдахгүй болно.
// Эдгээр шинжүүд видеог хуудасны дотор (бусад элементийн доор) тоглуулахыг шаардана.
const INLINE_ATTRS = {
  'webkit-playsinline': 'true',
  'x5-playsinline': 'true',
  'x5-video-player-type': 'h5-page',
  'x5-video-player-fullscreen': 'false',
  'x5-video-orientation': 'portraint',
  't7-video-player-type': 'inline',
};

// Видеог өөрийн тоглуулагчаар "булаадаг" хөтчүүд (Redmi/Xiaomi Mi Browser, Oppo, Vivo, Huawei,
// UC, Quark, QQ, Baidu ...) — хуудсан дээрх хадмалын давхарга харагдахгүй байж болно.
// Ийм үед хөтчийн өөрийн (<track>) хадмалыг асаана.
export const hijacksVideo = () =>
  typeof navigator !== 'undefined' &&
  /MiuiBrowser|XiaoMi\/|Mint Browser|HeyTapBrowser|OppoBrowser|VivoBrowser|HuaweiBrowser|HonorBrowser|UCBrowser|UCWEB|Quark|MQQBrowser|baiduboxapp|baidubrowser|SogouMobileBrowser|2345Browser|LieBaoFast/i.test(
    navigator.userAgent
  );

/**
 * subtitleUrl  — VTT файл (<track> болгоно)
 * nativeSubs   — хөтчийн өөрийн хадмалыг харуулах эсэх (үгүй бол нуугдмал, давхарга зурна)
 * subStyle     — { x, y, width, delay } байрлал, хоцролт
 */
export const KinoVideo = forwardRef(function KinoVideo(
  { src, quality = -1, onLevels, onLevelSwitched, subtitleUrl, nativeSubs = false, subStyle, children, ...other },
  ref
) {
  const trackRef = useRef(null);
  const hlsRef = useRef(null);
  const qualityRef = useRef(quality);
  qualityRef.current = quality;

  useEffect(() => {
    const video = ref?.current;
    if (!video || !src) return undefined;

    onLevels?.([]);

    if (!isHls(src)) {
      video.src = src;
      return undefined;
    }

    let cancelled = false;

    // hls.js-ийг боломжтой бол үргэлж ашиглана (чанар сонгох боломжтой болно).
    // Дэмжихгүй хөтөч (хуучин iPhone) дээр хөтчийн өөрийн HLS тоглуулагч.
    import('hls.js').then(({ default: Hls }) => {
      if (cancelled) return;
      if (!Hls.isSupported()) {
        video.src = src;
        video.dispatchEvent(new Event('kino-ready'));
        return;
      }
      // Хурдан эхлүүлэх: эхний хэсгийг дунд чанараар (≈480–720p) татаж шууд тоглуулаад,
      // хэдхэн секундэд интернэтийн хурдаар 1080p хүртэл өсгөнө.
      const hls = new Hls({
        capLevelToPlayerSize: false,
        startLevel: -1,
        abrEwmaDefaultEstimate: 1_200_000,
        startFragPrefetch: true,
        testBandwidth: false,
        maxBufferLength: 30,
      });
      hlsRef.current = hls;
      hls.loadSource(src);
      hls.attachMedia(video);

      hls.on(Hls.Events.MANIFEST_PARSED, () => {
        const levels = hls.levels
          .map((l, index) => ({ index, p: labelOf(l) }))
          .filter((l) => l.p >= 300) // хэт бага чанарыг нуух
          .sort((a, b) => b.p - a.p);
        onLevels?.(levels);
        applyQuality(hls, qualityRef.current);
        if (other.autoPlay) video.play().catch(() => {});
        video.dispatchEvent(new Event('kino-ready'));
      });
      hls.on(Hls.Events.LEVEL_SWITCHED, (_e, data) => {
        const l = hls.levels[data.level];
        if (l) onLevelSwitched?.(labelOf(l));
      });
      hls.on(Hls.Events.ERROR, (_e, data) => {
        if (!data.fatal) return;
        if (data.type === Hls.ErrorTypes.NETWORK_ERROR) hls.startLoad();
        else if (data.type === Hls.ErrorTypes.MEDIA_ERROR) hls.recoverMediaError();
        else hls.destroy();
      });
    });

    return () => {
      cancelled = true;
      hlsRef.current?.destroy();
      hlsRef.current = null;
      video.removeAttribute('src');
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [src]);

  // Чанар солих
  useEffect(() => {
    if (hlsRef.current) applyQuality(hlsRef.current, quality);
  }, [quality]);

  // <track>-ийн горим + байрлал/хоцролт
  useEffect(() => {
    const el = trackRef.current;
    if (!el) return undefined;
    const delay = Number(subStyle?.delay) || 0;
    const y = Number(subStyle?.y);
    // Хуучин хадмалыг нуух хаалт (HTML) видеоны дээр байдаг тул хөтчийн хадмалыг түүний доор гаргана
    const m = { ...DEFAULT_SUB_MASK, ...(subStyle?.mask || {}) };
    // Хаалт байвал доод талаас ~10%, үгүй бол админы байрлал (y%)
    const fromBottom = m.on ? 10 : Number.isFinite(y) ? Math.max(4, 100 - y) : 10;
    const apply = () => {
      const tt = el.track;
      if (!tt) return;
      tt.mode = nativeSubs ? 'showing' : 'hidden';
      // object-fit: cover үед хөтөч хадмалыг тайрагдсан (дэлгэцээс өргөн) зурагт байрлуулдаг —
      // харагдах хэсгийн өргөнд багтаана
      const v = el.parentElement;
      const ar = v?.videoWidth && v?.videoHeight ? v.videoWidth / v.videoHeight : 0;
      const box = v?.clientWidth && v?.clientHeight ? v.clientWidth / v.clientHeight : 0;
      const visible = ar && box ? Math.min(1, box / ar) : 1;
      const size = Math.round(visible * 92);
      Array.from(tt.cues || []).forEach((c) => {
        if (c.__k444 === undefined) c.__k444 = [c.startTime, c.endTime];
        c.startTime = c.__k444[0] + delay;
        c.endTime = c.__k444[1] + delay;
        try {
          // Мөрөөр байрлуулна (snapToLines) — урт өгүүлбэр хоёр мөр болж багтана
          c.snapToLines = true;
          c.line = -Math.max(1, Math.round(((v?.clientHeight || 700) * fromBottom) / 100 / 23));
          c.position = 50;
          c.size = size;
        } catch {
          // хуучин хөтөч
        }
      });
    };
    apply();
    const v = el.parentElement;
    el.addEventListener('load', apply);
    v?.addEventListener('loadedmetadata', apply);
    window.addEventListener('resize', apply);
    return () => {
      el.removeEventListener('load', apply);
      v?.removeEventListener('loadedmetadata', apply);
      window.removeEventListener('resize', apply);
    };
  }, [subtitleUrl, nativeSubs, subStyle?.delay, subStyle?.y, subStyle?.mask?.on]);

  return (
    <Box component="video" ref={ref} {...INLINE_ATTRS} {...other}>
      {subtitleUrl && (
        <track key={subtitleUrl} ref={trackRef} kind="subtitles" src={subtitleUrl} srcLang="mn" label="Монгол" default />
      )}
      {children}
    </Box>
  );
});

function applyQuality(hls, p) {
  if (!hls.levels?.length) return;
  if (p === -1) {
    hls.currentLevel = -1; // автомат
    return;
  }
  const idx = hls.levels.findIndex((l) => labelOf(l) === p);
  if (idx >= 0) hls.currentLevel = idx;
}
