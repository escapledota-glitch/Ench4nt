'use client';

import { useState, useEffect } from 'react';

// ----------------------------------------------------------------------
// Сайт анх нээгдэхэд гарах интро (4–5 сек):
//  • Зураг ачаалагдмагц (app/drama/layout.jsx доторх жижиг скрипт <html data-ks="go"> тавина)
//    2 талаас үүл нээгдэж, зураг аажмаар ойртоно, доор нь ачааллын зурвас дүүрнэ
//  • Тэр мөчөөс 4 сек (сайт ачаалагдсан бол) – 5 сек (дээд тал нь) дараа алга болно
//  • Нэг удаа нээхэд (browser session) нэг л удаа. Дарвал алгасна.
// Хөдөлгөөн бүхэлдээ CSS (зөвхөн transform/opacity) — сул утсан дээр ч жигд.
// ----------------------------------------------------------------------

export const SPLASH_KEY = 'kino444-intro';
const MIN_MS = 4000;
const MAX_MS = 5000;

// Үүлс (интро зурагнаас таслав): [зураг, left %, top %, өргөн (нэгж), толин, эргэлт°]
const PUFFS_L = [
  ['puff-a', 34, -6, 66, 0, -8],
  ['puff-b', 44, 34, 50, 1, 14],
  ['puff-a', 30, 66, 64, 1, 172],
];
const PUFFS_R = [
  ['puff-b', -14, 2, 52, 0, 10],
  ['puff-a', -28, 34, 64, 1, 186],
  ['puff-b', -8, 72, 52, 0, -16],
];

// Зураг: утсан дээр 155vw өргөн (голын "444 KINO" томоор), хэвтээ дэлгэцэнд бүтэн бүрхэнэ.
// Төвлөрүүлэлт: absolute + сөрөг margin (aspect-ratio/flex шаардлагагүй — хуучин хөтөч дээр ч зөв)
const CSS = `
#kino-splash{position:fixed;top:0;left:0;right:0;bottom:0;z-index:3000;background:#0b0a09;overflow:hidden;
  cursor:pointer;-webkit-tap-highlight-color:transparent;animation:ksFailsafe .6s ease 9s forwards}
#kino-splash.ks-out{animation:ksOut .6s ease forwards}
#kino-splash img{max-width:none}
#kino-splash .ks-bg{position:absolute;top:-10%;left:-10%;width:120%;height:120%;object-fit:cover;opacity:.85}
#kino-splash .ks-art{position:absolute;left:50%;top:50%;width:155vw;height:87.2vw;margin-left:-77.5vw;margin-top:-43.6vw;
  -webkit-mask-image:linear-gradient(transparent,#000 14%,#000 86%,transparent);mask-image:linear-gradient(transparent,#000 14%,#000 86%,transparent)}
@media (min-aspect-ratio: 6/5){
  #kino-splash .ks-art{width:100vw;height:56.3vw;margin-left:-50vw;margin-top:-28.15vw;-webkit-mask-image:none;mask-image:none}
}
@media (min-aspect-ratio: 6/5) and (max-aspect-ratio: 16/9){
  #kino-splash .ks-art{width:177.7vh;height:100vh;margin-left:-88.85vh;margin-top:-50vh}
}
#kino-splash .ks-zoom{position:absolute;top:0;left:0;width:100%;height:100%;transform:scale(1.12);will-change:transform}
#kino-splash .ks-zoom img{display:block;width:100%;height:100%}
#kino-splash .ks-dim{position:absolute;top:0;left:0;width:100%;height:100%;background:#000;opacity:.45}
#kino-splash .ks-track{position:absolute;left:34%;width:32%;top:83.9%;height:.8%;min-height:4px;border-radius:9px;
  background:rgba(12,9,8,.92);border:1px solid rgba(214,160,118,.45);box-shadow:0 0 0 3px rgba(12,9,8,.5);overflow:hidden}
#kino-splash .ks-fill{height:100%;width:100%;border-radius:9px;background:linear-gradient(90deg,#a8653f,#e9b98f 70%,#fff1de);
  transform:scaleX(0);transform-origin:0 50%;transition:transform .3s ease}
#kino-splash .ks-cloud{position:absolute;top:0;bottom:0;width:74%;will-change:transform}
#kino-splash .ks-l{left:-4%}
#kino-splash .ks-r{right:-4%}
#kino-splash .ks-fog{position:absolute;top:-4%;bottom:-4%;left:0;right:0;background:#241b17 url(/kino/fog-r.webp) center/cover no-repeat;
  -webkit-mask-image:linear-gradient(270deg,#000 72%,transparent);mask-image:linear-gradient(270deg,#000 72%,transparent)}
#kino-splash .ks-l .ks-fog{transform:scaleX(-1)}
#kino-splash .ks-puff{position:absolute;height:auto;pointer-events:none;width:calc(var(--w) * 1vmax)}
@media (max-aspect-ratio: 1/1){#kino-splash .ks-puff{width:calc(var(--w) * 1.5vw)}}
#kino-splash .ks-skip{position:absolute;right:16px;bottom:calc(16px + env(safe-area-inset-bottom,0px));font:600 12px/1 system-ui,sans-serif;
  letter-spacing:2px;color:rgba(246,226,205,.55);text-transform:uppercase;opacity:0}

/* Зураг ачаалагдмагц эхэлнэ */
html[data-ks=go] #kino-splash .ks-l{animation:ksLeft 2s cubic-bezier(.65,0,.25,1) .25s forwards}
html[data-ks=go] #kino-splash .ks-r{animation:ksRight 2s cubic-bezier(.65,0,.25,1) .25s forwards}
html[data-ks=go] #kino-splash .ks-zoom{animation:ksZoom 4.6s cubic-bezier(.2,.7,.2,1) forwards}
html[data-ks=go] #kino-splash .ks-dim{animation:ksDim 2.2s ease .3s forwards}
html[data-ks=go] #kino-splash .ks-fill{animation:ksLoad 4s cubic-bezier(.3,.6,.4,1) .2s forwards}
html[data-ks=go] #kino-splash .ks-skip{animation:ksFade .6s ease 1.2s forwards}
#kino-splash .ks-fill.ks-full{animation:none;transform:scaleX(1)}

@keyframes ksLeft{70%{opacity:1}to{transform:translate3d(-135%,0,0);opacity:0}}
@keyframes ksRight{70%{opacity:1}to{transform:translate3d(135%,0,0);opacity:0}}
@keyframes ksZoom{to{transform:scale(1)}}
@keyframes ksDim{to{opacity:0}}
@keyframes ksLoad{0%{transform:scaleX(0)}60%{transform:scaleX(.72)}100%{transform:scaleX(.92)}}
@keyframes ksFade{to{opacity:1}}
@keyframes ksOut{to{opacity:0;visibility:hidden}}
@keyframes ksFailsafe{to{opacity:0;visibility:hidden;pointer-events:none}}
@media (prefers-reduced-motion: reduce){
  html[data-ks=go] #kino-splash .ks-l,html[data-ks=go] #kino-splash .ks-r{animation-duration:.01s;animation-delay:0s}
  html[data-ks=go] #kino-splash .ks-zoom{animation:none;transform:none}
}
`;

