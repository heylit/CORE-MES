// 4581: kurumun kendi şartname PDF'inden düzenlenebilir şartname metni. Metin tarayıcıda, pdf.js metin katmanından bir kez çıkarılır;
// kullanıcı gözden geçirip kaydeder (sunucuya yalnız kaydedilen metin gider). Her sayfada tekrar eden bant ve alt bilgi, sondaki imza
// alanı atılır (form kendi bandını ve imza alanını basar); firma adları yer tutucuya çevrilir.
export interface MetinParcasi { x: number; y: number; w: number; h: number; s: string }
export interface CikanSartname { baslik: string; dokNo: string; revTarihi: string; revNo: string; bolum: string; firma: string; kisaAd: string; metin: string; atilan: number; atilanSayfa: number }

interface Satir { y: number; h: number; x: number; sag: number; metin: string; sutun: number }

const bosluklu = (a: string, b: string): boolean => /\s$/.test(a) || /^\s/.test(b);
// Aynı satırdaki parçalar soldan sağa; arada gözle görülür boşluk varsa tek boşluk, yoksa bitişik (PDF'te sözcük ortasında bölünen parçalar).
function satirlar(parcalar: MetinParcasi[]): Satir[] {
  const sirali = parcalar.filter((p) => p.s !== '').sort((a, b) => a.y - b.y || a.x - b.x);
  const gruplar: MetinParcasi[][] = [];
  for (const p of sirali) {
    const son = gruplar.at(-1);
    if (son && Math.abs(son[0]!.y - p.y) <= Math.max(2, p.h * 0.35)) son.push(p); else gruplar.push([p]);
  }
  // Satırda geniş boşlukla ayrılan bölümler (bant hücreleri, iki sütunlu imza alanı) ayrı satır sayılır.
  return gruplar.flatMap((g) => {
    g.sort((a, b) => a.x - b.x);
    const bolumler: MetinParcasi[][] = [];
    let sag = -Infinity;
    for (const p of g) {
      const son = bolumler.at(-1);
      if (son && (p.s.trim() === '' || p.x - sag <= p.h * 1.5)) son.push(p); else bolumler.push([p]);
      if (p.s.trim() !== '') sag = Math.max(sag, p.x + p.w);
    }
    return bolumler.map((b) => {
      let metin = '', sg = b[0]!.x;
      for (const p of b) {
        if (metin !== '' && !bosluklu(metin, p.s) && p.x - sg > p.h * 0.18) metin += ' ';
        metin += p.s; sg = Math.max(sg, p.x + p.w);
      }
      return { y: b[0]!.y, h: Math.max(...b.map((p) => p.h)), x: b[0]!.x, sag: sg, metin: metin.replace(/\s+/g, ' ').trim(), sutun: bolumler.length - 1 };
    });
  }).filter((s) => s.metin !== '');
}

const anahtar = (s: string): string => s.replace(/\d+/g, '#').replace(/\s+/g, ' ').trim().toLocaleLowerCase('tr');
const SONU_ACIK = /[^.:;!?)]$/u;
const MADDE = /^(\d{1,3}\s*[-.)]|[a-zçğıöşü]\)|[-•–·*]\s)/u;
const MADDE_BASLIGI = /^\d{1,3}\s*[-.)]\s*\S.{0,78}$/u;
const IMZA = /(imza|kaşe|adına|tedarikçi|satıcı|alıcı|unvan|ünvan|yetkili|tarih)/u;
type BantAlani = 'dokNo' | 'revTarihi' | 'revNo' | 'bolum';
const ALANLAR: [BantAlani, RegExp][] = [
  ['dokNo', /Dok(?:\.|üman)?\s*No\s*:?\s*(.*)$/iu], ['revTarihi', /Revizyon\s+Tarihi\s*:?\s*(.*)$/iu],
  ['revNo', /Revizyon\s+No\s*:?\s*(.*)$/iu], ['bolum', /Bölüm\s*:?\s*(.*)$/iu],
];

