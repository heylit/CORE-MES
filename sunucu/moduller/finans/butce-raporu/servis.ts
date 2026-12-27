import type { Db } from '#cekirdek/db.ts';
import { gecersiz, yetkiYok } from '#cekirdek/hata.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { KAT, kategoriKalemi, type KategoriKodu } from '#paylasilan/finans-motor/donustur.ts';
import { catInfo } from '#paylasilan/finans-motor/motor.ts';
import { BUTCE_DISI_KATEGORILER } from '#paylasilan/sozlesme/finans.ts';
import { NOT_KAYDI_SINIRI, type ButceRaporuCevabi, type ButceRaporuKapsami, type YilButcesiCevabi, type YilButcesiKalemi } from '#paylasilan/sozlesme/yil-butcesi.ts';
import { kisiAdlari } from '../../kisiler/disari.ts';
import { firmaAdlari } from '../../musteri-tedarikci/disari.ts';
import { butceninTamaminiGorurMu } from '../kurallar.ts';
import { enErkenAy } from '../yil-butcesi/kurallar.ts';
import { birimler, yilButcesi } from '../yil-butcesi/servis.ts';
import { hucreler, onayliYillar } from '../yil-butcesi/sorgular.ts';
import { alimDagilimi, type AlimDagilimi } from './alim-dagilimi.ts';
import { baglananYili, gerceklesmeRaporu, gideriBol, nedenBekleyenler, raporKapsami, satirinNotu, type BaglananPayi, type GiderPayi, type Kapsam, type Rapor, type RaporSatiri, type SapmaNotuKaydi } from './kurallar.ts';
import * as sorgular from './sorgular.ts';

const kurus = (t: string): number => Math.round(Number(t) * 100);
const tl = (k: number): string => (k / 100).toFixed(2);
const tlVarsa = (k: number | null): string | null => (k === null ? null : tl(k));
const butceDisi = (kategori: string): boolean => (BUTCE_DISI_KATEGORILER as readonly string[]).includes(kategori);

type SatirNotu = ButceRaporuCevabi['satirlar'][number]['sapmaNotu'];
function satirCevabi(s: RaporSatiri, sapmaNotu: SatirNotu): NonNullable<ButceRaporuCevabi['giderToplami']> {
  return {
    kalem: s.kalem, ay: { butce: tlVarsa(s.ay.butce), gerceklesen: tl(s.ay.gerceklesen), sapma: tlVarsa(s.ay.sapma) },
    birikimli: { butce: tlVarsa(s.birikimli.butce), gerceklesen: tl(s.birikimli.gerceklesen), sapma: tlVarsa(s.birikimli.sapma), oran: s.birikimli.oran, sinirAsildi: s.birikimli.sinirAsildi },
    baglanan: tl(s.baglanan), yillikButce: tlVarsa(s.yillikButce), tahmin: tl(s.tahmin), butcesizAy: s.butcesizAy, sapmaNotu,
  };
}

// Departmanın yöneticisi İK'dadır; finans İK'yı ithal etmez, kablolamadan gelir.
export type YonetilenBirimCozucusu = (db: Db, kisiId: number) => Promise<{ no: number; ad: string }[]>;
let yonetilenCozucu: YonetilenBirimCozucusu | null = null;
export const yonetilenBirimCozucusuKaydet = (c: YonetilenBirimCozucusu | null): void => { yonetilenCozucu = c; };
export async function raporKapsamiOku(db: Db, k: Kullanici): Promise<ButceRaporuKapsami> {
  if (butceninTamaminiGorurMu(k.islemler)) return { tam: true, birimler: await birimler(db) };
  return { tam: false, birimler: yonetilenCozucu === null ? [] : await yonetilenCozucu(db, k.id) };
}
const BIRIM_KAPALI = 'Bu birimin bütçe sonucunu görme yetkiniz yok; birim müdürü yalnız kendi birimini görür.';
async function kapsamAl(db: Db, k: Kullanici, istenen: Kapsam['birim'] | undefined): Promise<{ goren: ButceRaporuKapsami; kapsam: Kapsam }> {
  const goren = await raporKapsamiOku(db, k);
  const kapsam = raporKapsami({ tam: goren.tam, birimler: goren.birimler.map((x) => x.no) }, istenen);
  if (kapsam === null) throw yetkiYok(BIRIM_KAPALI);
  return { goren, kapsam };
}
// Nedeni bütçeyi giren her birime, müdür yalnız kendi birimine yazar; onaylayan okur.
const notYazarMi = (goren: ButceRaporuKapsami, k: Kullanici): boolean => !goren.tam || k.islemler.includes('finans.butce-yaz');

