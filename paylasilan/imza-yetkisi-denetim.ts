import { GOREVLI_ADLARI, degerYaz, hucreBul, hucreYazisi, kadarYaz, onaylayanlar, sinirDegeri, vekilSiniri, VEKIL_YAZISI, type HesapIsi } from './imza-yetkisi-hesap.ts';
import { IMZA_ROLLERI, type ImzaRolu } from './imza-yetkisi-sabitleri.ts';
import { IMZA_SABLONU } from './imza-yetkisi-sablonu.ts';
import type { ImzaIsi, ImzaRevizyonu } from './sozlesme/imza-yetkileri.ts';

// Düzenleme denetimi (4674, IY-7..IY-11): ekran yazarken, sunucu kaydederken ve yayımlarken aynı işlevi koşar.
type DenetlenenIs = HesapIsi & Pick<ImzaIsi, 'ad' | 'bolum'>;

// Kaydı durduran hatalar. İş yayımlanınca tutarı ne olursa olsun bir onaylayanı bulunmalıdır.
export function isHatalari(is: DenetlenenIs): string[] {
  const h: string[] = [];
  if (is.ad.trim() === '') h.push('İş adı yazılmalı.');
  if (is.bolum.trim() === '') h.push('Bölüm yazılmalı.');
  if (is.tur === 'metin') {
    if (is.hucreler.length === 0 || is.hucreler.some((c) => c.eylem !== 'metin')) h.push('Yazıyla anlatılan işte her rolün yazısı olur, başka yetki yazılmaz.');
    if (is.olcu !== 'yok') h.push('Yazıyla anlatılan işte limit olmaz.');
    return h;
  }
  const onaylar = onaylayanlar(is);
  if (is.hucreler.some((c) => c.eylem === 'metin')) h.push('Yalnız yazıyla anlatılan işte yazı hücresi olur.');
  if (onaylar.length === 0) h.push('En az bir rol onaylamalı.');
  const birinci = is.hucreler.filter((c) => c.eylem === 'birinci-imza');
  if (is.tur === 'cift-sabit' ? birinci.length !== 1 || birinci[0]?.rol !== 'finans-muduru' : birinci.length > 0) h.push('Birinci imza yalnız her zaman çift imzalı işte ve Finans Müdüründedir.');
  if (is.tur === 'kisiye-gore' && onaylar.some((c) => c.altMetin === null)) h.push('Kişiye göre değişen işte her onaylayanın kimin için onayladığı yazılmalı.');
  if (is.ciftImzaEsigi !== null && (is.tur !== 'standart' || is.olcu === 'yok')) h.push('Çift imza eşiği yalnız limiti olan işte yazılır.');
  if (is.olcu === 'yok') {
    if (onaylar.some((c) => c.ustSinir !== null || c.vekilSiniri !== null)) h.push('Limiti olmayan işte sınır yazılmaz.');
    return h;
  }
  if (is.tur === 'kisiye-gore') h.push('Kişiye göre değişen işte limit olmaz.');

  let onceki: { rol: ImzaRolu; sinir: bigint } | null = null;
  let sinirsiz: ImzaRolu | null = null;
  for (const c of onaylar) {
    const sinir = sinirDegeri(c.ustSinir);
    const ad = GOREVLI_ADLARI[c.rol];
    if (sinirsiz !== null) h.push(`${GOREVLI_ADLARI[sinirsiz]} limitsiz; ${ad} hiç onaylamaz. ${GOREVLI_ADLARI[sinirsiz]} için limit yazın.`);
    else if (onceki !== null && sinir !== null && sinir <= onceki.sinir) h.push(`${ad} limiti ${GOREVLI_ADLARI[onceki.rol]} limitinden (${degerYaz(is.olcu, onceki.sinir)}) büyük olmalı.`);
    if (sinir === null) sinirsiz = c.rol;
    else onceki = { rol: c.rol, sinir };
  }
  if (onaylar.length > 0 && sinirsiz === null) h.push('En üstteki onaylayanın limiti boş olmalı; yoksa büyük tutarı onaylayan kalmaz.');
  return h;
}

const SABLONDA_CIFT_IMZALI: ReadonlySet<string> = new Set(IMZA_SABLONU.flatMap((b) => b.isler.filter((i) => i.ciftImzali).map((i) => i.ad)));

// Kaydı durdurmayan, düzenleyenin gözden geçireceği yerler.
export function isUyarilari(is: DenetlenenIs): string[] {
  if (is.olcu === 'yok') return [];
  const u: string[] = [];
  for (const c of onaylayanlar(is)) {
    if (c.vekil !== 'birim-sefi' && c.vekil !== 'muhasebe-muduru' && c.vekil !== 'genel-mudur-yardimcisi') continue;
    const sinir = vekilSiniri(c);
    if (sinir === null) {
      u.push(`${GOREVLI_ADLARI[c.rol]} yokken vekili ${VEKIL_YAZISI[c.vekil]} sınırsız onaylar. Sınırı olacaksa vekil limitini yazın.`);
      continue;
    }
    // Muhasebe Müdürü'nün belgede kendi sütunu yoktur.
    const kendi = c.vekil === 'muhasebe-muduru' ? null : hucreBul(is, c.vekil);
    const kendiSiniri = kendi?.eylem === 'onaylar' ? sinirDegeri(kendi.ustSinir) : null;
    if (kendiSiniri !== null && sinir <= kendiSiniri) {
      u.push(`${GOREVLI_ADLARI[c.rol]} yokken vekili ${VEKIL_YAZISI[c.vekil]} ${kadarYaz(is.olcu, sinir)} onaylar; kendi limiti zaten ${degerYaz(is.olcu, kendiSiniri)}. Vekalet işe yaramaz.`);
    }
  }
  if (is.tur === 'standart' && is.ciftImzaEsigi === null && SABLONDA_CIFT_IMZALI.has(is.ad.trim())) u.push('Şablonda bu iş belirli tutarın üstünde çift imzalıdır; eşik yazılmamış.');
  return u;
}

