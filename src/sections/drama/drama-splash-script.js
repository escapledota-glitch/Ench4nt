// Серверийн layout-д шууд оруулна ("use client" файлаас тогтмол экспортлох боломжгүй)

// <html data-ks="go"> — зураг ачаалагдсан (эсвэл 2.5 сек болсон) мөч. layout.jsx-д HTML задлах үед ажиллана.
export const SPLASH_GO_SCRIPT =
  "(function(){var h=document.documentElement,d=document.getElementById('kino-splash');if(!d)return;" +
  "var i=d.querySelector('.ks-zoom img'),done=0;function go(){if(done)return;done=1;window.__ksGo=Date.now();h.setAttribute('data-ks','go')}" +
  "if(!i||(i.complete&&i.naturalWidth))go();else{i.addEventListener('load',go);i.addEventListener('error',go);setTimeout(go,2500)}})()";
