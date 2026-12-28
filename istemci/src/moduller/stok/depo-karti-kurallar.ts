import type { FasonIsi, KartSiradaki, KonumTuru, OkutCozCevabi, OkutYeri, RefakatKartSatiri, RefakatPartisi, Teslim } from '#paylasilan/sozlesme/stok.ts';
import { birakilanAdet, fasonBekledigi, fasonEylemleri, type FasonEylemi } from './fason-isi-kurallar.ts';
import { kartEkraniMi } from './kart-ekrani-kurallar.ts';
import { birimliMiktar } from './gorunum.ts';
import { karttanFazla, malzemeKaynaklari, type OkutKaynagi } from './okut-akisi.ts';
import { satirAnahtari, teslimeUygun } from './sepet-kalitesi.ts';

// 5417: depocunun okuttuğu malzeme kartı. Lotun parçaları (yer, parti, statü, kalite) tek listedir; her parça için ne yapılacağı burada
// türer, ekran yalnız çizer.
type MalzemeCevabi = Extract<OkutCozCevabi, { tur: 'malzeme' }>;
export type DepoKartiCevabi = MalzemeCevabi & { refakat: RefakatPartisi; depoKarti: NonNullable<MalzemeCevabi['depoKarti']> };

// Depo işlemi olan kişide açılır. İstasyona atanmış kişi kendi istasyonunun kartını 4704 ekranında görür.
export const depoKartiMi = (c: OkutCozCevabi): c is DepoKartiCevabi =>
  c.tur === 'malzeme' && c.depoKarti !== undefined && c.refakat !== undefined && c.refakat.durum !== 'iptal' && (!c.depoKarti.atanmis || !kartEkraniMi(c));

export interface DepoParcasi {
  anahtar: string; konumId: number; malzemeId: number; yer: string; yerTuru: KonumTuru | null; istasyonId: number | null;
  // Bu yerde iş yapılabilecek miktar: yoldaki düşülmüş, depodaki hammaddede kartın payı.
  miktar: string; yolda: string; yoldaHedefler: readonly string[]; birim: string | null;
  // Aynı yerde hatalı ayrılmış, lotu bölünmemiş miktar: miktar'a girmez, buradan gönderilmez.
  hatali: string;
  // Çubuktan kesilmiş bir parçanın kaç birim olduğu; ekran o parçayı parçayla yazar.
  birAdet?: number | undefined;
  statuId: number | null; kaliteDurumu: RefakatKartSatiri['kaliteDurumu'] | undefined; siradaki: KartSiradaki | null;
  // Buradan gönderilebiliyorsa okutma akışının kaynağı.
  kaynak: OkutKaynagi | null; gelen: Teslim | null;
  // Kartın malzemesi zaten verilmiş; depodaki bu miktar kartın değildir, yine de verilebilir.
  fazla: boolean;
}
const bin = (m: string): number => Math.round(Number(m) * 1000);
const yerAnahtari = (x: { konumId: number; malzemeId: number } & Pick<OkutKaynagi, 'partiId' | 'statuId' | 'kaliteDurumu'>): string =>
  `${String(x.konumId)}-${satirAnahtari({ ...x, kaliteDurumu: x.kaliteDurumu ?? 'serbest' })}`;

