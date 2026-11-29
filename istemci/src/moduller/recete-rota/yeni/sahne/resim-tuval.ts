import { MEDYA_SINIRI } from '../sartnameler/kurallar.ts';
import { StudyoHatasi } from './kurallar.ts';
import {
  ciktiBoyutu, cizgiKalinligi, donukBoyut, donusMatrisi, ikiNoktaKutusu, mozaikHucresi, okKanatlari, yaziBoyu, type Aci, type Dikdortgen, type Isaret,
} from './resim.ts';

// Talimat resmi düzenleyicisinin tuval işleri (3846 dilim 2): resmi açma, döndürüp kırparak çizme, işaretler, mozaik ve dosyaya çevirme.
// Ekrandaki önizleme ile adıma eklenen kopya aynı işlevle çizilir; yalnız önizlemede kırpma çerçevesi vardır.

export interface AcikResim { kaynak: CanvasImageSource; en: number; boy: number }
// Tuval CSS okuyamaz: renk ve yazı tipi düzenleyicinin tasarım değişkenlerinden (sahne.css .tc-rs) okunur, kodda değer yazılmaz.
export interface Gorunus { isaret: string; zemin: string; perde: string; yazi: string }

const YEDEK_RENK = 'rgb(128, 128, 128)';

export function gorunusOku(oge: Element): Gorunus {
  let stil: CSSStyleDeclaration | null = null;
  try { stil = getComputedStyle(oge); } catch { /* tarayıcı dışı */ }
  const oku = (ad: string, yedek: string) => stil?.getPropertyValue(ad).trim() || yedek;
  return { isaret: oku('--tc-rs-isaret', YEDEK_RENK), zemin: oku('--tc-rs-zemin', YEDEK_RENK), perde: oku('--tc-rs-perde', YEDEK_RENK), yazi: oku('--tc-rs-yazi', 'sans-serif') };
}

export function resimAc(blob: Blob): Promise<AcikResim> {
  return new Promise((coz, reddet) => {
    const adres = URL.createObjectURL(blob);
    const r = new Image();
    r.onload = () => { URL.revokeObjectURL(adres); coz({ kaynak: r, en: r.naturalWidth, boy: r.naturalHeight }); };
    r.onerror = () => { URL.revokeObjectURL(adres); reddet(new StudyoHatasi('Resim açılamadı; PNG, JPEG ya da WebP seçin.')); };
    r.src = adres;
  });
}

// Mozaik: bölge hücre boyuna küçültülüp yumuşatmasız büyütülür; asıl ayrıntı kopyada kalmaz.
function mozaikUygula(c: CanvasRenderingContext2D, tuval: HTMLCanvasElement, k: Dikdortgen, alan: Dikdortgen, olcek: number, hucre: number): void {
  const x = Math.max(0, Math.floor((k.x - alan.x) * olcek));
  const y = Math.max(0, Math.floor((k.y - alan.y) * olcek));
  const en = Math.min(tuval.width - x, Math.ceil(k.en * olcek));
  const boy = Math.min(tuval.height - y, Math.ceil(k.boy * olcek));
  if (en <= 0 || boy <= 0) return;
  const h = Math.max(2, Math.round(hucre * olcek));
  const kucuk = document.createElement('canvas');
  kucuk.width = Math.max(1, Math.ceil(en / h));
  kucuk.height = Math.max(1, Math.ceil(boy / h));
  const kc = kucuk.getContext('2d');
  if (!kc) return;
  kc.drawImage(tuval, x, y, en, boy, 0, 0, kucuk.width, kucuk.height);
  c.save();
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.imageSmoothingEnabled = false;
  c.drawImage(kucuk, 0, 0, kucuk.width, kucuk.height, x, y, en, boy);
  c.restore();
}

function isaretCiz(c: CanvasRenderingContext2D, i: Isaret, kalin: number, yazi: number, g: Gorunus): void {
  if (i.tur === 'ok') {
    const [a, b] = okKanatlari(i.bas, i.son, kalin * 5);
    c.beginPath(); c.moveTo(i.bas.x, i.bas.y); c.lineTo(i.son.x, i.son.y);
    c.moveTo(a.x, a.y); c.lineTo(i.son.x, i.son.y); c.lineTo(b.x, b.y); c.stroke();
  } else if (i.tur === 'daire') {
    // Yatay ya da dikey sürüklenen daire çizgiye dönmesin: dar kenar geniş kenara eşitlenir.
    const k = ikiNoktaKutusu(i.bas, i.son);
    const en = k.en < kalin * 3 ? k.boy : k.en;
    const boy = k.boy < kalin * 3 ? k.en : k.boy;
    c.beginPath(); c.ellipse(k.x + k.en / 2, k.y + k.boy / 2, en / 2, boy / 2, 0, 0, Math.PI * 2); c.stroke();
  } else if (i.tur === 'kutu') {
    const k = ikiNoktaKutusu(i.bas, i.son);
    c.strokeRect(k.x, k.y, k.en, k.boy);
  } else if (i.tur === 'numara') {
    c.beginPath(); c.arc(i.yer.x, i.yer.y, yazi * 0.8, 0, Math.PI * 2); c.fill();
    c.fillStyle = g.zemin; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText(String(i.no), i.yer.x, i.yer.y);
    c.fillStyle = g.isaret;
  } else if (i.tur === 'yazi') {
    // Zemin renginde kontur: yazı açık ve koyu resimde de okunur.
    c.textAlign = 'start'; c.textBaseline = 'top';
    c.lineWidth = kalin * 1.5; c.strokeStyle = g.zemin; c.strokeText(i.metin, i.yer.x, i.yer.y);
    c.fillText(i.metin, i.yer.x, i.yer.y);
    c.lineWidth = kalin; c.strokeStyle = g.isaret;
  }
}

