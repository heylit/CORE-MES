import { CEVRIM_ESIKLERI, DONUK_CEVRIM_KATI, GECIS_ESIKLERI, SAYAC_UYARILARI, SAYIM_BEKLEMELERI } from '#paylasilan/sozlesme/tezgah-deneme-sabitleri.ts';
import type { AlarmKaynagi, DenemePenceresi, GecisOlcutu, ProgramEslesmesi, SayacUyarisi } from '#paylasilan/sozlesme/tezgah-deneme-sabitleri.ts';
import { tesisGunBasi, tesisGunu } from '#paylasilan/zaman.ts';
import { adAnahtari, uretimArtisiMi } from './kurallar.ts';

// Tezgâh deneme sayfasının saf hesapları (kart 3811, 3811-2). Zamanlar milisaniye; veri yoksa null, sıfır uydurulmaz. Hiçbiri yazmaz.

export interface Aralik { bas: number; bit: number }

const GUN_MS = 86_400_000;
export function pencereAraligi(ad: DenemePenceresi, simdi: number): Aralik {
  const bugun = tesisGunBasi(tesisGunu(simdi));
  if (ad === 'dun') return { bas: tesisGunBasi(tesisGunu(bugun - GUN_MS / 2)), bit: bugun };
  if (ad === 'yedi-gun') return { bas: tesisGunBasi(tesisGunu(bugun - 6 * GUN_MS + GUN_MS / 2)), bit: simdi };
  return { bas: bugun, bit: simdi };
}

export const kesisim = (a: Aralik, b: Aralik): Aralik | null => {
  const bas = Math.max(a.bas, b.bas), bit = Math.min(a.bit, b.bit);
  return bit > bas ? { bas, bit } : null;
};
export const sure = (a: readonly Aralik[]): number => a.reduce((t, x) => t + (x.bit - x.bas), 0);
// Aralıkların (sıralı, örtüşmez) bir aralıkla kesişimi.
export const kes = (liste: readonly Aralik[], a: Aralik): Aralik[] => liste.flatMap((x) => kesisim(x, a) ?? []);
export const icinde = (an: number, liste: readonly Aralik[]): boolean => liste.some((x) => an >= x.bas && an < x.bit);

/* ---------------- sayaç artışları ---------------- */
export interface SayacDegisimi { zaman: number; onceki: number | null; deger: number; program: string | null; kip: string | null; dryrun: boolean | null; singleblock: boolean | null }
// sayilmayan: program "sayılmayan programlar" listesinde (4347 D4); uretim bu durumda false. deger: satırın okunan değeri.
export interface Artis { zaman: number; adet: number; uretim: boolean; program: string | null; geriGitti: boolean; sayilmayan: boolean; deger: number }

// "Sayılmayan programlar" ayarı: virgül, noktalı virgül ya da satırla ayrılmış adlar; boşlar atılır.
export const sayilmayanListesi = (metin: string): string[] => metin.split(/[,;\n\r]+/).map((x) => x.trim()).filter((x) => x !== '');
// Tam ad eşleşmesi: kumandanın verdiği yolun dosya adı listedeki adın dosya adıyla anahtarca aynı (ncAdAnahtari).
export const sayilmayanMi = (program: string | null, liste: readonly string[]): boolean =>
  program !== null && liste.some((ad) => ncAdAnahtari(dosyaAdi(program)) === ncAdAnahtari(dosyaAdi(ad)) && ncAdAnahtari(ad) !== '');

// Taban satırı (onceki null) artış değildir; geri gidişte taban yenilenir, artış sayılmaz. Sayılmayan programın artışı deneme sayılır;
// Onayla, Doğrudan, OEE ve iş açılmadan uyarısı aynı listeyle buradan geçer (Risk n1).
export function artislar(satirlar: readonly SayacDegisimi[], sayilmayanlar: readonly string[]): Artis[] {
  return satirlar.flatMap((s) => {
    if (s.onceki === null) return [];
    const geri = s.deger < s.onceki;
    const sayilmayan = sayilmayanMi(s.program, sayilmayanlar);
    return [{ zaman: s.zaman, adet: geri ? 0 : s.deger - s.onceki, uretim: uretimArtisiMi(s) && !sayilmayan, program: s.program, geriGitti: geri, sayilmayan, deger: s.deger }];
  });
}

// 4399 şeridinin son çevrimi: son iki üretim artışı arası, son artışın adedine bölünür (bir okumada birden çok çevrim). Arada sayaç geri
// gittiyse ya da iki artış yoksa null. Yükleme ve bekleme süresi dahildir (tezgâhın gördüğü parça başı süre).
export function sonCevrimSaniye(artis: readonly Artis[]): number | null {
  let son: Artis | null = null;
  for (let i = artis.length - 1; i >= 0; i -= 1) {
    const a = artis[i]!;
    if (a.geriGitti) return null;
    if (!a.uretim || a.adet <= 0) continue;
    if (son === null) { son = a; continue; }
    return Math.round((son.zaman - a.zaman) / 1000 / son.adet);
  }
  return null;
}