export function depoParcalari(c: DepoKartiCevabi): DepoParcasi[] {
  const gelenler = c.gelenler ?? [];
  const kaynaklar = new Map(malzemeKaynaklari(c).map((k, i) => [yerAnahtari({ ...k, konumId: k.yer.konumId }), { k, siradaki: c.yerler[i]!.siradaki ?? null }]));
  const parcalar: DepoParcasi[] = gelenler.map((t) => ({
    anahtar: `t${String(t.id)}`, konumId: t.kaynak.konumId, malzemeId: t.malzemeId, yer: t.kaynak.ad ?? t.kaynak.kod, yerTuru: null, istasyonId: null, miktar: t.miktar, yolda: '0', hatali: '0', yoldaHedefler: [], birim: t.birim ?? c.malzeme.birim,
    statuId: t.statuId, kaliteDurumu: t.kaliteDurumu, siradaki: null, kaynak: null, gelen: t, fazla: false, birAdet: t.birAdet,
  }));
  for (const s of c.kartSatirlari ?? []) {
    const anahtar = yerAnahtari(s);
    const kaynak = kaynaklar.get(anahtar);
    kaynaklar.delete(anahtar);
    const bana = gelenler.filter((t) => t.kaynak.konumId === s.konumId && t.partiId === s.partiId && t.statuId === s.statuId).reduce((n, t) => n + bin(t.miktar), 0);
    const kalan = Math.max(0, bin(s.miktar) - bin(s.yolda)), baskasina = Math.max(0, bin(s.yolda) - bana);
    const hatali = Math.min(kalan, bin(s.hatali ?? '0'));
    // Kalanı olmayan ve tamamı bana gelen satır yukarıdaki teslimin kendisidir.
    if (kaynak === undefined && kalan === 0 && baskasina === 0) continue;
    parcalar.push({
      anahtar, konumId: s.konumId, malzemeId: s.malzemeId, yer: s.konumAd ?? s.konumKod, yerTuru: s.konumTur, istasyonId: s.istasyonId, miktar: kaynak?.k.miktar ?? String((kalan - hatali) / 1000), yolda: String(baskasina / 1000), hatali: String(hatali / 1000), yoldaHedefler: s.yoldaHedefler ?? [],
      birim: s.birim, birAdet: s.birAdet, statuId: s.statuId, kaliteDurumu: s.kaliteDurumu, siradaki: s.siradaki ?? null, kaynak: kaynak?.k ?? null, gelen: null, fazla: karttanFazla(s.konumTur, s.statuId, c.kartKalani),
    });
  }
  for (const [anahtar, { k, siradaki }] of kaynaklar) {
    parcalar.push({
      anahtar, konumId: k.yer.konumId, malzemeId: k.malzemeId, yer: k.yer.ad ?? k.yer.kod, yerTuru: k.yer.tur, istasyonId: k.yer.istasyonId, miktar: k.miktar, yolda: '0', hatali: '0', yoldaHedefler: [], birim: k.birim, birAdet: k.birAdet,
      statuId: k.statuId, kaliteDurumu: k.kaliteDurumu, siradaki, kaynak: k, gelen: null, fazla: karttanFazla(k.yer.tur, k.statuId, c.kartKalani),
    });
  }
  for (const t of c.depoKarti.yoldakiler ?? []) {
    const anahtar = yerAnahtari({ ...t, konumId: t.kaynak.konumId });
    const varOlan = parcalar.find((p) => p.anahtar === anahtar);
    const p = varOlan ?? {
      anahtar, konumId: t.kaynak.konumId, malzemeId: t.malzemeId, yer: t.kaynak.ad ?? t.kaynak.kod, yerTuru: t.kaynak.tur, istasyonId: t.kaynak.istasyonId, miktar: '0', yolda: '0', hatali: '0', yoldaHedefler: [], birim: c.malzeme.birim, birAdet: t.birAdet,
      statuId: t.statuId, kaliteDurumu: t.kaliteDurumu, siradaki: null, kaynak: null, gelen: null, fazla: false,
    };
    p.yolda = String((bin(p.yolda) + bin(t.miktar)) / 1000);
    p.yoldaHedefler = [...new Set([...p.yoldaHedefler, ...(t.hedef === null ? [] : [t.hedef])])];
    if (varOlan === undefined) parcalar.push(p);
  }
  return parcalar;
}

export type DepoEylemi = { tur: 'al' } | { tur: 'teslim-et'; hedef: OkutYeri } | { tur: 'depo-isleri' } | FasonEylemi;
// yanlar: ana düğmenin yanında yapılabilen öteki fason işleri. bilgi: iş bu parçadan ibaret değilse ya da parça bırakılmışsa işin adedi ve yerleri.
export interface ParcaIsi { eylem: DepoEylemi | null; yanlar: readonly FasonEylemi[]; sirada: string | null; siradaYeri: string | null; neden: string | null; bilgi: string | null; baskaYer: boolean }

// Buradan elle gönderilmeyen yerler: firmadaki parça dönüşte mal kabulden, yoldaki alan tarafta alınır.
const ELLE_ALINMAZ: Partial<Record<KonumTuru, string>> = { fason: 'Firmada; dönünce mal kabulde alınır.', hurda: 'Hurda alanında.', yolda: 'Firmaya yolda.' };
const KAPALI_EMIR = { taslak: 'Emir henüz yayında değil.', bitti: 'Emrin üretimi bitti.', iptal: 'Emir iptal.' } as const;
const adimMetni = (a: KartSiradaki['adimlar'][number]): string | null => (a.opNo === null ? null : [`OP ${String(a.opNo)}`, a.ad].filter(Boolean).join(' '));

