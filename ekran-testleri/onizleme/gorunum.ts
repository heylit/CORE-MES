import type { Harita } from './adim.ts';

// Tıklanır ön izlemenin iki parçası: her görüntüye eklenen bağlantı betiği ve görüntüleri çerçevede gösteren sayfa.
// Görüntüde uygulama betiği yoktur; tıklama üst sayfaya iletilir, üst sayfa haritadan sonraki görüntüyü açar.

// adim.ts tikAdi ile aynı kural: aria-label ya da metin, boşluklar tekleşir, en çok 80 harf.
export const BAGLANTI = `addEventListener('DOMContentLoaded',()=>{
  for(const [y,l,t] of (window.__kay||[])){const e=document.querySelector(y);if(e){e.scrollLeft=l;e.scrollTop=t;}}
});
addEventListener('click',(o)=>{
  o.preventDefault();
  // Satırın içindeki bağlantıya basılsa da satır geçişi bulunsun: tıklanır bütün atalar, içten dışa.
  const sec='button,a,input,select,textarea,tr,label,[role=button],[role=menuitem],[role=tab],[role=option]';
  const adlar=[];
  for(let e=o.target.closest(sec);e;e=e.parentElement&&e.parentElement.closest(sec)){
    adlar.push((e.getAttribute('aria-label')??e.textContent??'').trim().replace(/\s+/g,' ').slice(0,80));
  }
  if(adlar.length)parent.postMessage({onizlemeTik:adlar},'*');
},true);
`;

export interface GorunumAdimi { ad: string; ipucu: string; masaustu: boolean; telefon: boolean }

const kacis = (s: string): string => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] ?? c);

// Veri JSON olarak gömülür; "</" dizisi betiği erken kapatmasın diye kaçırılır.
const gom = (x: unknown): string => JSON.stringify(x).replace(/</g, '\\u003c');

export function gorunumSayfasi(baslik: string, isaret: string, adimlar: readonly GorunumAdimi[], harita: Harita): string {
  return `<!DOCTYPE html><html lang="tr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="onizleme-kaynak" content="${kacis(isaret)}">
<title>${kacis(baslik)}</title>
<style>
body{margin:0;font:14px/1.4 system-ui,sans-serif;background:#ecebe6;color:#1c1c1a}
header{padding:10px 16px;background:#fff;border-bottom:1px solid #d8d6cf;display:flex;flex-wrap:wrap;gap:8px 16px;align-items:center}
h1{font-size:16px;margin:0}
.not{color:#5c5a52;font-size:12px;flex-basis:100%}
.grp{display:flex;flex-wrap:wrap;gap:6px}
button{font:inherit;border:1px solid #c9c6bc;background:#f6f5f1;border-radius:999px;padding:4px 12px;cursor:pointer}
button[aria-pressed=true]{background:#1c1c1a;color:#fff;border-color:#1c1c1a}
#ipucu{padding:8px 16px;font-size:13px;background:#fff7d6;border-bottom:1px solid #eadf9e;min-height:1.4em}
#sahne{padding:12px;overflow:hidden}
#kap{transform-origin:0 0;box-shadow:0 2px 12px rgba(0,0,0,.15);background:#fff}
iframe{border:0;display:block}
</style></head><body>
<header>
<h1>${kacis(baslik)}</h1>
<div class="grp" id="cihaz"><button data-c="masaustu">Masaüstü 1280</button><button data-c="telefon">Telefon 360</button></div>
<div class="grp" id="adimlar"></div>
<div class="not">Çalışan uygulamadan alınmış görüntüler (ORN- veri; kayıt sunucuya gitmez). Ekrandaki düğmelere basarak ilerleyin. Kaynak: ${kacis(isaret)}</div>
</header>
<div id="ipucu"></div>
<div id="sahne"><div id="kap"><iframe id="ek" title="Uygulama ekranı"></iframe></div></div>
<script>
const ADIMLAR=${gom(adimlar)};
const HARITA=${gom(harita)};
const OLCU={masaustu:[1280,800],telefon:[360,780]};
let cihaz='masaustu',durum=null;
const var_=(a)=>ADIMLAR.find((x)=>x.ad===a&&x[cihaz]);
function ciz(not){
  if(!durum||!var_(durum))durum=(ADIMLAR.find((x)=>x[cihaz])||{}).ad||null;
  const k=document.getElementById('adimlar');k.textContent='';
  for(const a of ADIMLAR.filter((x)=>x[cihaz])){const b=document.createElement('button');b.textContent=a.ad;b.setAttribute('aria-pressed',String(a.ad===durum));b.onclick=()=>{durum=a.ad;ciz();};k.append(b);}
  document.querySelectorAll('#cihaz button').forEach((b)=>b.setAttribute('aria-pressed',String(b.dataset.c===cihaz)));
  const f=document.getElementById('ek');const [w,h]=OLCU[cihaz];f.width=w;f.height=h;
  if(durum)f.src=durum+(cihaz==='telefon'?'-360':'')+'.html';
  document.getElementById('ipucu').textContent=not||((var_(durum)||{}).ipucu)||'';
  olcekle();
}
function olcekle(){const [w,h]=OLCU[cihaz];const s=Math.min(1,(document.getElementById('sahne').clientWidth-24)/w);const k=document.getElementById('kap');k.style.transform='scale('+s+')';k.style.width=w+'px';k.parentElement.style.height=(h*s+24)+'px';}
addEventListener('resize',olcekle);
document.querySelectorAll('#cihaz button').forEach((b)=>b.onclick=()=>{cihaz=b.dataset.c;ciz();});
addEventListener('message',(o)=>{
  const adlar=o.data&&o.data.onizlemeTik;if(!Array.isArray(adlar))return;
  const liste=(HARITA[cihaz]||{})[durum]||[];
  const g=adlar.map((a)=>liste.find((x)=>x.tik===a)).find((x)=>x);
  if(!g){document.getElementById('ipucu').textContent='"'+adlar[0]+'" bu ön izlemede çekilmedi; üstteki adımlardan seçin.';return;}
  durum=g.hedef;ciz();
});
ciz();
</script></body></html>
`;
}