// Sayaç öğesi değişimi (4347 D3): öncesinde satırı olan taban satırının anı. Cihazın ilk satırı değişim değildir.
export const kaynakDegisimleri = (satirlar: readonly Pick<SayacDegisimi, 'zaman' | 'onceki'>[]): number[] =>
  satirlar.flatMap((s, i) => (i > 0 && s.onceki === null ? [s.zaman] : []));

// İş satırındaki sayaç sağlığı işaretleri (4347 D4); yalnız gösterim, hiçbir hesabı değiştirmez. Donuk: iş içinde iki artış arası (ya da iş
// başı/sonu) çalışma süresi standart çevrimin DONUK_CEVRIM_KATI katını aşar; standart bilinmezse işaret yok. Sıçrama: tek okumada
// BUYUK_FARK_CEVRIMI'ndan büyük artış. Kayıp olası: sıfırlama sonrası ilk okunan değer sıfırdan büyük (aradaki artış görülmedi).
export function sayacUyarilari(g: {
  bas: number; bit: number; artis: readonly Artis[]; kaynakDegisimleri: readonly number[]; calisma: readonly Aralik[]; standartCevrimSn: number | null;
}): SayacUyarisi[] {
  const ici = g.artis.filter((a) => a.zaman >= g.bas && a.zaman < g.bit);
  const anlar = [g.bas, ...ici.filter((a) => a.adet > 0 || a.geriGitti).map((a) => a.zaman), g.bit];
  const esik = g.standartCevrimSn === null || g.standartCevrimSn <= 0 ? null : DONUK_CEVRIM_KATI * g.standartCevrimSn * 1000;
  const donuk = esik !== null && anlar.slice(1).some((bit, i) => sure(kes(g.calisma, { bas: anlar[i]!, bit })) >= esik);
  const bayrak: Record<SayacUyarisi, boolean> = {
    donuk,
    sicrama: ici.some((a) => a.adet > BUYUK_FARK_CEVRIMI),
    isinma: ici.some((a) => a.sayilmayan && a.adet > 0),
    'kayip-olasi': ici.some((a) => a.geriGitti && a.deger > 0),
    'kaynak-degisti': g.kaynakDegisimleri.some((z) => z >= g.bas && z < g.bit),
  };
  return SAYAC_UYARILARI.filter((u) => bayrak[u]);
}

/* ---------------- program eşleşmesi ---------------- */
// Program yolunun dosya adı (son ayraçtan sonrası).
export const dosyaAdi = (yol: string): string => yol.split(/[\\/]/).pop() ?? yol;

// NC program adı anahtarı (4044'teki kuralla): I, İ ve ı i'ye indirilir, sonra küçük harfe çevrilir; sonuç yerel ayardan bağımsızdır
// (tr-TR'de "I" noktasız ı olurdu) ve Ş, Ü gibi harfler yine katlanır. Ayraç ve boşluk kırpılır.
export const ncAdAnahtari = (ad: string): string => ad.trim().replace(/[Iİı]/g, 'i').toLowerCase();
const uzantisiz = (ad: string): string => {
  const i = ad.lastIndexOf('.');
  return i <= 0 ? ad : ad.slice(0, i);
};
const uzantiliMi = (ad: string): boolean => ad.lastIndexOf('.') > 0;

// Okunan program (kumandanın verdiği yol ya da ad) kayıtlı NC programı mı: dosya adları anahtarla aynıysa evet. Yalnız bir yanda uzantı
// varsa (ör. Fanuc "O1204" ile kayıttaki "O1204.NC") uzantısız adlar karşılaştırılır; iki yanda da uzantı varsa uzantı da tutmalıdır.
export function ncProgramiMi(program: string, ad: string): boolean {
  const p = ncAdAnahtari(dosyaAdi(program)), a = ncAdAnahtari(dosyaAdi(ad));
  if (p === '' || a === '') return false;
  if (p === a) return true;
  return uzantiliMi(p) !== uzantiliMi(a) && uzantisiz(p) === uzantisiz(a);
}

// 4128: işin parça ve OP'si için Proses'te NC program kaydı varsa (ncAdlari dolu) okunan programlardan biri kayıtlı adlardan biriyse kesin
// (uyuşuyor), değilse uyuşmuyor. Kayıt yoksa (boş liste ya da null) programda parça no (harf ve rakamla) ve varsa OP numarası aranır:
// bulunursa tahmin, bulunmazsa bilinmiyor. Program hiç görülmediyse bilinmiyor.
export function programEslesmesi(programlar: readonly string[], ncAdlari: readonly string[] | null, parcaNo: string | null, op: string | null): ProgramEslesmesi {
  if (programlar.length === 0) return 'bilinmiyor';
  const adlar = (ncAdlari ?? []).filter((a) => a.trim() !== '');
  if (adlar.length > 0) return programlar.some((p) => adlar.some((a) => ncProgramiMi(p, a))) ? 'kesin' : 'uyusmuyor';
  if (parcaNo === null || adAnahtari(parcaNo) === '') return 'bilinmiyor';
  const parca = adAnahtari(parcaNo);
  const opNo = op === null ? null : op.replace(/\D/g, '');
  const bulundu = programlar.some((p) => {
    const k = adAnahtari(dosyaAdi(p));
    return k.includes(parca) && (opNo === null || opNo === '' || k.slice(k.indexOf(parca) + parca.length).includes(opNo) || k.slice(0, k.indexOf(parca)).includes(opNo));
  });
  return bulundu ? 'tahmin' : 'bilinmiyor';
}