function Clouds({ side, puffs }) {
  return (
    <div className={`ks-cloud ks-${side}`} aria-hidden="true">
      <div className="ks-fog" />
      {puffs.map(([img, x, y, w, flip, rot], i) => (
        <img
          key={i}
          className="ks-puff"
          src={`/kino/${img}.webp`}
          alt=""
          style={{
            left: `${x}%`,
            top: `${y}%`,
            '--w': w,
            transform: `rotate(${rot}deg)${flip ? ' scaleX(-1)' : ''}`,
          }}
        />
      ))}
    </div>
  );
}

export function KinoSplash() {
  const [state, setState] = useState('show'); // show → out → gone

  useEffect(() => {
    let seen = false;
    try {
      seen = window.sessionStorage.getItem(SPLASH_KEY) === '1';
    } catch {
      // ignore
    }
    if (seen) {
      setState('gone');
      return undefined;
    }

    let done = false;
    let timer;
    const finish = () => {
      if (done) return;
      done = true;
      try {
        window.sessionStorage.setItem(SPLASH_KEY, '1');
      } catch {
        // ignore
      }
      document.querySelector('#kino-splash .ks-fill')?.classList.add('ks-full');
      timer = setTimeout(() => {
        setState('out');
        timer = setTimeout(() => setState('gone'), 600);
      }, 300);
    };
    const tick = () => {
      const go = window.__ksGo;
      if (!go) return; // зураг хараахан гараагүй (2.5 сек дотор заавал гарна)
      const t = Date.now() - go;
      if (t >= MAX_MS || (t >= MIN_MS && document.readyState === 'complete')) finish();
    };
    const poll = setInterval(tick, 100);
    const el = document.getElementById('kino-splash');
    el?.addEventListener('click', finish);
    return () => {
      clearInterval(poll);
      clearTimeout(timer);
      el?.removeEventListener('click', finish);
    };
  }, []);

  useEffect(() => {
    if (state === 'gone') {
      document.getElementById('kino-splash-hide')?.remove();
      document.documentElement.removeAttribute('data-ks');
    }
  }, [state]);

  if (state === 'gone') return null;

  return (
    <div id="kino-splash" className={state === 'out' ? 'ks-out' : undefined} role="presentation">
      <style>{CSS}</style>
      <img className="ks-bg" src="/kino/splash-blur.jpg" alt="" aria-hidden="true" />
      <div className="ks-art">
        <div className="ks-zoom">
          <picture>
            <source srcSet="/kino/splash.webp" type="image/webp" />
            <img src="/kino/splash.jpg" alt="444 KINO" fetchPriority="high" />
          </picture>
          <div className="ks-dim" />
        </div>
        <div className="ks-track">
          <div className="ks-fill" />
        </div>
      </div>
      <Clouds side="l" puffs={PUFFS_L} />
      <Clouds side="r" puffs={PUFFS_R} />
      <div className="ks-skip">Алгасах ›</div>
    </div>
  );
}