// Ok, daire, kutu, numara ve yazı (mozaik hariç) geçerli dönüşümle çizilir; kalınlık ve yazı boyu resmin boyutuna göre.
// Video kopyası da aynı işlevle her karede çizilir (3846 dilim 3).
export function isaretleriCiz(c: CanvasRenderingContext2D, isaretler: readonly Isaret[], boyut: { en: number; boy: number }, g: Gorunus): void {
  const kalin = cizgiKalinligi(boyut.en, boyut.boy);
  const yazi = yaziBoyu(boyut.en, boyut.boy);
  c.lineWidth = kalin; c.lineCap = 'round'; c.lineJoin = 'round';
  c.strokeStyle = g.isaret; c.fillStyle = g.isaret;
  c.font = `600 ${String(yazi)}px ${g.yazi}`;
  for (const i of isaretler) if (i.tur !== 'mozaik') isaretCiz(c, i, kalin, yazi, g);
}

// alan: döndürülmüş resimde çizilecek bölge (kırpma ya da tamamı). taslak: henüz bırakılmamış sürükleme. kirpCercevesi: yalnız önizlemede.
export function resmiCiz(
  tuval: HTMLCanvasElement, r: AcikResim, aci: Aci, alan: Dikdortgen, isaretler: readonly Isaret[], g: Gorunus, kirpCercevesi: Dikdortgen | null = null,
): void {
  const { en, boy, olcek } = ciktiBoyutu(alan);
  tuval.width = en;
  tuval.height = boy;
  const c = tuval.getContext('2d');
  if (!c) return;
  const tam = donukBoyut(r.en, r.boy, aci);
  const yerlestir = () => { c.setTransform(olcek, 0, 0, olcek, -alan.x * olcek, -alan.y * olcek); };
  yerlestir();
  c.transform(...donusMatrisi(aci, r.en, r.boy));
  c.drawImage(r.kaynak, 0, 0);
  // Gizleme önce: üstteki ok ve yazı mozaikle bozulmaz.
  for (const i of isaretler) if (i.tur === 'mozaik') mozaikUygula(c, tuval, ikiNoktaKutusu(i.bas, i.son), alan, olcek, mozaikHucresi(tam.en, tam.boy));
  yerlestir();
  isaretleriCiz(c, isaretler, tam, g);
  if (kirpCercevesi !== null) {
    const k = kirpCercevesi;
    const kalin = cizgiKalinligi(tam.en, tam.boy);
    c.save();
    c.globalAlpha = 0.55; c.fillStyle = g.perde;
    c.beginPath(); c.rect(alan.x, alan.y, alan.en, alan.boy); c.rect(k.x, k.y, k.en, k.boy); c.fill('evenodd');
    c.globalAlpha = 1; c.setLineDash([kalin * 3, kalin * 2]); c.strokeStyle = g.zemin; c.strokeRect(k.x, k.y, k.en, k.boy);
    c.restore();
  }
}

function blobAl(tuval: HTMLCanvasElement, tur: string, kalite?: number): Promise<Blob | null> {
  return new Promise((coz) => { tuval.toBlob(coz, tur, kalite); });
}

// Kopya PNG'dir; fotoğraf PNG'de resim sınırını geçerse JPEG olur (talimat resmi en çok 10 MB).
export async function tuvaldenDosya(tuval: HTMLCanvasElement): Promise<{ blob: Blob; uzanti: 'png' | 'jpg' }> {
  const png = await blobAl(tuval, 'image/png');
  if (png && png.size <= MEDYA_SINIRI.resimBayt) return { blob: png, uzanti: 'png' };
  const jpg = await blobAl(tuval, 'image/jpeg', 0.9);
  if (jpg && jpg.size <= MEDYA_SINIRI.resimBayt) return { blob: jpg, uzanti: 'jpg' };
  throw new StudyoHatasi('Düzenlenen resim 10 MB sınırını geçiyor; daha küçük bir bölge kırpın.');
}