/** Sayfaların metin parçalarından şartname alanları ve metni; metin satır başına bir paragraf, madde başlıkları kendi satırında. */
export function sartnameCikar(sayfalar: MetinParcasi[][]): CikanSartname {
  const sonuc: CikanSartname = { baslik: '', dokNo: '', revTarihi: '', revNo: '', bolum: '', firma: '', kisaAd: '', metin: '', atilan: 0, atilanSayfa: 0 };
  const tum = sayfalar.map(satirlar).filter((s) => s.length > 0);
  // Her sayfada (sayı farkı dışında) aynı tekrar eden satırlar başlık bandı ve alt bilgidir.
  const sayim = new Map<string, number>();
  for (const s of tum) for (const k of new Set(s.map((x) => anahtar(x.metin)))) sayim.set(k, (sayim.get(k) ?? 0) + 1);
  const esik = tum.length >= 2 ? Math.max(2, Math.ceil(tum.length * 0.6)) : Infinity;
  const tekrar = (x: Satir) => (sayim.get(anahtar(x.metin)) ?? 0) >= esik;
  // Bandı taşımayan sayfa şartnameden değildir (önüne eklenmiş sipariş emri gibi); atılır.
  const bantSayisi = tum.map((s) => s.filter(tekrar).length), enCok = Math.max(0, ...bantSayisi);
  const ss = tum.filter((_, i) => bantSayisi[i]! * 2 >= enCok);
  sonuc.atilanSayfa = tum.length - ss.length;
  // Bant alanı: etiketle aynı hücrede ya da aynı satırda sağındaki hücrede yazan değer.
  const ilk = ss[0] ?? [];
  for (const x of ilk) {
    if (!tekrar(x) && ss.length >= 2) continue;
    for (const [ad, re] of ALANLAR) {
      const m = re.exec(x.metin);
      if (!m || sonuc[ad]) continue;
      const sag = ilk.filter((o) => o !== x && Math.abs(o.y - x.y) <= 2 && o.x > x.x).sort((a, b) => a.x - b.x)[0];
      sonuc[ad] = (m[1]!.trim() || sag?.metin || '').replace(/^:\s*/, '').trim();
    }
  }
  // Başlık: bandın en büyük yazılı tekrar eden satırı; iki satıra kırılmışsa alt alta aynı boydaki satırlar birleşir.
  const bant = ilk.filter((x) => tekrar(x) && !ALANLAR.some(([, re]) => re.test(x.metin)) && !/^(Sayfa|Gizlilik)/iu.test(x.metin));
  const boy = Math.max(0, ...bant.map((x) => x.h));
  const enBuyuk = bant.filter((x) => x.h === boy).sort((a, b) => a.y - b.y);
  const baslik = enBuyuk.filter((x, i) => i === 0 || (x.y - enBuyuk[i - 1]!.y <= boy * 1.6 && Math.abs(x.x + x.sag - enBuyuk[0]!.x - enBuyuk[0]!.sag) < boy * 20)).map((x) => x.metin).join(' ');
  if (baslik.length > 0 && baslik.length <= 80) sonuc.baslik = baslik;
  const firmaM = ss.flat().map((x) => /(?:Bu doküman,?\s+)(.+?)\s+tarafından/iu.exec(x.metin)).find(Boolean);
  if (firmaM) { sonuc.firma = firmaM[1]!.trim(); sonuc.kisaAd = sonuc.firma.split(/\s+/)[0]!; }

  const govde: (Satir & { sayfa: number })[] = [];
  // "Devamı sonraki sayfada" gibi sayfa sonu notu son sayfada olmadığından tekrar sayılmaz; ayrıca atılır.
  const devamNotu = (x: Satir) => x.metin.length < 40 && /^devam[ıi]\s/iu.test(x.metin);
  ss.forEach((s, i) => { for (const x of s) { if (tekrar(x) || devamNotu(x)) { sonuc.atilan++; continue; } govde.push({ ...x, sayfa: i }); } });
  // Sondaki imza alanı atılır: form kendi imza alanını basar.
  let son = govde.length;
  const imzaSatiri = (x: Satir) => !MADDE.test(x.metin)
    && (x.sutun > 0 || (IMZA.test(x.metin.toLocaleLowerCase('tr')) && x.metin.length < 70 && !/[.;]$/u.test(x.metin)) || (x.metin.length < 45 && !/[.:;]$/u.test(x.metin) && x.metin === x.metin.toLocaleUpperCase('tr')));
  while (son > 0 && imzaSatiri(govde[son - 1]!)) son--;
  if (son < govde.length) sonuc.atilan += govde.length - son;
  const kalan = govde.slice(0, son);

  // Noktalı satır metin genişliğinin belirgin gerisinde bitiyorsa paragraf orada biter.
  const sagKenar = Math.max(0, ...kalan.map((x) => x.sag)), solKenar = Math.min(...kalan.map((x) => x.x));
  const kisa = (x: Satir) => x.sag < solKenar + (sagKenar - solKenar) * 0.7;
  const paragraflar: string[] = [];
  let onceki: (Satir & { sayfa: number }) | null = null;
  for (const x of kalan) {
    const yeni = !onceki || MADDE.test(x.metin) || MADDE_BASLIGI.test(onceki.metin)
      || (onceki.sayfa === x.sayfa ? x.y - onceki.y > Math.max(x.h, onceki.h) * 1.75 : !SONU_ACIK.test(onceki.metin))
      || (!SONU_ACIK.test(onceki.metin) && kisa(onceki));
    if (yeni) paragraflar.push(x.metin);
    else { const i = paragraflar.length - 1; paragraflar[i] = paragraflar[i]!.replace(/-$/u, '') + (/-$/u.test(paragraflar[i]!) ? '' : ' ') + x.metin; }
    onceki = x;
  }
  let metin = paragraflar.join('\n');
  if (sonuc.firma) {
    const kac = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
    metin = metin.replace(new RegExp(kac(sonuc.firma), 'giu'), '{FIRMA}');
    if (sonuc.kisaAd.length >= 2) metin = metin.replace(new RegExp(`(?<![\\p{L}\\p{N}])${kac(sonuc.kisaAd)}(?![\\p{L}\\p{N}])`, 'gu'), '{FIRMA_KISA}');
  }
  // "X' nin", "SATICI’ ya" gibi kesme işaretinden sonraki yazım boşluğu kalkar.
  sonuc.metin = metin.replace(/\{FIRMA_KISA\}\s*['’]?\s*A\.?\s?Ş\.?(?![\p{L}])/gu, '{FIRMA}').replace(/(\p{L}|\})\s*(['’])\s+(?=\p{Ll})/gu, '$1$2');
  return sonuc;
}

/** PDF dosyasının sayfalarındaki metin parçaları (pdf.js metin katmanı; y yukarıdan aşağı). Metinsiz (taranmış) PDF boş sayfa verir. */
export async function pdfMetinParcalari(bytes: Uint8Array): Promise<MetinParcasi[][]> {
  const { pdfAc } = await import('../../../ortak/cizim/pdf.ts');
  const belge = await pdfAc(bytes);
  try {
    const sayfalar: MetinParcasi[][] = [];
    for (let n = 1; n <= belge.numPages; n++) {
      const sayfa = await belge.getPage(n);
      const boy = sayfa.getViewport({ scale: 1 }).height;
      const icerik = await sayfa.getTextContent();
      sayfalar.push(icerik.items.flatMap((o) => ('str' in o
        ? [{ s: o.str, x: Number(o.transform[4]), y: boy - Number(o.transform[5]), w: o.width, h: Math.hypot(Number(o.transform[2]), Number(o.transform[3])) }]
        : [])));
      sayfa.cleanup();
    }
    return sayfalar;
  } finally { void belge.loadingTask.destroy(); }
}