// Bırakılan parça önce teslim alınır; sevkiyat alanında durmayan önce alana alınır, "Gönder" yanında kalır. Bırakma kendi yerindeki parçanındır:
// başka yerdeki parçada "Teslim al" görülmeyen parçayı aldırırdı.
const FASON_SIRASI: readonly FasonEylemi['ne'][] = ['teslim-al', 'alana-al', 'gonder'];
function fasondaNe(p: DepoParcasi, isler: readonly FasonIsi[], parcalar: readonly DepoParcasi[]): Pick<ParcaIsi, 'eylem' | 'yanlar' | 'siradaYeri' | 'neden' | 'bilgi'> {
  const firmalar = [...new Set(isler.flatMap((i) => (i.nereye === null ? [] : [i.nereye])))];
  const toplam = isler.reduce((t, i) => t + bin(i.miktar ?? '0'), 0);
  // İşin adedi parçadır; stoğu boy ya da kg ile duran parçayla karşılaştırılamaz, o zaman işin adedi yine yazar.
  const ayni = p.birim === isler[0]!.birim ? toplam === bin(p.miktar) : null;
  // Sevkiyat alanındaki parçada alana alma, alan haritada çizili değilse kendisinin, işin başka parçası varsa belki onundur: o zaman öne geçmez.
  // Adet karşılaştırılamıyorsa kartta aynı işin alan dışında duran parçasına bakılır.
  const disarida = (): boolean => parcalar.some((x) => x.yerTuru !== 'sevkiyat' && x.siradaki?.adimlar.some((a) => isler.some((i) => i.isEmriId === a.isEmriId)));
  const alanaSonra = p.yerTuru === 'sevkiyat' && (ayni === false || (ayni === null && disarida()));
  const sira = (e: FasonEylemi): number => (e.ne === 'alana-al' && alanaSonra ? FASON_SIRASI.length : FASON_SIRASI.indexOf(e.ne));
  // Hepsi bırakılmış parçada alana alma teslim almadır; satırdaki "Sevkiyat alanına al" işin başka yerdeki parçasınındır.
  const hepsiBirakilmis = (i: FasonIsi): boolean => p.birim === i.birim && birakilanAdet(i, p.konumId) * 1000 >= bin(p.miktar);
  const cikar = (e: FasonEylemi): boolean => (e.ne === 'teslim-al' ? birakilanAdet(e.is, p.konumId) > 0 : e.ne !== 'alana-al' || !hepsiBirakilmis(e.is));
  const [eylem = null, ...yanlar] = isler.flatMap(fasonEylemleri).filter(cikar).sort((a, b) => sira(a) - sira(b));
  const yerler = isler.flatMap((i) => i.nereden ?? []).join(' · ');
  return {
    eylem, yanlar, siradaYeri: firmalar.length === 0 ? 'Fason' : `Fason: ${firmalar.join(' / ')}`,
    neden: [...new Set(isler.flatMap((i) => fasonBekledigi(i) ?? (eylem === null ? [i.durum] : [])))].join(' ') || null,
    bilgi: toplam > 0 && ayni !== true ? `Bu iş için bekleyen: ${birimliMiktar(String(toplam / 1000), isler[0]!.birim)}. ${yerler}` : isler.some((i) => i.birakilan !== undefined) ? yerler : null,
  };
}

