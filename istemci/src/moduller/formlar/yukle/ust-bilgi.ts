// Word ve Excel dosyasının üst bilgisinden kod, ad, revizyon ve tarihi okur. Dosya tarayıcıdan çıkmaz; okunamayan sessizce boş döner, uydurulmaz.
export interface Celiski { alan: 'kod' | 'rev' | 'tarih'; neden: string }
export interface UstBilgi { kod: string | null; rev: string | null; revTarihi: string | null; celiski: Celiski | null }
const BOS: UstBilgi = { kod: null, rev: null, revTarihi: null, celiski: null };
// Açılmış parçanın üst sınırı: küçük görünen dosya belleği doldurmasın.
const PARCA_SINIRI = 8 * 1024 * 1024;

interface Girdi { ad: string; yontem: number; boy: number; yer: number }
function girdiler(v: DataView): Girdi[] {
  let son = -1;
  for (let i = v.byteLength - 22; i >= Math.max(0, v.byteLength - 66_000); i--) if (v.getUint32(i, true) === 0x06054b50) { son = i; break; }
  if (son < 0) return [];
  const l: Girdi[] = [];
  let p = v.getUint32(son + 16, true);
  for (let n = v.getUint16(son + 10, true); n > 0 && v.getUint32(p, true) === 0x02014b50; n--) {
    const adBoy = v.getUint16(p + 28, true);
    l.push({ ad: new TextDecoder().decode(new Uint8Array(v.buffer, v.byteOffset + p + 46, adBoy)), yontem: v.getUint16(p + 10, true), boy: v.getUint32(p + 20, true), yer: v.getUint32(p + 42, true) });
    p += 46 + adBoy + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
  }
  return l;
}
async function parcaOku(v: DataView, g: Girdi): Promise<Document | null> {
  const bas = g.yer + 30 + v.getUint16(g.yer + 26, true) + v.getUint16(g.yer + 28, true);
  const ham = new Uint8Array(v.buffer as ArrayBuffer, v.byteOffset + bas, g.boy);
  let metin: string;
  if (g.yontem === 0) metin = new TextDecoder().decode(ham);
  else {
    const okuyucu = new Blob([ham]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
    const parcalar: Uint8Array<ArrayBuffer>[] = [];
    let toplam = 0;
    for (let r = await okuyucu.read(); !r.done; r = await okuyucu.read()) {
      toplam += r.value.length;
      if (toplam > PARCA_SINIRI) { await okuyucu.cancel(); return null; }
      parcalar.push(r.value);
    }
    metin = await new Blob(parcalar).text();
  }
  return new DOMParser().parseFromString(metin, 'application/xml');
}

const bul = (d: Document | Element, ad: string) => [...d.getElementsByTagNameNS('*', ad)];
const yazi = (e: Element) => bul(e, 't').map((t) => t.textContent).join('').replace(/\s+/g, ' ').trim();

const KOD = /^(?:dok[üu]man|form|belge)\s*(?:no|kodu|numaras[ıi])\s*[:.]?\s*/iu;
const REV_TARIHI = /^rev(?:izyon)?\.?\s*tarihi\s*[:.]?\s*/iu;
const REV_NO = /^rev(?:izyon)?\.?\s*(?:no|numaras[ıi])?\s*[:.]?\s*/iu;
const YAYIN = /^(?:yay[ıi]n|ilk yay[ıi]n|y[üu]r[üu]rl[üu]k)\s*tarihi\s*[:.]?\s*/iu;
const iki = (s: string) => s.padStart(2, '0');

export function tarihCoz(m: string): string | null {
  const t = m.trim();
  const g = /^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/.exec(t) ?? null;
  const i = g ? [g[3]!, iki(g[2]!), iki(g[1]!)] : /^(\d{4})-(\d{2})-(\d{2})$/.exec(t)?.slice(1);
  // Excel tarihi gün sayısı olarak saklar.
  if (!i) return /^\d{5}$/.test(t) ? new Date(Date.UTC(1899, 11, 30) + Number(t) * 86_400_000).toISOString().slice(0, 10) : null;
  const s = i.join('-');
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(s) ? s : null;
}
export const revCoz = (m: string): string | null => /^(?:rev(?:izyon)?[\s._-]*)?(\d{1,3}|[A-Z])$/iu.exec(m.trim())?.[1]?.toLocaleUpperCase('tr') ?? null;

// Etiket ile değer ya aynı hücrede ("Rev No: 02") ya da yan yana iki hücrededir.
function hucrelerdenOku(h: readonly string[]): Omit<UstBilgi, 'celiski'> {
  const s: Omit<UstBilgi, 'celiski'> = { kod: null, rev: null, revTarihi: null };
  let yayin: string | null = null;
  h.forEach((x, i) => {
    const al = <D,>(kalip: RegExp, coz: (m: string) => D | null): D | null => {
      const e = kalip.exec(x);
      if (e === null) return null;
      return coz(x.slice(e[0].length)) ?? coz(h[i + 1] ?? '');
    };
    s.kod ??= al(KOD, (m) => (/^[\p{Lu}\d][\p{L}\d.-]{2,39}$/u.test(m) && /\d/.test(m) ? m : null));
    if (REV_TARIHI.test(x)) s.revTarihi ??= al(REV_TARIHI, tarihCoz);
    else if (YAYIN.test(x)) yayin ??= al(YAYIN, tarihCoz);
    else s.rev ??= al(REV_NO, revCoz);
  });
  // İlk yayında revizyon tarihi boş bırakılır; o zaman yayın tarihi geçerlidir.
  s.revTarihi ??= yayin;
  return s;
}

function wordUstBilgileri(belge: Document, iliskiler: Document | null): string[] {
  const hedef = new Map(iliskiler === null ? [] : bul(iliskiler, 'Relationship').map((r) => [r.getAttribute('Id') ?? '', `word/${r.getAttribute('Target') ?? ''}`]));
  return [...new Set(bul(belge, 'headerReference').map((r) => hedef.get([...r.attributes].find((a) => a.localName === 'id')?.value ?? '') ?? ''))].filter((x) => x !== '');
}

export async function ustBilgiOku(dosya: Blob, uzanti: string): Promise<UstBilgi> {
  if (!['docx', 'xlsx'].includes(uzanti)) return BOS;
  try {
    const v = new DataView(await dosya.arrayBuffer());
    const hepsi = new Map(girdiler(v).map((g) => [g.ad, g]));
    const oku = async (ad: string) => { const g = hepsi.get(ad); return g === undefined ? null : parcaOku(v, g); };
    if (uzanti === 'xlsx') {
      const [sayfa, ortak] = [await oku('xl/worksheets/sheet1.xml'), await oku('xl/sharedStrings.xml')];
      if (sayfa === null) return BOS;
      const metinler = ortak === null ? [] : bul(ortak, 'si').map(yazi);
      const h = bul(sayfa, 'c').slice(0, 400).map((c) => { const d = bul(c, 'v')[0]?.textContent ?? ''; return c.getAttribute('t') === 's' ? metinler[Number(d)] ?? '' : c.getAttribute('t') === 'inlineStr' ? yazi(c) : d; });
      return { ...hucrelerdenOku(h.filter((x) => x !== '')), celiski: null };
    }
    const belge = await oku('word/document.xml');
    if (belge === null) return BOS;
    const parcalar = await Promise.all([...wordUstBilgileri(belge, await oku('word/_rels/document.xml.rels'))].map(oku));
    const okunan = [...parcalar, belge].filter((d) => d !== null).map((d) => {
      const h = bul(d, 'tc').slice(0, 80).map(yazi).filter((x) => x !== '');
      return hucrelerdenOku(h.length > 0 ? h : bul(d, 'p').slice(0, 40).map(yazi).filter((x) => x !== ''));
    });
    const ayri = (al: (o: Omit<UstBilgi, 'celiski'>) => string | null) => [...new Set(okunan.slice(0, -1).map(al).filter((x) => x !== null))];
    const [revler, tarihler] = [ayri((o) => o.rev), ayri((o) => o.revTarihi)];
    const celiski: Celiski | null = revler.length > 1 ? { alan: 'rev', neden: `Dosyanın üst bilgisinde iki revizyon yazıyor: ${revler.join(' ve ')}. Doğrusunu yazın.` }
      : tarihler.length > 1 ? { alan: 'tarih', neden: `Dosyanın üst bilgisinde iki tarih yazıyor: ${tarihler.map((t) => t.split('-').reverse().join('.')).join(' ve ')}. Doğrusunu yazın.` } : null;
    const ilk = (al: (o: Omit<UstBilgi, 'celiski'>) => string | null) => okunan.map(al).find((x) => x !== null) ?? null;
    return { kod: ilk((o) => o.kod), rev: revler.length > 1 ? null : ilk((o) => o.rev), revTarihi: celiski === null ? ilk((o) => o.revTarihi) : null, celiski };
  } catch { return BOS; }
}