/* ---------------- fark listesi ---------------- */

export interface ImzaFarki { baslik: string; degisiklik: string }

const BOS = 'boş';
const OLCU_ADLARI: Readonly<Record<ImzaIsi['olcu'], string>> = { yok: 'limit yok', tl: 'tutar', yuzde: 'oran' };
export const IS_TURU_ADLARI: Readonly<Record<ImzaIsi['tur'], string>> = {
  standart: 'Limite göre', 'cift-sabit': 'Her zaman çift imza', 'kisiye-gore': 'Kişiye göre değişir', metin: 'Yazıyla anlatılır',
};
const hucreMetni = (is: ImzaIsi, rol: ImzaRolu): string => {
  const h = hucreBul(is, rol);
  if (h === null) return 'yetkisi yok';
  // Hücre yazısı eşiğe göre bölünür ve alt vekil sınırını taşır; ham sınır ayrıca karşılaştırılır.
  const y = hucreYazisi({ ...is, ciftImzaEsigi: null }, rol);
  return [y?.ust, h.eylem === 'onaylar' && h.metin !== null && h.ustSinir !== null ? kadarYaz(is.olcu, sinirDegeri(h.ustSinir) ?? 0n) : null, y?.alt, h.eylem === 'onaylar' ? h.altMetin : null, h.birlikte ? 'birlikte imza' : null]
    .filter((m) => m !== null && m !== undefined && m !== '').join(', ');
};

const isFarklari = (e: ImzaIsi, y: ImzaIsi): string[] => {
  const f: string[] = [];
  const alan = (ad: string, once: string | null, sonra: string | null) => { if (once !== sonra) f.push(`${ad}: ${once ?? BOS} yerine ${sonra ?? BOS}`); };
  alan('Ad', e.ad, y.ad);
  alan('Bölüm', e.bolum, y.bolum);
  alan('Açıklama', e.aciklama, y.aciklama);
  alan('Önce görüşü alınır', e.gorus, y.gorus);
  alan('Arama sözcükleri', e.aramaSozcukleri, y.aramaSozcukleri);
  alan('Tür', IS_TURU_ADLARI[e.tur], IS_TURU_ADLARI[y.tur]);
  alan('Limit neye göre', OLCU_ADLARI[e.olcu], OLCU_ADLARI[y.olcu]);
  const esik = (i: ImzaIsi) => { const d = sinirDegeri(i.ciftImzaEsigi); return d === null ? null : degerYaz(i.olcu, d); };
  alan('Çift imza eşiği', esik(e), esik(y));
  for (const rol of IMZA_ROLLERI) alan(GOREVLI_ADLARI[rol], hucreMetni(e, rol), hucreMetni(y, rol));
  return f;
};

// Yeni revizyonun öncekinden farkı: eklenen, değişen ve çıkarılan işler, belge kimliği ve kural metinleri.
export function revizyonFarklari(onceki: ImzaRevizyonu | null, yeni: ImzaRevizyonu): ImzaFarki[] {
  const f: ImzaFarki[] = [];
  const kalan = new Map((onceki?.isler ?? []).map((i) => [i.id, i]));
  for (const [ad, alan] of [['Belge no', 'belgeNo'], ['Belge adı', 'belgeAdi'], ['Belge sahibi', 'belgeSahibi']] as const) {
    const once = onceki?.[alan] ?? null;
    if (once !== yeni[alan]) f.push({ baslik: 'Belge', degisiklik: `${ad}: ${once ?? BOS} yerine ${yeni[alan] ?? BOS}` });
  }
  for (const is of yeni.isler) {
    const e = is.oncekiIsId === null ? undefined : kalan.get(is.oncekiIsId);
    if (e === undefined) { f.push({ baslik: is.ad, degisiklik: 'Yeni iş eklendi' }); continue; }
    kalan.delete(e.id);
    f.push(...isFarklari(e, is).map((degisiklik) => ({ baslik: is.ad, degisiklik })));
  }
  f.push(...[...kalan.values()].map((e) => ({ baslik: e.ad, degisiklik: 'İş çıkarıldı' })));
  const once = onceki?.kurallar ?? [];
  for (let i = 0; i < Math.max(once.length, yeni.kurallar.length); i += 1) {
    if (once[i] === yeni.kurallar[i]) continue;
    f.push({ baslik: `Kural ${String(i + 1)}`, degisiklik: once[i] === undefined ? 'Eklendi' : yeni.kurallar[i] === undefined ? 'Çıkarıldı' : 'Metni değişti' });
  }
  return f;
}