// Yılın kâr zarara giren gider belgeleri birim ve kaleme bölünmüş; bütçe raporu ve satın alma onayının bütçe denetimi aynı hesabı okur.
export function belgeGiderleri(belgeler: readonly sorgular.YilBelgesi[], dagilim: Pick<AlimDagilimi, 'paylar'>): { belge: sorgular.YilBelgesi; siparisten: boolean; paylar: GiderPayi[] }[] {
  return belgeler.flatMap((b) => {
    if (b.yon !== 'gider' || butceDisi(b.kategori)) return [];
    const d = dagilim.paylar.get(b.asilId) ?? null;
    return [{ belge: b, siparisten: d?.kaynak === 'siparis' || d?.kaynak === 'kismi', paylar: gideriBol({ ...b, kalem: b.kalem ?? kategoriKalemi(b.kategori), dagilim: d }) }];
  });
}

interface Donem { yil: number; ay: number; bugun: string }
// Yılın bütün kaydı bir kez okunur; hangi kapsamın raporu olduğunu `rapor` seçer.
async function yilinVerisi(db: Db, g: Donem, butceId: number) {
  const dagilim = await alimDagilimi(db, g.bugun);
  const belgeler = await sorgular.yilBelgeleri(db, g.yil);
  const gider = belgeGiderleri(belgeler, dagilim), giderler = gider.flatMap((x) => x.paylar), dagitilanlar = gider.filter((x) => x.siparisten);
  const gelirler: { ay: number; kurus: number }[] = [];
  for (const b of belgeler) {
    if (b.yon !== 'gelir' || !catInfo('gelir', KAT[b.kategori as KategoriKodu]).satis) continue;
    const [p] = gideriBol({ ...b, kalem: null, dagilim: null });
    if (p) gelirler.push({ ay: p.ay, kurus: p.kurus });
  }
  const yilinBaglananlari = dagilim.baglananlar.filter((x) => baglananYili(x, g.bugun) === g.yil);
  const baglananlar: BaglananPayi[] = yilinBaglananlari.flatMap((x) => (x.durum === 'acik' && x.tl !== null ? [{ birimNo: x.birimNo, kalem: x.kalem, kurus: x.tl }] : []));
  const butce = (await hucreler(db, butceId)).map((h) => ({ birimNo: h.birimNo, kalem: h.kalem, ay: h.ay, kurus: kurus(h.tutar) }));
  return { dagilim, belgeler, dagitilanlar, giderler, yilinBaglananlari, rapor: (kapsam: Kapsam): Rapor => gerceklesmeRaporu({ ...g, kapsam, giderler, gelirler, baglananlar, butce }) };
}

type NotKaydi = ButceRaporuCevabi['notKayitlari'][number];
interface NottakiKayit { firmaId: number | null; no: string | null; tarih: string | null; kurus: number | null }
async function notKayitlari(db: Db, notlar: readonly (readonly [NotKaydi['not'], readonly NottakiKayit[]])[]): Promise<NotKaydi[]> {
  const secilen = notlar.map(([not, l]) => [not, [...l].sort((a, b) => (b.kurus ?? 0) - (a.kurus ?? 0)).slice(0, NOT_KAYDI_SINIRI)] as const);
  const firmalar = await firmaAdlari(db, [...new Set(secilen.flatMap(([, l]) => l.flatMap((x) => (x.firmaId === null ? [] : [x.firmaId]))))]);
  return secilen.flatMap(([not, l]) => l.map((x) => ({ not, no: x.no, firma: x.firmaId === null ? null : firmalar.get(x.firmaId) ?? null, tarih: x.tarih, tutar: tlVarsa(x.kurus) })));
}

type OkunanNot = sorgular.SapmaNotuSatiri & SapmaNotuKaydi;
const notlariOku = async (db: Db, g: Donem): Promise<OkunanNot[]> =>
  (await sorgular.sapmaNotlari(db, g.yil, g.ay)).map((n) => ({ ...n, butceKurus: kurus(n.butce), gerceklesenKurus: kurus(n.gerceklesen) }));

