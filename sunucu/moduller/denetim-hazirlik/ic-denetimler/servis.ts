import type { Db } from '#cekirdek/db.ts';
import { bulunamadi, cakisma, dogrulama, eskiSurum, gecersiz, yetkiYok } from '#cekirdek/hata.ts';
import type { IkiliCevap } from '#cekirdek/uc.ts';
import { islemVarMi, type Kullanici } from '#cekirdek/yetki.ts';
import { AZAMI_CEVAP_FOTOGRAFI } from '#paylasilan/sozlesme/ic-denetimler.ts';
import type {
  CevapKaydi, FotografEkleGovdesi, FotografKaldirGovdesi, IcDenetimCevabi, IcDenetimDuzenleGovdesi, IcDenetimlerCevabi, IcDenetimPlanlaGovdesi, IcDenetimSatiri,
} from '#paylasilan/sozlesme/ic-denetimler.ts';
import type { TakvimKaydi } from '#paylasilan/sozlesme/takvim.ts';
import { tesisGunu } from '#paylasilan/zaman.ts';
import { denetimSatiri, dosyaTutamagi } from '../../dosya/disari.ts';
import { kisiAdlari, kisilerinIslemleri, kisiSecenekleri } from '../../kisiler/disari.ts';
import { gecerliKademeler } from '../denetci-kademesi/servis.ts';
import type { BolumDenetimi, PlanDenetimi } from '../denetim-plani/kurallar.ts';
import { departmanlar } from '../sorular/kaynaklar.ts';
import { yayindakiSurum, yayindakiListeler } from '../sorular/servis.ts';
import { dofBagi, kisiDepartmanlari } from './kaynaklar.ts';
import * as sorgular from './sorgular.ts';
import type { CevapSatiri, DenetimKaydi } from './sorgular.ts';

const YAZMA = 'denetim-hazirlik.yaz';
const KALITE_GOREN = ['kalite-merkezi.oku', 'kalite-merkezi.yaz'] as const;
const DENETIM_YOK = 'Denetim bulunamadı.';
const KENDI_BOLUMU = 'Kişi kendi bölümünü denetleyemez.';
const fotoDeposu = dosyaTutamagi('denetim-hazirlik');
const FOTO_SINIRI = { turler: ['png', 'jpeg', 'webp'] as const, azamiBayt: 10 * 1024 ** 2 };
const fotoKaydi = (cevapId: number): string => `cevap:${String(cevapId)}`;
const dofAnahtari = (d: { yil: number; sira: number }, soruId: number): string => `${no(d)}|${String(soruId)}`;
type DenetimEki = (satirlar: ReturnType<typeof denetimSatiri>[]) => void;

const no = (d: { yil: number; sira: number }): string => `DNT-${String(d.yil)}-${String(d.sira).padStart(3, '0')}`;
const kisi = (adlar: ReadonlyMap<number, string>, id: number) => ({ id, ad: adlar.get(id) ?? 'Bilinmeyen kişi' });
function satir(d: DenetimKaydi, adlar: ReadonlyMap<number, string>, bolumler: ReadonlyMap<number, string>): IcDenetimSatiri {
  return {
    id: d.id, no: no(d), departman: { no: d.departmanNo, ad: d.departmanAd ?? bolumler.get(d.departmanNo) ?? 'Kapanmış departman' },
    liste: { id: d.listeId, ad: d.listeAd }, denetci: kisi(adlar, d.denetciId), planTarihi: d.planTarihi, durum: d.durum, baslama: d.baslama, bitis: d.bitis,
    soruSayisi: d.soruSayisi, cevapSayisi: d.cevapSayisi, uygunDegil: d.uygunDegil, surum: d.surum,
  };
}
const bolumAdlari = async (db: Db): Promise<Map<number, string>> => new Map((await departmanlar(db)).map((x) => [x.no, x.ad]));

async function denetciler(db: Db): Promise<IcDenetimlerCevabi['denetciler']> {
  const islemler = await kisilerinIslemleri(db);
  const uygun = (await kisiSecenekleri(db)).filter((k) => islemler.get(k.id)?.includes(YAZMA) === true);
  const bolum = await kisiDepartmanlari(db, uygun.map((k) => k.id));
  const kademeler = await gecerliKademeler(db);
  return uygun.map((k) => ({ id: k.id, ad: k.ad, departmanNo: bolum.get(k.id) ?? null, kademe: kademeler.get(k.id) ?? null }));
}