// Tek ana iş, yapılamıyorsa tek satır neden. fasoncu: Depo işleri'nden fasona gönderebilen. fasonIsleri boşsa bekleyen iş
// yok demek değildir (okunamamış olabilir): Depo işleri'ne yollanır. parcalar: kartın bütün parçaları.
export function parcaIsi(p: DepoParcasi, k: { emirDurumu: DepoKartiCevabi['depoKarti']['emirDurumu']; engel: string | null; fasoncu: boolean; fasonIsleri?: readonly FasonIsi[]; parcalar?: readonly DepoParcasi[] }): ParcaIsi {
  if (p.gelen) return { eylem: { tur: 'al' }, yanlar: [], bilgi: null, sirada: null, siradaYeri: p.gelen.hedef.ad ?? p.gelen.hedef.kod, neden: null, baskaYer: false };
  const adimlar = p.siradaki?.adimlar ?? [];
  const a = adimlar.length === 1 ? adimlar[0]! : null;
  const burada = a !== null && a.istasyon !== null && a.istasyon.id === p.istasyonId;
  const bitti = p.siradaki?.neden === 'bitti';
  const sirada = bitti ? 'Adımlar bitti' : adimlar.map(adimMetni).filter((x) => x !== null).join(' ya da ') || a?.istasyon?.ad || null;
  const ortak = { yanlar: [], bilgi: null, sirada, siradaYeri: a === null ? null : burada ? 'Burada işlenecek' : a.fason ? 'Fason' : a.istasyon?.ad ?? null };
  const dur = (neden: string | null, baskaYer = false): ParcaIsi => ({ ...ortak, eylem: null, neden, baskaYer });
  if (k.engel !== null) return dur(k.engel);
  if (!teslimeUygun(p)) return dur(p.kaliteDurumu === 'red' ? 'Kalitece reddedildi; gönderilmez.' : 'Kalite kararı bekliyor; karar verilince gönderilir.');
  const elle = p.yerTuru === null ? undefined : ELLE_ALINMAZ[p.yerTuru];
  if (elle !== undefined) return dur(elle);
  // Hatalının sıradaki adımı yoktur; "Burada işlenecek" yazsaydı işlenirdi.
  if (Number(p.miktar) <= 0 && Number(p.hatali) > 0) return { ...dur('Hatalı ayrıldı; gönderilmez, kaliteye teslim edilir.'), sirada: null, siradaYeri: null };
  if (Number(p.miktar) <= 0) return dur(Number(p.yolda) > 0 ? `Yolda${p.yoldaHedefler.length > 0 ? `: ${p.yoldaHedefler.join(', ')}` : ''}; alıcı bekleniyor.` : null);
  const acikEmir = k.emirDurumu !== 'taslak' && k.emirDurumu !== 'bitti' && k.emirDurumu !== 'iptal';
  const fasonIsleri = a?.fason === true && a.isEmriId !== undefined && acikEmir && !p.fazla ? (k.fasonIsleri ?? []).filter((i) => i.isEmriId === a.isEmriId) : [];
  if (fasonIsleri.length > 0) return { ...ortak, ...fasondaNe(p, fasonIsleri, k.parcalar ?? []), baskaYer: p.kaynak !== null };
  if (p.kaynak === null) return dur('Buradan bu düğmeyle gönderilmez; "Kart, lot ve diğer işlemler" altındaki kart satırlarından alınır.');
  if (p.siradaki?.neden === 'artan') return dur(p.istasyonId === null ? 'Artan malzeme; onu alan adımlar bitti.' : 'Artan malzeme; depoya koyun.', true);
  if (bitti) return dur('Depoda bir göze koymak için "Başka yere koy".', true);
  if (k.emirDurumu === 'taslak' || k.emirDurumu === 'bitti' || k.emirDurumu === 'iptal') return dur(KAPALI_EMIR[k.emirDurumu], true);
  if (adimlar.length > 1) return dur('Sırada birden çok adım var; yeri siz seçin.', true);
  if (a === null) return dur('Sıradaki yer belli değil; yeri siz seçin.', true);
  if (burada) return dur(null, true);
  const fazla = p.fazla ? 'Kartın malzemesi verilmiş; buradaki kartın payı değil.' : null;
  if (a.istasyon !== null) return { ...ortak, eylem: { tur: 'teslim-et', hedef: { konumId: 0, kod: a.istasyon.kod, ad: a.istasyon.ad, tur: 'istasyon', istasyonId: a.istasyon.id } }, neden: fazla, baskaYer: true };
  if (a.fason) return k.fasoncu ? { ...ortak, eylem: { tur: 'depo-isleri' }, neden: fazla, baskaYer: true } : dur("Fasona Depo işleri'nden gönderilir; bunun için fason yetkisi gerekir.", true);
  return dur('Bu adımın istasyonu seçilmemiş.', true);
}

// İş yapılabilecek tek parça kendiliğinden seçilir; birden çoksa ya da kişinin seçtiği artık yoksa sorulur (başka parçaya geçilmez).
export function secilenParca<T extends { p: DepoParcasi; is: ParcaIsi }>(l: readonly T[], secili: string | null): T | null {
  if (secili !== null) return l.find((x) => x.p.anahtar === secili) ?? null;
  const isli = l.filter((x) => x.is.eylem !== null && !x.p.fazla);
  return isli.length === 1 ? isli[0]! : isli.length === 0 && l.length === 1 ? l[0]! : null;
}