export async function butceRaporu(db: Db, k: Kullanici, g: Donem & { birim: Kapsam['birim'] | undefined }): Promise<ButceRaporuCevabi> {
  const { goren, kapsam } = await kapsamAl(db, k, g.birim);
  const onayli = (await onayliYillar(db)).find((y) => y.yil === g.yil);
  const bas = { yil: g.yil, ay: g.ay, birim: kapsam.birim, personelHaric: !kapsam.personel, notYazar: notYazarMi(goren, k), birimler: goren.birimler };
  if (onayli === undefined) return { ...bas, kaynak: null, satirlar: [], giderToplami: null, notlar: null, notKayitlari: [], nedenBekleyen: [] };

  const v = await yilinVerisi(db, g, onayli.id);
  const kapsamda = (birimNo: number | null): boolean => kapsam.birim === 'hepsi' || birimNo === kapsam.birim;
  const icindeki = v.yilinBaglananlari.filter((x) => kapsamda(x.birimNo)), sonraki = v.dagilim.baglananlar.filter((x) => baglananYili(x, g.bugun) > g.yil && kapsamda(x.birimNo));
  const eski = icindeki.filter((x) => x.durum === 'faturasi_baglanmamis'), eksik = icindeki.filter((x) => x.faturasiEksik);
  const acikFirmalar = new Set(v.yilinBaglananlari.filter((x) => x.durum === 'acik').map((x) => x.firmaId));
  const bagsiz = v.belgeler.filter((b) => !b.iade && !b.siparisli && b.kategori === 'mal_alimi' && b.firmaId !== null && acikFirmalar.has(b.firmaId) && b.ay <= g.ay && kapsamda(b.birimNo) && (kapsam.personel || b.kalem !== 'personel'));
  const dagitilan = v.dagitilanlar.filter((d) => d.belge.ay <= g.ay && d.paylar.some((p) => kapsamda(p.birimNo)));
  const belgeKaydi = (b: sorgular.YilBelgesi): NottakiKayit => ({ firmaId: b.firmaId, no: b.belgeNo, tarih: b.tarih, kurus: gideriBol({ ...b, dagilim: null })[0]?.kurus ?? 0 });
  const siparisKaydi = (x: (typeof icindeki)[number]): NottakiKayit => ({ firmaId: x.firmaId, no: x.siparisNo, tarih: x.termin, kurus: x.tl });
  const kursuz = icindeki.filter((x) => x.tl === null);
  // Bir sipariş satırının iki kaydı olabilir (tedarikçiye ve başkasına ödenen); notta satır sayılır.
  const satirSayisi = (l: typeof icindeki): number => new Set(l.map((x) => x.satirId)).size;

  const r = v.rapor(kapsam), notlar = await notlariOku(db, g);
  const adlar = await kisiAdlari(db, notlar.map((n) => n.kisiId));
  const satirNotu = (s: RaporSatiri): SatirNotu => {
    const n = satirinNotu(notlar, kapsam.birim, g.ay, s);
    return n && { ay: n.ay, neden: n.neden, onlem: n.onlem, butce: n.butce, gerceklesen: n.gerceklesen, kisi: { id: n.kisiId, ad: adlar.get(n.kisiId) ?? null }, zaman: n.zaman, eskiTutar: n.eskiTutar };
  };
  const altKapsamlar: Kapsam['birim'][] = kapsam.birim === 'hepsi' ? ['hepsi', null, ...goren.birimler.map((x) => x.no)] : [kapsam.birim];
  return {
    ...bas, kaynak: { surumNo: onayli.surumNo, onay: onayli.onay }, satirlar: r.satirlar.map((s) => satirCevabi(s, satirNotu(s))), giderToplami: satirCevabi(r.giderToplami, null),
    notlar: {
      siparistenDagitilan: dagitilan.length,
      siparisiBagsiz: { adet: bagsiz.length, tutar: tl(bagsiz.reduce((t, b) => t + gideriBol({ ...b, dagilim: null })[0]!.kurus, 0)) },
      faturasiBaglanmamis: { adet: eski.length, tutar: tl(eski.reduce((t, x) => t + (x.tl ?? 0), 0)) },
      faturasiEksik: { adet: eksik.length, tutar: tl(eksik.reduce((t, x) => t + (x.tl ?? 0), 0)) },
      sonrakiYil: { adet: satirSayisi(sonraki), tutar: tl(sonraki.reduce((t, x) => t + (x.tl ?? 0), 0)) },
      hesaplanamayan: satirSayisi(kursuz), yaklasik: icindeki.filter((x) => x.tl !== null && x.yaklasik).length,
      eslenmemisBirim: kapsamda(null) ? v.dagilim.eslenmemisBirim : 0,
    },
    notKayitlari: goren.tam ? await notKayitlari(db, [
      ['siparistenDagitilan', dagitilan.map((d) => belgeKaydi(d.belge))], ['siparisiBagsiz', bagsiz.map(belgeKaydi)],
      ['faturasiEksik', eksik.map(siparisKaydi)], ['faturasiBaglanmamis', eski.map(siparisKaydi)], ['sonrakiYil', sonraki.map(siparisKaydi)], ['hesaplanamayan', kursuz.map(siparisKaydi)],
    ]) : [],
    nedenBekleyen: altKapsamlar.flatMap((birim) => nedenBekleyenler(birim === kapsam.birim ? r.satirlar : v.rapor({ ...kapsam, birim }).satirlar, notlar, birim, g.ay)),
  };
}