export async function icDenetimler(db: Db, bugun = tesisGunu(new Date())): Promise<IcDenetimlerCevabi> {
  const kayitlar = await sorgular.denetimKayitlari(db);
  const adlar = await kisiAdlari(db, [...new Set(kayitlar.map((d) => d.denetciId))]);
  const bolumler = await departmanlar(db);
  const bolumAdi = new Map(bolumler.map((x) => [x.no, x.ad]));
  return {
    bugun, denetimler: kayitlar.map((d) => satir(d, adlar, bolumAdi)), departmanlar: bolumler.map((x) => ({ no: x.no, ad: x.ad })),
    listeler: await yayindakiListeler(db), denetciler: await denetciler(db),
  };
}

const kendiBolumuMu = async (db: Db, kisiId: number, departmanNo: number): Promise<boolean> =>
  (await kisiDepartmanlari(db, [kisiId])).get(kisiId) === departmanNo;

// DÖF'ün durumu her okumada Kalite'den gelir (yeniden açılan DÖF burada da açıktır); kaydı silinmişse numarası bilinmez.
async function cevapDofleri(db: Db, kullanici: Kullanici, d: DenetimKaydi, cevaplar: readonly CevapSatiri[]) {
  const bagli = cevaplar.filter((c) => c.dofKimlik !== null);
  const durumlar = bagli.length === 0 ? null : await dofBagi().durumlar(db, bagli.map((c) => dofAnahtari(d, c.soruId)));
  const gorur = KALITE_GOREN.some((i) => islemVarMi(kullanici, i));
  return (c: CevapSatiri) => {
    if (c.dofKimlik === null) return null;
    const x = durumlar?.get(dofAnahtari(d, c.soruId));
    if (x === undefined) return { durum: 'silinmis' as const, no: null, kimlik: null };
    return { durum: x.kapali ? 'kapali' as const : 'acik' as const, no: x.no, kimlik: gorur ? x.kimlik : null };
  };
}

export async function icDenetim(db: Db, kullanici: Kullanici, id: number): Promise<IcDenetimCevabi> {
  const d = await sorgular.denetimKaydi(db, id);
  if (d === null) throw bulunamadi(DENETIM_YOK);
  const sorular = d.soruSurumuId === null ? [] : await sorgular.denetimSorulari(db, d.soruSurumuId);
  const cevaplar = new Map((await sorgular.cevaplar(db, id)).map((c) => [c.soruId, c]));
  const adlar = await kisiAdlari(db, [...new Set(
    [d.denetciId, d.bitirenId, d.iptalEdenId, ...[...cevaplar.values()].flatMap((c) => [c.sorumluId, c.cevaplayanId])].filter((x): x is number => x !== null),
  )]);
  const dofu = await cevapDofleri(db, kullanici, d, [...cevaplar.values()]);
  return {
    ...satir(d, adlar, await bolumAdlari(db)),
    bitiren: d.bitirenId === null ? null : kisi(adlar, d.bitirenId),
    iptal: d.iptal === null || d.iptalEdenId === null || d.iptalNedeni === null ? null : { zaman: d.iptal, neden: d.iptalNedeni, kisi: kisi(adlar, d.iptalEdenId) },
    yazmaEngeli: await kendiBolumuMu(db, kullanici.id, d.departmanNo) ? 'Bu sizin bölümünüzün denetimi; başka bölümden biri yürütür.' : null,
    sorular: sorular.map((s) => {
      const c = cevaplar.get(s.id);
      return {
        ...s,
        cevap: c === undefined ? null : {
          sonuc: c.sonuc, gorulen: c.gorulen, bakilmamaNedeni: c.bakilmamaNedeni, sorumlu: c.sorumluId === null ? null : kisi(adlar, c.sorumluId),
          takipTarihi: c.takipTarihi, seviye: c.seviye, dof: dofu(c), cevaplayan: kisi(adlar, c.cevaplayanId), zaman: c.zaman, surum: c.surum, fotograflar: c.fotograflar,
        },
      };
    }),
  };
}

// Plan yazılırken, başlarken ve her cevapta yeniden bakılır: kişinin yetkisi ya da bölümü arada değişmiş olabilir.
async function denetciyiDenetle(db: Db, denetciId: number, departmanNo: number): Promise<void> {
  const d = (await denetciler(db)).find((x) => x.id === denetciId);
  if (d === undefined) throw dogrulama('Denetçi, Denetim\'e yazabilen etkin bir kişi olmalı.', 'denetciId');
  if (d.departmanNo === departmanNo) throw dogrulama(KENDI_BOLUMU, 'denetciId');
}
async function planiDenetle(db: Db, g: IcDenetimPlanlaGovdesi): Promise<void> {
  if (!(await departmanlar(db)).some((x) => x.no === g.departmanNo)) throw dogrulama('Bölüm bulunamadı.', 'departmanNo');
  if (!(await yayindakiListeler(db)).some((l) => l.id === g.listeId)) throw dogrulama('Listenin yayımlanmış sorusu yok; önce Soru listeleri\'nden yayımlayın.', 'listeId');
  await denetciyiDenetle(db, g.denetciId, g.departmanNo);
}
async function bolumunuDenetle(db: Db, kullanici: Kullanici, d: DenetimKaydi): Promise<void> {
  if (await kendiBolumuMu(db, kullanici.id, d.departmanNo)) throw yetkiYok(KENDI_BOLUMU);
}

