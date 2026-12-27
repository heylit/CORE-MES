import { IZIN_BASAMAK_ADI } from '#paylasilan/izin-basamaklari.ts';
import type { IzinOnayDurumu } from '#paylasilan/sozlesme/ik.ts';
import { izinIcerigiDegistiMi } from '../kurallar.ts';
import type { Govde } from '../kurallar.ts';

/* İzin talebinin üç onayı (4879-2 c): 1 birim sorumlusu, 2 Genel Müdür Yardımcısı, 3 İnsan Kaynakları. Onaycı kayda yazılmaz, her okumada
   buradan hesaplanır: sorumlu değişince, ayrılınca ya da rolü alınınca talep yenisine geçer. */

export const BASAMAKLAR = [1, 2, 3] as const;
export type Basamak = (typeof BASAMAKLAR)[number];
// Kişi, kendi adına ya da vekaleten, aynı talepte en çok iki basamağı kapatır; üçü tek kişiye kalmaz.
export const KISI_BASAMAK_SINIRI = 2;

export interface OnaySatiri {
  basamak: Basamak;
  sonuc: 'onay' | 'gecildi' | 'ret' | 'dustu';
  // Onaylananın içeriği (empId, tur, baslangic, bitis, gun).
  icerik: Govde;
  kisiId: number;
  vekaletId: number | null;
  zaman: string;
}

export interface OnayDuzeni {
  personeller: readonly Govde[];
  departmanlar: readonly Govde[];
  genelMudurYardimcilari: readonly number[];
  genelMudurler: readonly number[];
  // İş merkezi kapsamı izin sahibini içeren İK yetkilileri.
  ik: (empId: string) => readonly number[];
  // İzin onayı işlemini kendisi taşıyan etkin kullanıcılar.
  yetkili: ReadonlySet<number>;
  vekaletler: readonly { id: number; verenId: number; vekilId: number }[];
}

export interface Onayci { kisiId: number; vekaletId: number | null }
export interface OnayAkisi {
  // Talebin bugünkü içeriği için sayılan satırlar, basamak sırasıyla.
  gecerli: readonly OnaySatiri[];
  // Kararı beklenen basamak; üçü de kapandıysa null.
  sirada: Basamak | null;
  // Birinci basamak onaycısı olmadığı için geçiliyor.
  birinciGeciliyor: boolean;
  onaycilar: readonly Onayci[];
}

const metin = (v: unknown): string => (typeof v === 'string' ? v : '');
const kisiNo = (p: Govde | undefined): number | null => (typeof p?.['kisiId'] === 'number' ? p['kisiId'] : null);
const personelBul = (d: OnayDuzeni, id: unknown): Govde | undefined => (metin(id) === '' ? undefined : d.personeller.find((p) => p['id'] === id));

// Onay yalnız gördüğü içerik için sayılır: kayıt hangi yoldan değişirse değişsin eski içeriğe verilen onay yok hükmündedir. "dustu" satırı
// ondan öncekileri, içerik sonradan eski haline dönse de, düşürür.
export function gecerliOnaylar(satirlar: readonly OnaySatiri[], izin: Govde): OnaySatiri[] {
  const son = satirlar.findLastIndex((s) => s.sonuc === 'dustu');
  const sayilan = satirlar.slice(son + 1).filter((s) => !izinIcerigiDegistiMi(s.icerik, izin));
  const sonuc: OnaySatiri[] = [];
  for (const b of BASAMAKLAR) {
    const s = sayilan.find((x) => x.basamak === b);
    if (s === undefined) break;
    sonuc.push(s);
  }
  return sonuc;
}

// Listenin "Onaylayan" sütunu: onayı tamamlanmış izinde basamakların onayları (geçilen basamak onay değildir). Basamağı eksik onaylı izin tek
// kararla kapanmıştır (eski kayıt, İK'nın doğrudan yazdığı izin): onaylayan karar verendir, saati tutulmaz. Bekleyen ve reddedilen izinde yok.
export function izinOnaylayanlari(
  izin: Govde, satirlar: readonly OnaySatiri[], kararVerenId: number | null,
): { kisiId: number; zaman: string | null; vekaletId: number | null; ne: string | null }[] {
  if (izin['durum'] !== 'Onaylandı' && izin['durum'] !== 'İptal') return [];
  const gecerli = gecerliOnaylar(satirlar, izin);
  if (gecerli.length === BASAMAKLAR.length && gecerli.every((s) => s.sonuc !== 'ret')) {
    return gecerli.filter((s) => s.sonuc === 'onay').map((s) => ({ kisiId: s.kisiId, zaman: s.zaman, vekaletId: s.vekaletId, ne: IZIN_BASAMAK_ADI[s.basamak] ?? null }));
  }
  return izin['durum'] === 'İptal' || kararVerenId === null ? [] : [{ kisiId: kararVerenId, zaman: null, vekaletId: null, ne: null }];
}