// Tutarları kişi yollamaz: not, kaydedildiği andaki rapora yazılır.
export async function sapmaNotuYaz(db: Db, k: Kullanici, g: Donem & { birim: Kapsam['birim']; kalem: YilButcesiKalemi; neden: string; onlem: string | null }): Promise<{ id: number }> {
  const { goren, kapsam } = await kapsamAl(db, k, g.birim);
  if (!notYazarMi(goren, k)) throw yetkiYok('Sapma nedenini bütçeyi giren ya da birimin müdürü yazar.');
  if (!kapsam.personel && g.kalem === 'personel') throw yetkiYok('Personel kaleminin nedenini yalnız bütçeyi giren yazar.');
  const onayli = (await onayliYillar(db)).find((y) => y.yil === g.yil);
  if (onayli === undefined) throw gecersiz(`${g.yil} için onaylı yıl bütçesi yok.`);
  const satir = (await yilinVerisi(db, g, onayli.id)).rapor(kapsam).satirlar.find((s) => s.kalem === g.kalem);
  if (!satir || !satir.birikimli.sinirAsildi || satir.birikimli.butce === null) throw gecersiz('Bu kalem artık sınırı aşmıyor; sayfayı yenileyin.');
  return (await sorgular.sapmaNotuEkle(db, { ...g, butceId: onayli.id, butce: tl(satir.birikimli.butce), gerceklesen: tl(satir.birikimli.gerceklesen) }, k.id))!;
}

// Bütçesi değiştirilen birim ve kalemin yıl içinde kullanılmış tutarı: gerçekleşen ve bağlanan, raporla aynı kayıtlardan. Faturası
// gecikmiş teslim de sayılır, parası harcanmıştır.
export async function yilButcesiGorunumu(db: Db, yil: number, surumNo: number | undefined, bugun: string): Promise<YilButcesiCevabi> {
  const g = { ...await yilButcesi(db, yil, surumNo), degisebilenIlkAy: enErkenAy(yil, bugun) };
  const acikDegisiklik = g.butce !== null && g.butce.tur !== 'ilk' && (g.butce.durum === 'taslak' || g.butce.durum === 'onayda');
  if (!acikDegisiklik) return { ...g, kullanilan: [] };
  const v = await yilinVerisi(db, { yil, ay: 12, bugun }, g.butce!.id);
  const toplam = new Map<string, Omit<GiderPayi, 'ay'>>();
  for (const x of [...v.giderler, ...v.yilinBaglananlari.map((b) => ({ birimNo: b.birimNo, kalem: b.kalem, kurus: b.tl ?? 0 }))]) {
    const a = `${x.birimNo ?? ''}:${x.kalem ?? ''}`;
    toplam.set(a, { birimNo: x.birimNo, kalem: x.kalem, kurus: (toplam.get(a)?.kurus ?? 0) + x.kurus });
  }
  return { ...g, kullanilan: [...toplam.values()].flatMap((x) => (x.kalem === null ? [] : [{ birimNo: x.birimNo, kalem: x.kalem, tutar: tl(x.kurus) }])) };
}