export async function icDenetimPlanla(db: Db, kullanici: Kullanici, g: IcDenetimPlanlaGovdesi, bugun = tesisGunu(new Date())): Promise<IcDenetimCevabi> {
  await planiDenetle(db, g);
  return icDenetim(db, kullanici, await sorgular.denetimEkle(db, Number(bugun.slice(0, 4)), g, kullanici.id));
}

async function kilitliOku(db: Db, id: number, kip: 'SHARE' | 'UPDATE'): Promise<DenetimKaydi> {
  const d = await sorgular.denetimiKilitle(db, id, kip);
  if (d === null) throw bulunamadi(DENETIM_YOK);
  return d;
}
// Biten denetimde neden geri dönüldüğü bellidir: kim bitirdiği söylenir.
async function surenOlmali(db: Db, d: DenetimKaydi): Promise<void> {
  if (d.durum === 'suruyor') return;
  if (d.durum === 'planli') throw gecersiz('Denetim henüz başlamadı.');
  const kisiId = d.bitirenId ?? d.iptalEdenId;
  const ad = kisiId === null ? 'Başka biri' : (await kisiAdlari(db, [kisiId])).get(kisiId) ?? 'Başka biri';
  throw cakisma(`${ad} bu denetimi ${d.durum === 'bitti' ? 'bitirdi' : 'iptal etti'}; artık değiştirilemez.`, { neden: 'denetim-kapali' });
}

export async function icDenetimDuzenle(db: Db, kullanici: Kullanici, id: number, g: IcDenetimDuzenleGovdesi): Promise<IcDenetimCevabi> {
  const d = await kilitliOku(db, id, 'UPDATE');
  if (d.durum !== 'planli') await surenOlmali(db, d);
  if (d.surum !== g.surum) throw eskiSurum();
  if (d.durum === 'suruyor') {
    await bolumunuDenetle(db, kullanici, d);
    if (d.departmanNo !== g.departmanNo || d.listeId !== g.listeId || d.planTarihi !== g.planTarihi) throw gecersiz('Süren denetimde yalnız denetçi değişir.');
    await denetciyiDenetle(db, g.denetciId, d.departmanNo);
  } else {
    await planiDenetle(db, g);
  }
  await sorgular.planiGuncelle(db, id, g);
  return icDenetim(db, kullanici, id);
}

export async function icDenetimBaslat(db: Db, kullanici: Kullanici, id: number, surum: number): Promise<IcDenetimCevabi> {
  const d = await kilitliOku(db, id, 'UPDATE');
  // İkinci "Başlat" aynı sonucu görür.
  if (d.durum === 'suruyor') return icDenetim(db, kullanici, id);
  if (d.durum !== 'planli') await surenOlmali(db, d);
  if (d.surum !== surum) throw eskiSurum();
  await bolumunuDenetle(db, kullanici, d);
  await denetciyiDenetle(db, d.denetciId, d.departmanNo);
  const soruSurumu = (await yayindakiListeler(db)).some((l) => l.id === d.listeId) ? await yayindakiSurum(db, d.listeId) : null;
  if (soruSurumu === null) throw gecersiz('Soru listesi kullanımda değil ya da yayımlanmış sorusu yok; planı düzenleyip başka liste seçin.');
  await sorgular.denetimiBaslat(db, id, soruSurumu, (await bolumAdlari(db)).get(d.departmanNo) ?? 'Kapanmış departman');
  return icDenetim(db, kullanici, id);
}

