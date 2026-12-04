'use client';

import { useState, useEffect } from 'react';

// ----------------------------------------------------------------------
// Сайт анх нээгдэхэд гарах интро (3–5 сек):
//  • 2 талаас үүл нээгдэж зураг харагдана, зураг аажмаар ойртоно
//  • Доор нь ачааллын зурвас — сайт бүрэн ачаалагдаж, 3 сек өнгөрмөгц алга болно (дээд тал нь 5 сек)
//  • Нэг удаа нээхэд (browser session) нэг л удаа. Дарвал алгасна.
// Үүлний хөдөлгөөн бүхэлдээ CSS — JavaScript ачаалагдахаас өмнө ч ажиллана.
// ----------------------------------------------------------------------

export const SPLASH_KEY = 'kino444-intro';
const MIN_MS = 3000;
const MAX_MS = 5000;

// Үүлс (интро зурагнаас таслав): [зураг, left %, top %, өргөн vmax, толин эсэх]
const PUFFS_L = [
  ['puff-a', 30, -8, 70, 0, -8],
  ['puff-b', 52, 18, 44, 1, 14],
  ['puff-a', 40, 40, 60, 1, 172],
  ['puff-b', 26, 62, 56, 0, -20],
  ['puff-a', 50, 80, 66, 0, 6],
];
const PUFFS_R = [
  ['puff-b', -16, -6, 48, 0, 10],
  ['puff-a', -30, 14, 62, 1, 186],
  ['puff-b', -4, 44, 42, 1, -16],
  ['puff-a', -24, 60, 70, 0, 12],
  ['puff-b', -10, 84, 50, 0, 168],
];