const birimSorumlusuMu = (d: OnayDuzeni, empId: string): boolean => d.departmanlar.some((b) => b['yoneticiId'] === empId);

// Basamağın asıl onaycıları ve yedeği. İsteyen birim sorumlusu ya da üst yönetimdense ilk onay geçilir; kendi yerine üstü onaylar (4879-3 a).
function adaylar(basamak: Basamak, empId: string, d: OnayDuzeni): { asil: readonly number[]; yedek: readonly number[] } {
  const isteyen = personelBul(d, empId);
  const isteyenKisi = kisiNo(isteyen);
  const yardimci = isteyenKisi !== null && d.genelMudurYardimcilari.includes(isteyenKisi);
  const mudur = isteyenKisi !== null && d.genelMudurler.includes(isteyenKisi);
  if (basamak === 1) {
    if (yardimci || mudur || birimSorumlusuMu(d, empId)) return { asil: [], yedek: [] };
    const birim = d.departmanlar.find((b) => b['id'] === isteyen?.['departmanId']);
    for (const id of [isteyen?.['yoneticiId'], birim?.['yoneticiId']]) {
      const sorumlu = personelBul(d, id);
      const kisi = metin(sorumlu?.['cikisTarihi']) === '' ? kisiNo(sorumlu) : null;
      if (kisi !== null && kisi !== isteyenKisi && d.yetkili.has(kisi)) return { asil: [kisi], yedek: [] };
    }
    return { asil: [], yedek: [] };
  }
  if (basamak === 2) return { asil: yardimci ? d.genelMudurler : d.genelMudurYardimcilari, yedek: d.genelMudurler };
  return { asil: d.ik(empId), yedek: d.genelMudurler };
}

export function basamakOnaycilari(basamak: Basamak, empId: string, gecerli: readonly OnaySatiri[], d: OnayDuzeni): Onayci[] {
  const isteyenKisi = kisiNo(personelBul(d, empId));
  const kapattigi = (kisi: number): number => gecerli.filter((s) => s.sonuc === 'onay' && s.kisiId === kisi).length;
  const uygun = (kisi: number): boolean => kisi !== isteyenKisi && d.yetkili.has(kisi) && kapattigi(kisi) < KISI_BASAMAK_SINIRI;
  const a = adaylar(basamak, empId, d);
  const asil = a.asil.filter(uygun);
  const yedek = a.yedek.filter(uygun);
  // Asıl onaycının vekili izni isteyenin kendisiyse talep yedekte de görünür: asıl onaycı büyük olasılıkla yoktur.
  const vekilIsteyen = d.vekaletler.some((v) => v.vekilId === isteyenKisi && asil.includes(v.verenId));
  const kendi = [...new Set(asil.length === 0 ? yedek : vekilIsteyen ? [...asil, ...yedek] : asil)];
  const sonuc: Onayci[] = kendi.map((kisiId) => ({ kisiId, vekaletId: null }));
  for (const v of d.vekaletler) {
    if (kendi.includes(v.verenId) && uygun(v.vekilId) && !sonuc.some((o) => o.kisiId === v.vekilId)) sonuc.push({ kisiId: v.vekilId, vekaletId: v.id });
  }
  return sonuc;
}

export function onayAkisi(izin: Govde, satirlar: readonly OnaySatiri[], d: OnayDuzeni): OnayAkisi {
  return akisKur(metin(izin['empId']), gecerliOnaylar(satirlar, izin), d);
}

function akisKur(empId: string, gecerli: readonly OnaySatiri[], d: OnayDuzeni): OnayAkisi {
  const ilk = BASAMAKLAR.find((b) => !gecerli.some((s) => s.basamak === b)) ?? null;
  if (ilk === null || gecerli.some((s) => s.sonuc === 'ret')) return { gecerli, sirada: null, birinciGeciliyor: false, onaycilar: [] };
  const onaycilar = basamakOnaycilari(ilk, empId, gecerli, d);
  if (ilk === 1 && onaycilar.length === 0) return { gecerli, sirada: 2, birinciGeciliyor: true, onaycilar: basamakOnaycilari(2, empId, gecerli, d) };
  return { gecerli, sirada: ilk, birinciGeciliyor: false, onaycilar };
}

export interface OnayAdimi { yazilacak: Omit<OnaySatiri, 'zaman'>[]; durum: 'Beklemede' | 'Onaylandı' | 'Reddedildi'; sonraki: OnayAkisi }