export async function icDenetimCevapla(db: Db, kullanici: Kullanici, id: number, g: CevapKaydi): Promise<IcDenetimCevabi> {
  const d = await kilitliOku(db, id, 'SHARE');
  await surenOlmali(db, d);
  await bolumunuDenetle(db, kullanici, d);
  if (!(await sorgular.denetimSorulari(db, d.soruSurumuId ?? 0)).some((s) => s.id === g.soruId)) throw bulunamadi('Soru bu denetimde yok.');
  if (g.sorumluId !== null && !(await kisiSecenekleri(db)).some((k) => k.id === g.sorumluId)) throw dogrulama('Sorumlu etkin bir kişi olmalı.', 'sorumluId');
  if (await sorgular.cevapYaz(db, id, kullanici.id, g) === null) throw eskiSurum();
  return icDenetim(db, kullanici, id);
}

const kisalt = (m: string, n: number): string => (m.length <= n ? m : `${m.slice(0, n - 1).trimEnd()}…`);
// Biri açılamazsa işlem geri alınır, denetim sürüyor kalır.
async function bulgulariDofYap(db: Db, kullanici: Kullanici, d: DenetimKaydi, bugun: string): Promise<void> {
  const bulgular = new Map((await sorgular.cevaplar(db, d.id)).filter((c) => c.sonuc === 'uygun_degil').map((c) => [c.soruId, c]));
  if (bulgular.size === 0) return;
  const sorular = (await sorgular.denetimSorulari(db, d.soruSurumuId ?? 0)).filter((s) => bulgular.has(s.id));
  const gecmis = sorular.filter((s) => (bulgular.get(s.id)?.takipTarihi ?? '') < bugun);
  if (gecmis.length > 0) {
    throw cakisma(`Takip tarihi geçmiş ${String(gecmis.length)} soru var; tarihini ileri alın: ${gecmis.map((s) => `"${kisalt(s.metin, 80)}"`).join(', ')}.`, { neden: 'takip-tarihi-gecmis' });
  }
  const adlar = await kisiAdlari(db, [...new Set([...bulgular.values()].flatMap((c) => c.sorumluId ?? []))]);
  for (const s of sorular) {
    const c = bulgular.get(s.id);
    if (c === undefined || c.sorumluId === null || c.takipTarihi === null || c.seviye === null) throw new Error(`Bulgu eksik kaydedilmiş (cevap ${String(c?.id)}).`);
    const madde = s.maddeler.map((m) => m.madde).join(', ');
    const dof = await dofBagi().ac(db, kullanici, {
      anahtar: dofAnahtari(d, s.id), baslik: s.metin, madde: madde === '' ? null : madde, seviye: c.seviye, gorulen: c.gorulen,
      sorumlu: kisi(adlar, c.sorumluId), termin: c.takipTarihi,
    });
    await sorgular.cevabaDofYaz(db, c.id, dof.kimlik);
  }
}

export async function icDenetimBitir(db: Db, kullanici: Kullanici, id: number, bugun = tesisGunu(new Date())): Promise<IcDenetimCevabi> {
  const d = await kilitliOku(db, id, 'UPDATE');
  // Çift dokunuş ya da iki kişinin aynı anda bitirmesi tek sonuçtur.
  if (d.durum === 'bitti') return icDenetim(db, kullanici, id);
  await surenOlmali(db, d);
  await bolumunuDenetle(db, kullanici, d);
  const cevapsiz = (d.soruSayisi ?? 0) - d.cevapSayisi;
  if (cevapsiz > 0) throw gecersiz(`${String(cevapsiz)} soru cevapsız; hepsi cevaplanınca biter.`);
  await bulgulariDofYap(db, kullanici, d, bugun);
  await sorgular.denetimiBitir(db, id, kullanici.id);
  return icDenetim(db, kullanici, id);
}

export async function icDenetimIptal(db: Db, kullanici: Kullanici, id: number, g: { neden: string; surum: number }): Promise<IcDenetimCevabi> {
  const d = await kilitliOku(db, id, 'UPDATE');
  if (d.durum !== 'planli') await surenOlmali(db, d);
  // Denetlenen taraf, bulgu yazılmaya başlanan denetimi kapatamaz.
  if (d.durum === 'suruyor') await bolumunuDenetle(db, kullanici, d);
  if (d.surum !== g.surum) throw eskiSurum();
  await sorgular.denetimiIptalEt(db, id, kullanici.id, g.neden);
  return icDenetim(db, kullanici, id);
}