/* ---------------- sayım ---------------- */
// cevrimdeParca: iş emri adımının değeri (3814 a); OP adımsız kullanımda null, sayım tezgâh eşlemesindeki değere düşer.
export interface IsAraligi { bas: number; bit: number | null; isEmriNo: string; op: string | null; operasyonId: number | null; parcaNo: string; ilkParcaOnayi: number | null; cevrimdeParca?: number | null }
export interface SayimAni { zaman: number; saglam: number; hurda: number; red: number; standartSaniye: number; suresizSaglam: number }
export interface ProgramSurumu { ad: string; boyut: number; tarih: string | null; ilkGoruldu: number }

export interface IsSayimi {
  baslangic: number; bitis: number | null; isEmriNo: string; op: string | null; parcaNo: string;
  cevrimdeParca: number; cevrimdeParcaKaynagi: 'emir' | 'tezgah';
  sayacFarki: number | null; tezgahAdedi: number | null; denemeAyarAdedi: number | null; ayarAdedi: number | null;
  saglam: number | null; hurda: number | null; farkAdet: number | null; farkYuzde: number | null;
  programlar: string[]; programEslesmesi: ProgramEslesmesi; ncProgramlari: string[]; sayacGeriGitti: boolean; programDegisti: boolean | null; golgeOneri: number | null;
  // Hesap için: işin üretim artışları (OEE ve geçiş kullanır).
  uretimArtisSayisi: number; ilkEslesme: number | null;
}

const isBitisi = (i: IsAraligi, pencereBit: number): number => Math.min(i.bit ?? pencereBit, pencereBit);