// Kişinin kararı. Kişi art arda gelen basamakların da onaycısıysa bir kez onaylar, basamakların hepsi kapanır; kayıtta her biri ayrı yazar.
// Sıra kişide değilse null.
export function kararAdimi(izin: Govde, akis: OnayAkisi, kisiId: number, karar: 'Onaylandı' | 'Reddedildi', d: OnayDuzeni): OnayAdimi | null {
  const empId = metin(izin['empId']);
  const benim = akis.onaycilar.find((o) => o.kisiId === kisiId);
  if (akis.sirada === null || benim === undefined) return null;
  const satir = (basamak: Basamak, sonuc: OnaySatiri['sonuc'], vekaletId: number | null): Omit<OnaySatiri, 'zaman'> => ({ basamak, sonuc, icerik: izin, kisiId, vekaletId });
  const yazilacak = akis.birinciGeciliyor ? [satir(1, 'gecildi', null)] : [];
  if (karar === 'Reddedildi') return { yazilacak: [...yazilacak, satir(akis.sirada, 'ret', benim.vekaletId)], durum: 'Reddedildi', sonraki: { ...akis, sirada: null, onaycilar: [] } };
  let simdi: OnayAkisi = akis;
  let ben: Onayci | undefined = benim;
  while (simdi.sirada !== null && ben !== undefined) {
    yazilacak.push(satir(simdi.sirada, 'onay', ben.vekaletId));
    simdi = akisKur(empId, [...akis.gecerli, ...yazilacak.map((s) => ({ ...s, zaman: '' }))], d);
    ben = simdi.onaycilar.find((o) => o.kisiId === kisiId);
  }
  return { yazilacak, durum: simdi.sirada === null ? 'Onaylandı' : 'Beklemede', sonraki: simdi };
}

// Ekranın gösterdiği üç basamak. Tek kararla kapanmış eski kayıtta tamamlanmayan basamak "beklemiyor" kalır, tamamlanmış sayılmaz.
export function basamakDurumlari(akis: OnayAkisi, bekliyor: boolean): { no: Basamak; durum: IzinOnayDurumu; satir: OnaySatiri | null }[] {
  return BASAMAKLAR.map((no) => {
    const satir = akis.gecerli.find((s) => s.basamak === no) ?? null;
    if (satir !== null) return { no, durum: satir.sonuc === 'dustu' ? 'beklemiyor' : satir.sonuc, satir };
    if (!bekliyor) return { no, durum: 'beklemiyor', satir };
    if (no === 1 && akis.birinciGeciliyor) return { no, durum: 'gecildi', satir };
    return { no, durum: no === akis.sirada ? 'sirada' : 'bekliyor', satir };
  });
}

// İK'nın düzeltmesi gereken tanım eksiği: onaycısı bulunamayan talep ve birim sorumlusu tanımlı olmadığı için geçilen ilk onay.
export function onayEksigi(empId: string, akis: OnayAkisi, d: OnayDuzeni): 'onayci' | 'sorumlu' | null {
  if (akis.sirada === null) return null;
  if (akis.onaycilar.length === 0) return 'onayci';
  const kisi = kisiNo(personelBul(d, empId));
  const ustu = kisi !== null && (d.genelMudurYardimcilari.includes(kisi) || d.genelMudurler.includes(kisi));
  return akis.birinciGeciliyor && !ustu && !birimSorumlusuMu(d, empId) ? 'sorumlu' : null;
}

// Aynı birimden (aynı departman ya da aynı yönetici) bu tarihlerde izinli olanlar ya da izin isteyenler.
export function birlikteIzinliler(izin: Govde, izinler: readonly Govde[], personeller: readonly Govde[]): { ad: string; bekliyor: boolean }[] {
  const ben = personeller.find((p) => p['id'] === izin['empId']);
  if (ben === undefined) return [];
  const ayni = (p: Govde): boolean => (['departmanId', 'yoneticiId'] as const).some((a) => metin(p[a]) !== '' && p[a] === ben[a]);
  return izinler.flatMap((l) => {
    const p = personeller.find((x) => x['id'] === l['empId']);
    const kesisir = metin(l['baslangic']) <= metin(izin['bitis']) && metin(l['bitis']) >= metin(izin['baslangic']);
    if (p === undefined || p === ben || !kesisir || !ayni(p) || (l['durum'] !== 'Beklemede' && l['durum'] !== 'Onaylandı')) return [];
    return [{ ad: `${metin(p['ad'])} ${metin(p['soyad'])}`.trim(), bekliyor: l['durum'] === 'Beklemede' }];
  });
}