async function fotografCevabi(db: Db, kullanici: Kullanici, id: number, soruId: number): Promise<number> {
  const d = await kilitliOku(db, id, 'SHARE');
  await surenOlmali(db, d);
  await bolumunuDenetle(db, kullanici, d);
  const cevap = await sorgular.cevabiKilitle(db, id, soruId);
  if (cevap === null) throw gecersiz('Önce sorunun sonucunu kaydedin.');
  return cevap.id;
}
export async function icDenetimFotografEkle(db: Db, kullanici: Kullanici, id: number, g: FotografEkleGovdesi, denetimEki: DenetimEki): Promise<IcDenetimCevabi> {
  const cevapId = await fotografCevabi(db, kullanici, id, g.soruId);
  const varOlan = await sorgular.fotografOzetleri(db, cevapId);
  if (!varOlan.includes(g.ozet)) {
    if (varOlan.length >= AZAMI_CEVAP_FOTOGRAFI) throw gecersiz(`Bir soruya en çok ${String(AZAMI_CEVAP_FOTOGRAFI)} fotoğraf eklenir.`);
    denetimEki([denetimSatiri('bagla', await fotoDeposu.dosyaBagla(db, kullanici, { ozet: g.ozet, kayit: fotoKaydi(cevapId), ad: g.ad, belgeTuru: null }, FOTO_SINIRI))]);
    await sorgular.fotografEkle(db, cevapId, g.ozet, g.ad, kullanici.id);
  }
  return icDenetim(db, kullanici, id);
}
export async function icDenetimFotografKaldir(db: Db, kullanici: Kullanici, id: number, g: FotografKaldirGovdesi, denetimEki: DenetimEki): Promise<IcDenetimCevabi> {
  const cevapId = await fotografCevabi(db, kullanici, id, g.soruId);
  await sorgular.fotografKaldir(db, cevapId, g.ozet);
  denetimEki((await fotoDeposu.bagKaldir(db, fotoKaydi(cevapId), g.ozet)).map((x) => denetimSatiri('kaldir', x)));
  return icDenetim(db, kullanici, id);
}
export async function icDenetimFotografi(db: Db, id: number, soruId: number, ozet: string): Promise<IkiliCevap> {
  const cevapId = await sorgular.cevapKimligi(db, id, soruId);
  const akis = cevapId === null ? null : await fotoDeposu.dosyaAkisi(db, fotoKaydi(cevapId), ozet);
  if (akis === null) throw bulunamadi('Fotoğraf bulunamadı.');
  return akis;
}

// Takvim ve Eksikler bu kayıtları eski denetim kaydının yanında okur; iptal edilen görünmez.
export interface IcDenetimOzeti { id: number; no: string; bolum: string; planTarihi: string; durum: 'planli' | 'suruyor' | 'bitti'; baslamaGunu: string | null }
export async function icDenetimOzetleri(db: Db): Promise<IcDenetimOzeti[]> {
  const kayitlar = await sorgular.denetimKayitlari(db);
  if (kayitlar.length === 0) return [];
  const bolumler = await bolumAdlari(db);
  return kayitlar.flatMap((d) => (d.durum === 'iptal' ? [] : [{
    id: d.id, no: no(d), bolum: d.departmanAd ?? bolumler.get(d.departmanNo) ?? 'Kapanmış departman', planTarihi: d.planTarihi, durum: d.durum,
    baslamaGunu: d.baslama === null ? null : tesisGunu(new Date(d.baslama)),
  }]));
}
// Yıllık planın onayı ve üç yıl denetimi bu satırlardan okur; iptal edilen de gelir, numarası onaylı kopyada aranır.
export async function denetimPlanKayitlari(db: Db): Promise<(PlanDenetimi & BolumDenetimi)[]> {
  const kayitlar = await sorgular.denetimKayitlari(db);
  const bolumler = kayitlar.length === 0 ? new Map<number, string>() : await bolumAdlari(db);
  return kayitlar.map((d) => ({
    denetimId: d.id, no: no(d), departmanNo: d.departmanNo, bolum: d.departmanAd ?? bolumler.get(d.departmanNo) ?? 'Kapanmış departman', listeId: d.listeId, liste: d.listeAd,
    denetciId: d.denetciId, planTarihi: d.planTarihi, durum: d.durum, bitisGunu: d.bitis === null ? null : tesisGunu(new Date(d.bitis)),
  }));
}
const TAKVIM_DURUMU = { planli: 'Planlı', suruyor: 'Sürüyor', bitti: 'Bitti' } as const;
export async function icDenetimTakvimi(db: Db, baslangic: string, bitis: string): Promise<TakvimKaydi[]> {
  return (await icDenetimOzetleri(db)).filter((d) => d.planTarihi >= baslangic && d.planTarihi <= bitis).map((d) => ({
    kaynak: 'denetim', kimlik: `ic-denetim/${String(d.id)}`, tarih: d.planTarihi, no: d.no, baslik: 'İç denetim', ilgili: d.bolum, durum: TAKVIM_DURUMU[d.durum], bitti: d.durum === 'bitti',
  }));
}