// Programın listede karşılığı: kumandanın verdiği yol listedeki göreli adla biter (büyük-küçük harf ve ayraç farkı yok sayılır).
const programListede = (program: string, ad: string): boolean => {
  const n = (x: string) => x.replace(/\//g, '\\').toUpperCase();
  return n(program).endsWith(n(ad)) && (n(program).length === n(ad).length || n(program).at(-n(ad).length - 1) === '\\' || n(program).at(-n(ad).length - 1) === ':');
};

// Heidenhain "program değişti": işin onaylı program bilgisi, işin programla ilk eşleştiği anda geçerli sürümdür (o ana kadar görülen son
// sürüm; yoksa ilk sürüm). Sonra farklı bir sürüm görüldüyse işaret çıkar. Sürüm listesi yoksa (MTConnect, liste okunmadı) null.
export function programDegistiMi(program: string | null, ilkEslesme: number | null, surumler: readonly ProgramSurumu[] | null): boolean | null {
  if (surumler === null || program === null || ilkEslesme === null) return null;
  const ilgili = surumler.filter((s) => programListede(program, s.ad)).sort((a, b) => a.ilkGoruldu - b.ilkGoruldu);
  if (ilgili.length === 0) return null;
  const onayli = [...ilgili].reverse().find((s) => s.ilkGoruldu <= ilkEslesme) ?? ilgili[0]!;
  return ilgili.some((s) => s.ilkGoruldu > onayli.ilkGoruldu && (s.boyut !== onayli.boyut || s.tarih !== onayli.tarih));
}

export function isSayimlari(
  isler: readonly IsAraligi[], artis: readonly Artis[], sayimlar: readonly SayimAni[], cevrimdeParca: number, pencere: Aralik,
  surumler: readonly ProgramSurumu[] | null, ncProgramlari: (i: IsAraligi) => readonly string[] = () => [],
): IsSayimi[] {
  return isler.map((i) => {
    const k = i.cevrimdeParca ?? cevrimdeParca;
    const bit = isBitisi(i, pencere.bit);
    const ici = artis.filter((a) => a.zaman >= i.bas && a.zaman < bit);
    const uretim = ici.filter((a) => a.uretim);
    const toplam = (l: readonly Artis[]) => l.reduce((t, a) => t + a.adet, 0);
    const sayaciVar = ici.length > 0 || artis.some((a) => a.zaman < bit);
    const tezgahAdedi = sayaciVar ? toplam(uretim) * k : null;
    const s = sayimlar.filter((x) => x.zaman >= i.bas && x.zaman < bit);
    const saglam = s.length === 0 ? null : s.reduce((t, x) => t + x.saglam, 0);
    const hurda = s.length === 0 ? null : s.reduce((t, x) => t + x.hurda, 0);
    const terminal = saglam === null ? null : saglam + (hurda ?? 0);
    const farkAdet = tezgahAdedi === null || terminal === null ? null : tezgahAdedi - terminal;
    const programlar = [...new Set(ici.flatMap((a) => (a.program === null ? [] : [a.program])))];
    const nc = [...ncProgramlari(i)];
    const eslesme = programEslesmesi(programlar, nc, i.parcaNo, i.op);
    const ilkEslesme = eslesme === 'kesin' || eslesme === 'tahmin' ? (uretim.find((a) => a.program !== null)?.zaman ?? null) : null;
    const ilkProgram = uretim.find((a) => a.program !== null)?.program ?? null;
    return {
      baslangic: i.bas, bitis: i.bit, isEmriNo: i.isEmriNo, op: i.op, parcaNo: i.parcaNo,
      cevrimdeParca: k, cevrimdeParcaKaynagi: i.cevrimdeParca == null ? 'tezgah' : 'emir',
      sayacFarki: sayaciVar ? toplam(ici) : null,
      tezgahAdedi,
      denemeAyarAdedi: sayaciVar ? toplam(ici.filter((a) => !a.uretim)) * k : null,
      ayarAdedi: i.ilkParcaOnayi === null || !sayaciVar ? null : toplam(uretim.filter((a) => a.zaman < (i.ilkParcaOnayi ?? 0))) * k,
      saglam, hurda, farkAdet,
      farkYuzde: farkAdet === null || terminal === null || terminal === 0 ? null : (farkAdet / terminal) * 100,
      programlar, programEslesmesi: eslesme, ncProgramlari: nc, sayacGeriGitti: ici.some((a) => a.geriGitti),
      programDegisti: eslesme === 'kesin' || eslesme === 'tahmin' ? programDegistiMi(ilkProgram, ilkEslesme, surumler) : null,
      // Geçiş açık olsaydı operatöre düşecek öneri: tezgâh adedinden terminale girilmiş olanı çıkan kalan (eksi olmaz).
      golgeOneri: tezgahAdedi === null ? null : Math.max(0, tezgahAdedi - (terminal ?? 0)),
      uretimArtisSayisi: uretim.length, ilkEslesme,
    };
  });
}

export interface ProgramKullanimi { program: string; ilk: number; son: number; uretimArtisi: number; denemeArtisi: number; isEmirleri: string[] }
export function programKullanimi(isler: readonly IsAraligi[], artis: readonly Artis[], pencereBit: number): ProgramKullanimi[] {
  const harita = new Map<string, ProgramKullanimi>();
  for (const a of artis) {
    if (a.program === null || a.adet === 0) continue;
    const k = harita.get(a.program) ?? { program: a.program, ilk: a.zaman, son: a.zaman, uretimArtisi: 0, denemeArtisi: 0, isEmirleri: [] };
    k.ilk = Math.min(k.ilk, a.zaman);
    k.son = Math.max(k.son, a.zaman);
    if (a.uretim) k.uretimArtisi += a.adet;
    else k.denemeArtisi += a.adet;
    const is = isler.find((i) => a.zaman >= i.bas && a.zaman < isBitisi(i, pencereBit));
    if (is !== undefined && a.uretim && !k.isEmirleri.includes(is.isEmriNo)) k.isEmirleri.push(is.isEmriNo);
    harita.set(a.program, k);
  }
  return [...harita.values()].sort((a, b) => a.ilk - b.ilk);
}

/* ---------------- durum çizgisi ve duruş ---------------- */
export type Hal = 'calisiyor' | 'bekliyor' | 'alarm' | 'baglanti-yok' | 'vardiya-disi';
export interface CizgiParcasi { bas: number; bit: number; hal: Hal }
export interface DurumOrnegi { zaman: number; durum: string }

const halOf = (d: string): Exclude<Hal, 'vardiya-disi'> =>
  d === 'calisiyor' || d === 'bekliyor' || d === 'alarm' ? d : 'baglanti-yok';

// Durum örnekleri (pencere başından önceki son örnek dahil) pencereye yayılır; örnek yoksa bağlantı yok. Plan (vardiya) verilirse plan
// dışında çalışmayan parçalar vardiya dışıdır.
export function durumCizgisi(ornekler: readonly DurumOrnegi[], pencere: Aralik, plan: readonly Aralik[] | null): CizgiParcasi[] {
  const sirali = [...ornekler].sort((a, b) => a.zaman - b.zaman);
  const ham: CizgiParcasi[] = [];
  let hal: Exclude<Hal, 'vardiya-disi'> = 'baglanti-yok';
  let an = pencere.bas;
  for (const o of sirali) {
    if (o.zaman <= pencere.bas) { hal = halOf(o.durum); continue; }
    if (o.zaman >= pencere.bit) break;
    if (o.zaman > an) ham.push({ bas: an, bit: o.zaman, hal });
    an = o.zaman;
    hal = halOf(o.durum);
  }
  if (pencere.bit > an) ham.push({ bas: an, bit: pencere.bit, hal });
  if (plan === null) return birlestir(ham);
  const sonuc: CizgiParcasi[] = [];
  for (const p of ham) {
    if (p.hal === 'calisiyor') { sonuc.push(p); continue; }
    let k = p.bas;
    for (const v of kes(plan, p)) {
      if (v.bas > k) sonuc.push({ bas: k, bit: v.bas, hal: 'vardiya-disi' });
      sonuc.push({ ...v, hal: p.hal });
      k = v.bit;
    }
    if (p.bit > k) sonuc.push({ bas: k, bit: p.bit, hal: 'vardiya-disi' });
  }
  return birlestir(sonuc);
}
function birlestir(l: readonly CizgiParcasi[]): CizgiParcasi[] {
  const s: CizgiParcasi[] = [];
  for (const p of l) {
    const son = s.at(-1);
    if (son !== undefined && son.hal === p.hal && son.bit === p.bas) son.bit = p.bit;
    else s.push({ ...p });
  }
  return s;
}

export type DurusSinifi = 'ariza' | 'olcum' | 'is-yok' | 'neden-sorulacak';
export interface AlarmOlayi { bas: number; bit: number | null; kod: string | null; metin: string }
export interface DurusAdayi { bas: number; bit: number; saniye: number; sinif: DurusSinifi; metin: string | null; isEmriNo: string | null }

// Duruş: plan içinde bekliyor ya da alarm. Eşikten uzun olan adaydır, kısa olanlar kısa duruş olarak toplanır. Sınıf: alarm hâli ya da
// süre içinde alarm olayı arıza; açık iş yoksa iş yok; iş var ama ilk parça onayı henüz yoksa ölçüm (ilk parça ölçümü bekleniyor);
// gerisi neden sorulacak. Kayıtsız duruş: terminalde işin açık olduğu (makine kullanımı sürüyor) duruş süresidir; terminal duruşu
// kullanımı kapattığından terminalde karşılığı olmayan duruştur.
export function duruslar(cizgi: readonly CizgiParcasi[], esikDk: number, isler: readonly IsAraligi[], alarmlar: readonly AlarmOlayi[], pencereBit: number): {
  adaylar: DurusAdayi[]; kisa: { adet: number; saniye: number }; toplamSaniye: number; kayitsizSaniye: number;
} {
  const adaylar: DurusAdayi[] = [];
  const kisa = { adet: 0, saniye: 0 };
  let toplam = 0;
  let kayitsiz = 0;
  const isAraliklari = isler.map((i) => ({ bas: i.bas, bit: isBitisi(i, pencereBit), i }));
  for (const p of cizgi) {
    if (p.hal !== 'bekliyor' && p.hal !== 'alarm') continue;
    const sn = Math.round((p.bit - p.bas) / 1000);
    toplam += sn;
    kayitsiz += Math.round(sure(kes(isAraliklari, p)) / 1000);
    if (sn < esikDk * 60) {
      kisa.adet += 1;
      kisa.saniye += sn;
      continue;
    }
    const alarm = alarmlar.find((a) => a.bas < p.bit && (a.bit ?? pencereBit) > p.bas);
    const is = isAraliklari.find((x) => x.bas < p.bit && x.bit > p.bas)?.i ?? null;
    let sinif: DurusSinifi = 'neden-sorulacak';
    if (p.hal === 'alarm' || alarm !== undefined) sinif = 'ariza';
    else if (is === null) sinif = 'is-yok';
    else if (is.ilkParcaOnayi === null || is.ilkParcaOnayi > p.bas) sinif = 'olcum';
    adaylar.push({ bas: p.bas, bit: p.bit, saniye: sn, sinif, metin: sinif === 'ariza' ? (alarm?.metin ?? null) : null, isEmriNo: is?.isEmriNo ?? null });
  }
  return { adaylar, kisa, toplamSaniye: toplam, kayitsizSaniye: kayitsiz };
}

export const isEmriAninda = (an: number, isler: readonly IsAraligi[], pencereBit: number): string | null =>
  isler.find((i) => an >= i.bas && an < isBitisi(i, pencereBit))?.isEmriNo ?? null;

export interface EnSikAlarm { kod: string | null; metin: string; adet: number; saniye: number }
export function enSikAlarmlar(alarmlar: readonly AlarmOlayi[], pencere: Aralik, sinir = 10): EnSikAlarm[] {
  const h = new Map<string, EnSikAlarm>();
  for (const a of alarmlar) {
    const k = `${a.kod ?? ''}\u0000${a.metin}`;
    const x = h.get(k) ?? { kod: a.kod, metin: a.metin, adet: 0, saniye: 0 };
    x.adet += 1;
    x.saniye += Math.round(sure(kes([{ bas: a.bas, bit: a.bit ?? pencere.bit }], pencere)) / 1000);
    h.set(k, x);
  }
  return [...h.values()].sort((a, b) => b.adet - a.adet || b.saniye - a.saniye).slice(0, sinir);
}

/* ---------------- OEE ---------------- */
export const ortanca = (l: readonly number[]): number | null => {
  if (l.length === 0) return null;
  const s = [...l].sort((a, b) => a - b);
  const o = Math.floor(s.length / 2);
  return s.length % 2 === 1 ? s[o]! : (s[o - 1]! + s[o]!) / 2;
};

// Gerçek çevrim (4128): ardışık iki üretim artışı arasındaki sürenin artış adedine bölümünün ortancası (saniye, çevrim başına). Araya
// deneme/ayar artışı ya da sayaç geri gidişi girerse o çift sayılmaz; aralığın içinde duruş eşiğinden uzun bir çalışmama parçası (bekleme,
// alarm, bağlantı yok, vardiya dışı) varsa o aralık çevrim değildir. En az CEVRIM_ESIKLERI.enAzArtis üretim artışı ve enAzAralik geçerli
// aralık yoksa sonuç null ve "örnek az"dır.
export function gercekCevrim(artis: readonly Artis[], cizgi: readonly CizgiParcasi[] = [], durusEsigiDk: number | null = null): { saniye: number | null; ornekAz: boolean } {
  const uretimSayisi = artis.filter((a) => a.uretim && !a.geriGitti && a.adet > 0).length;
  const esikMs = durusEsigiDk === null ? null : durusEsigiDk * 60_000;
  const durusVar = (bas: number, bit: number): boolean =>
    esikMs !== null && cizgi.some((p) => p.hal !== 'calisiyor' && sure(kes([p], { bas, bit })) >= esikMs);
  const farklar: number[] = [];
  for (let i = 1; i < artis.length; i += 1) {
    const a = artis[i - 1]!, b = artis[i]!;
    if (a.uretim && b.uretim && !b.geriGitti && b.adet > 0 && !durusVar(a.zaman, b.zaman)) farklar.push((b.zaman - a.zaman) / 1000 / b.adet);
  }
  if (uretimSayisi < CEVRIM_ESIKLERI.enAzArtis || farklar.length < CEVRIM_ESIKLERI.enAzAralik) return { saniye: null, ornekAz: true };
  return { saniye: ortanca(farklar), ornekAz: false };
}

// Standart ile gerçek çevrim arasında CEVRIM_ESIKLERI.standartSupheKati'ndan büyük oran (iki yönde) varsa standart şüphelidir.
export function standartSupheliMi(standart: number | null, gercek: number | null): boolean {
  if (standart === null || gercek === null || standart <= 0 || gercek <= 0) return false;
  return Math.max(standart / gercek, gercek / standart) > CEVRIM_ESIKLERI.standartSupheKati;
}

// İlerleme oranının %100'ün altında kaldığı çalışma süresi (saniye). Oran örnekleri bir sonraki örneğe kadar geçerlidir.
export function hizDusurme(oranlar: readonly { zaman: number; deger: number }[], calisma: readonly Aralik[], pencereBit: number): number {
  const s = [...oranlar].sort((a, b) => a.zaman - b.zaman);
  let t = 0;
  for (let i = 0; i < s.length; i += 1) {
    if (s[i]!.deger >= 100) continue;
    t += sure(kes(calisma, { bas: s[i]!.zaman, bit: s[i + 1]?.zaman ?? pencereBit }));
  }
  return Math.round(t / 1000);
}

export const bolum = (a: number | null, b: number | null): number | null => (a === null || b === null || b <= 0 ? null : a / b);

/* ---------------- geçiş hazırlığı ---------------- */
export interface Olcut { olcut: GecisOlcutu; tamam: boolean; olculemez: boolean; deger: string | null; neden: string | null }
const yuzdeMetni = (n: number) => `%${(Math.round(n * 1000) / 10).toLocaleString('tr-TR')}`;

export interface GecisGirdisi {
  eslendi: boolean;
  planliMs: number | null;
  baglantiYokMs: number;
  // Kapanan işlerde tezgâh adedi ve terminal toplamı.
  kapananlar: { tezgah: number; terminal: number }[];
  // Üretim artışı olan işlerin program eşleşmeleri (NC kaydı olanlarda kesin ya da uyuşmuyor).
  eslesmeler: ProgramEslesmesi[];
  alarmTani: string | null;
  // Alarm bu kaynakta hiç okunamıyor (Heidenhain kumandası reddediyor): ölçüt ölçülemez; seçilen başka kaynak varsa hazırlığı düşürmez.
  alarmOlculemez: boolean;
  alarmKaynagi: AlarmKaynagi | null;
  saatFarkiSn: number | null;
  saatTani: string | null;
  uretimArtisi: number;
  iseBagliUretimArtisi: number;
}

export function gecisOlcutleri(g: GecisGirdisi): Olcut[] {
  const E = GECIS_ESIKLERI;
  const olcut = (olcut: GecisOlcutu, tamam: boolean, deger: string | null, neden: string | null): Olcut => ({ olcut, tamam, olculemez: false, deger, neden: tamam ? null : neden });
  const bosluk = bolum(g.baglantiYokMs, g.planliMs);
  const tezgah = g.kapananlar.reduce((t, k) => t + Math.abs(k.tezgah - k.terminal), 0);
  const terminal = g.kapananlar.reduce((t, k) => t + k.terminal, 0);
  const fark = bolum(tezgah, terminal);
  const eslesen = bolum(g.eslesmeler.filter((e) => e === 'kesin' || e === 'tahmin').length, g.eslesmeler.length);
  const iseBagli = bolum(g.iseBagliUretimArtisi, g.uretimArtisi);
  const kayitli = g.eslesmeler.filter((e) => e === 'kesin' || e === 'uyusmuyor');
  const uyusmayan = bolum(kayitli.filter((e) => e === 'uyusmuyor').length, kayitli.length);
  return [
    olcut('esleme', g.eslendi, g.eslendi ? 'Onaylı' : null, 'Makine eşlemesi onaylanmadı'),
    olcut('veri-boslugu', bosluk !== null && bosluk < E.veriBoslugu, bosluk === null ? null : yuzdeMetni(bosluk),
      bosluk === null ? 'Planlı süre yok (vardiya takvimi ya da eşleme yok)' : 'Bağlantısız süre eşiğin üstünde'),
    olcut('sayac-farki', g.kapananlar.length >= E.enAzIs && fark !== null && fark < E.sayacFarki,
      fark === null ? `${String(g.kapananlar.length)} iş` : `${yuzdeMetni(fark)} · ${String(g.kapananlar.length)} iş`,
      g.kapananlar.length < E.enAzIs ? `En az ${String(E.enAzIs)} kapanan iş gerekir` : fark === null ? 'Terminal sayımı yok' : 'Sayaç farkı eşiğin üstünde'),
    olcut('program-eslesmesi', eslesen !== null && eslesen > E.programEslesmesi, eslesen === null ? null : yuzdeMetni(eslesen),
      eslesen === null ? 'Sayaç artışı olan iş yok' : 'Programı işle eşleşmeyen iş çok'),
    g.alarmOlculemez
      ? { olcut: 'alarm-okunuyor', tamam: false, olculemez: true, deger: g.alarmKaynagi === null ? null : `Alarm ${ALARM_KAYNAGI_ADI[g.alarmKaynagi]}`,
        neden: g.alarmKaynagi === null ? `${g.alarmTani ?? 'Kumanda alarm vermiyor'}; alarmın alınacağı kaynak seçilmedi` : `${g.alarmTani ?? 'Kumanda alarm vermiyor'}` }
      : olcut('alarm-okunuyor', g.alarmTani === null, g.alarmTani === null ? 'Okunuyor' : null, g.alarmTani === null ? null : `Ölçülemiyor: ${g.alarmTani}`),
    olcut('saat-farki', g.saatFarkiSn !== null && Math.abs(g.saatFarkiSn) < E.saatFarkiSn, g.saatFarkiSn === null ? null : `${String(Math.round(g.saatFarkiSn))} sn`,
      g.saatFarkiSn === null ? (g.saatTani ?? 'Kumanda saati okunamadı') : 'Saat farkı eşiğin üstünde'),
    olcut('is-eslesmesi', iseBagli !== null && iseBagli > E.isEslesmesi, iseBagli === null ? null : yuzdeMetni(iseBagli),
      iseBagli === null ? 'Üretim artışı yok' : 'İşe bağlanmayan üretim artışı çok'),
    olcut('uyusmazlik', uyusmayan !== null && uyusmayan < E.uyusmazlik, uyusmayan === null ? null : `${yuzdeMetni(uyusmayan)} · ${String(kayitli.length)} iş`,
      uyusmayan === null ? 'NC programı Proses’te kayıtlı parçada sayaç artışı olan iş yok' : '“Uyuşmuyor” oranı eşiğin üstünde'),
  ];
}

export const ALARM_KAYNAGI_ADI: Record<AlarmKaynagi, string> = { smartes: 'SmartES’ten alınacak', terminal: 'terminalden alınacak' };

// Hazır: her ölçüt tamam; ölçülemeyen ölçüt yalnız başka kaynak seçildiyse geçer.
export const hazirMi = (olcutler: readonly Olcut[], alarmKaynagi: AlarmKaynagi | null): boolean =>
  olcutler.every((o) => o.tamam || (o.olculemez && o.olcut === 'alarm-okunuyor' && alarmKaynagi !== null));

/* ---------------- örnek makine terminali farkı (4289, Risk t1-t2) ---------------- */
export interface TerminalFarki { fark: number | null; tezgah: number | null; terminal: number | null; neden: string | null }
export const SAYAC_SIFIRLANDI = 'Sayaç adım başladıktan sonra sıfırlandı; fark hesaplanamaz, sayımı Üretim Terminali\'nden girin.';
export const SAYAC_OKUNMADI = 'Tezgâh sayacı bu adımda okunmadı; fark hesaplanamaz.';
export const BASKA_MAKINE_PAYI = 'Bu adıma başka makine de sayım yazdı; tezgâh farkı ayrılamaz, sayımı Üretim Terminali\'nden girin.';

// Fark, adımın bu makinede başladığı andan bu yana sayacın üretim artışı (çevrimde parça katıyla) eksi aynı aralıkta adıma yazılmış
// bütün parçalardır (bu makine ve makinesiz satırlar: elle giriş dahil). Gün penceresi kullanılmaz. Sayaç geri gittiyse ya da adıma
// başka makine yazdıysa ya da sayaç hiç okunmadıysa fark yoktur (null, neden); eksi fark olduğu gibi döner, yazılmaz.
export function terminalFarki(g: {
  artislar: readonly Artis[]; baslangic: number; cevrimdeParca: number; makineId: number; sayimlar: readonly { makineId: number | null; adet: number }[];
  okumaVar: boolean;
}): TerminalFarki {
  if (!g.okumaVar) return { fark: null, tezgah: null, terminal: null, neden: SAYAC_OKUNMADI };
  const icerde = g.artislar.filter((a) => a.zaman >= g.baslangic);
  if (icerde.some((a) => a.geriGitti)) return { fark: null, tezgah: null, terminal: null, neden: SAYAC_SIFIRLANDI };
  if (g.sayimlar.some((s) => s.makineId !== null && s.makineId !== g.makineId && s.adet !== 0)) {
    return { fark: null, tezgah: null, terminal: null, neden: BASKA_MAKINE_PAYI };
  }
  const tezgah = icerde.filter((a) => a.uretim).reduce((t, a) => t + a.adet, 0) * g.cevrimdeParca;
  const terminal = g.sayimlar.reduce((t, s) => t + s.adet, 0);
  return { fark: tezgah - terminal, tezgah, terminal, neden: null };
}

// Duruş başı (Risk t5): son örnekler çalışmıyorsa, çalışmayan son dizinin ilk örneğinin anı (sunucunun okuma anı). Tezgâh çalışıyorsa
// ya da örnek yoksa null.
export function durusBasi(ornekler: readonly { zaman: number; durum: string }[]): number | null {
  let bas: number | null = null;
  for (let i = ornekler.length - 1; i >= 0; i -= 1) {
    const o = ornekler[i]!;
    if (o.durum === 'calisiyor') break;
    bas = o.zaman;
  }
  return bas;
}

/* ---------------- Doğrudan kip (4289 D3) ---------------- */
export type SayimYazimiKipi = 'kapali' | 'onayla' | 'dogrudan';
// Tanınmayan ya da yazılmamış değer Onayla'dır (varsayılan, kart 4289 madde 5).
export const sayimYazimiKipi = (deger: string | null): SayimYazimiKipi => (deger === 'dogrudan' || deger === 'kapali' ? deger : 'onayla');

export const DOGRUDAN_BEKLEMELERI = SAYIM_BEKLEMELERI;
export type DogrudanBekleme = (typeof DOGRUDAN_BEKLEMELERI)[number];
// Operatörün Doğrudan kipte "Sayımı onayla" ile yazabildiği beklemeler (Risk d2, s3): ikisinde de karar insanındır.
export const ONAYLA_ACAR: readonly DogrudanBekleme[] = ['buyuk-fark', 'asim'];

// Risk d5: çevrimde parça yanlış girilmişse stok sessizce şişmesin; tek yazımda bundan çok çevrim insan onayına düşer.
export const BUYUK_FARK_CEVRIMI = 20;
// Risk d5: son okuma bu kadar okuma aralığından eskiyse sayaç güncel değildir, yazılmaz.
export const OKUMA_ESKILIGI_ARALIK = 3;

export type DogrudanKarari =
  | { tur: 'yok' }
  | { tur: 'ilerlet'; bit: number }
  | { tur: 'yaz'; adet: number; bit: number }
  | { tur: 'bekle'; bekleme: DogrudanBekleme };

// Risk d8: yazılan, imleçten bu yana yeni üretim artışıyla (A) sunucu farkının (F) küçüğüdür. Operatörün eksi düzeltmesi tur tarafından geri
// eklenmez (A yalnız yeni artış); operatör aynı parçayı elle saydıysa F küçüktür, çift yazılmaz. F sıfır ya da eksiyse artış sayılmış
// demektir: imleç ilerler, yazı olmaz.
export function dogrudanKarari(g: { artislar: readonly Artis[]; cevrimdeParca: number; fark: TerminalFarki }): DogrudanKarari {
  if (g.artislar.some((a) => a.geriGitti)) return { tur: 'bekle', bekleme: 'sayac-sifirlandi' };
  const uretim = g.artislar.filter((a) => a.uretim && a.adet > 0);
  if (uretim.length === 0) return { tur: 'yok' };
  const bit = uretim.reduce((en, a) => Math.max(en, a.zaman), 0);
  const artis = uretim.reduce((t, a) => t + a.adet, 0) * g.cevrimdeParca;
  if (g.fark.fark === null) {
    return { tur: 'bekle', bekleme: g.fark.neden === SAYAC_SIFIRLANDI ? 'sayac-sifirlandi' : g.fark.neden === BASKA_MAKINE_PAYI ? 'baska-makine' : 'okuma-yok' };
  }
  const adet = Math.min(artis, g.fark.fark);
  if (adet <= 0) return { tur: 'ilerlet', bit };
  if (adet > BUYUK_FARK_CEVRIMI * g.cevrimdeParca) return { tur: 'bekle', bekleme: 'buyuk-fark' };
  return { tur: 'yaz', adet, bit };
}

// Risk d6: CORE reddinden sonra 1 dk, ardışık her hatada iki katı, en çok 15 dk beklenir.
export function denemeBeklemesiMs(deneme: number): number {
  return Math.min(15, 2 ** Math.max(0, deneme - 1)) * 60_000;
}

// 4289 D4: iş açılmadan çalışan tezgâh. Tezgâh çalışıyor, son 5 dakikada en az bir üretim artışı var (deneme, ayar, Dryrun sayılmaz),
// okuma taze ve makinede açık iş yok. Başı, makinenin son kullanımının bitişinden (yoksa bakılan pencerenin başından) sonraki ilk
// üretim artışıdır. Uyarı yoksa null.
export const IS_ACILMADAN_PENCERE_MS = 5 * 60_000;
export function isAcilmadan(g: {
  durum: string; okumaTaze: boolean; acikIsVar: boolean; artislar: readonly Artis[]; simdi: number;
}): { bas: number } | null {
  if (g.durum !== 'calisiyor' || !g.okumaTaze || g.acikIsVar) return null;
  const uretim = g.artislar.filter((a) => a.uretim && a.adet > 0 && a.zaman <= g.simdi);
  if (!uretim.some((a) => a.zaman > g.simdi - IS_ACILMADAN_PENCERE_MS)) return null;
  return { bas: Math.min(...uretim.map((a) => a.zaman)) };
}