const CSS = `
#kino-splash{position:fixed;top:0;left:0;right:0;bottom:0;z-index:3000;background:#0b0a09;overflow:hidden;
  display:flex;align-items:center;justify-content:center;cursor:pointer;-webkit-tap-highlight-color:transparent;
  animation:ksFailsafe .6s ease 8s forwards}
#kino-splash.ks-out{animation:ksOut .7s ease forwards}
#kino-splash .ks-bg{position:absolute;top:-10%;left:-10%;width:120%;height:120%;object-fit:cover;filter:saturate(1.1);opacity:.9}
#kino-splash .ks-art{position:relative;width:155vw;flex-shrink:0;aspect-ratio:1672/941;
  animation:ksZoom 4.5s cubic-bezier(.2,.7,.2,1) both;
  -webkit-mask-image:linear-gradient(transparent,#000 14%,#000 86%,transparent);mask-image:linear-gradient(transparent,#000 14%,#000 86%,transparent)}
@media (min-aspect-ratio: 6/5){#kino-splash .ks-art{width:max(100vw,177.7vh);-webkit-mask-image:none;mask-image:none}}
#kino-splash .ks-art img{display:block;width:100%;height:100%}
#kino-splash .ks-track{position:absolute;left:34%;width:32%;top:83.9%;height:max(4px,.8%);border-radius:9px;
  background:rgba(12,9,8,.92);border:1px solid rgba(214,160,118,.45);box-shadow:0 0 0 3px rgba(12,9,8,.5);overflow:hidden}
#kino-splash .ks-fill{height:100%;width:0;border-radius:9px;background:linear-gradient(90deg,#a8653f,#e9b98f 70%,#fff1de);
  box-shadow:0 0 10px rgba(255,214,170,.8);animation:ksLoad 3s cubic-bezier(.3,.6,.4,1) .3s forwards;transition:width .35s ease}
#kino-splash .ks-cloud{position:absolute;top:0;bottom:0;width:74%;will-change:transform,opacity}
#kino-splash .ks-l{left:-4%;animation:ksLeft 2.2s cubic-bezier(.65,0,.25,1) .45s forwards}
#kino-splash .ks-r{right:-4%;animation:ksRight 2.2s cubic-bezier(.65,0,.25,1) .45s forwards}
#kino-splash .ks-fog{position:absolute;top:-4%;bottom:-4%;left:0;right:0;background:#241b17 url(/kino/fog-r.webp) center/cover no-repeat}
#kino-splash .ks-l .ks-fog{transform:scaleX(-1);-webkit-mask-image:linear-gradient(270deg,#000 72%,transparent);mask-image:linear-gradient(270deg,#000 72%,transparent)}
#kino-splash .ks-r .ks-fog{-webkit-mask-image:linear-gradient(270deg,#000 72%,transparent);mask-image:linear-gradient(270deg,#000 72%,transparent)}
#kino-splash .ks-puff{position:absolute;height:auto;pointer-events:none;width:calc(var(--w) * 1vmax)}
@media (max-aspect-ratio: 1/1){#kino-splash .ks-puff{width:calc(var(--w) * 1.5vw)}}
#kino-splash .ks-l .ks-puff{animation:ksDriftL 2.2s cubic-bezier(.65,0,.25,1) .45s forwards}
#kino-splash .ks-r .ks-puff{animation:ksDriftR 2.2s cubic-bezier(.65,0,.25,1) .45s forwards}
@keyframes ksDriftL{to{translate:-25% 0}}
@keyframes ksDriftR{to{translate:25% 0}}
#kino-splash .ks-skip{position:absolute;right:16px;bottom:calc(16px + env(safe-area-inset-bottom,0px));font:600 12px/1 system-ui,sans-serif;
  letter-spacing:2px;color:rgba(246,226,205,.55);text-transform:uppercase;opacity:0;animation:ksFade .6s ease 1.5s forwards}
@keyframes ksLeft{to{transform:translateX(-105%);opacity:.0}}
@keyframes ksRight{to{transform:translateX(105%);opacity:.0}}
@keyframes ksZoom{from{transform:scale(1.14);filter:brightness(.55)}to{transform:scale(1);filter:brightness(1)}}
@keyframes ksLoad{0%{width:0}60%{width:70%}100%{width:90%}}
@keyframes ksFade{to{opacity:1}}
@keyframes ksOut{to{opacity:0;visibility:hidden;transform:scale(1.04)}}
@keyframes ksFailsafe{to{opacity:0;visibility:hidden;pointer-events:none}}
@media (prefers-reduced-motion: reduce){
  #kino-splash .ks-cloud{animation-duration:.01s;animation-delay:0s}
  #kino-splash .ks-art{animation:none}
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
          style={{ left: `${x}%`, top: `${y}%`, '--w': w, transform: `rotate(${rot}deg)${flip ? ' scaleX(-1)' : ''}` }}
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

    // Хуудас нээгдсэн цагаас тооцно (JS ачаалагдах хүртэлх хугацааг оруулна)
    const started = performance.timeOrigin ? Date.now() - performance.now() : Date.now();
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
      const fill = document.querySelector('#kino-splash .ks-fill');
      if (fill) {
        fill.style.animation = 'none';
        fill.style.width = '100%';
      }
      timer = setTimeout(() => {
        setState('out');
        timer = setTimeout(() => setState('gone'), 700);
      }, 350);
    };
    const tryFinish = () => {
      const elapsed = Date.now() - started;
      if (elapsed >= MAX_MS || (elapsed >= MIN_MS && document.readyState === 'complete')) finish();
    };
    const poll = setInterval(tryFinish, 150);
    const skip = () => finish();
    const el = document.getElementById('kino-splash');
    el?.addEventListener('click', skip);
    return () => {
      clearInterval(poll);
      clearTimeout(timer);
      el?.removeEventListener('click', skip);
    };
  }, []);

  // Нэг удаа харсан бол юу ч гаргахгүй
  useEffect(() => {
    if (state === 'gone') document.getElementById('kino-splash-hide')?.remove();
  }, [state]);

  if (state === 'gone') return null;

  return (
    <div id="kino-splash" className={state === 'out' ? 'ks-out' : ''} role="presentation">
      <style>{CSS}</style>
      <img className="ks-bg" src="/kino/splash-blur.jpg" alt="" aria-hidden="true" />
      <div className="ks-art">
        <picture>
          <source srcSet="/kino/splash.webp" type="image/webp" />
          <img src="/kino/splash.jpg" alt="444 KINO" fetchPriority="high" decoding="async" />
        </picture>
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
