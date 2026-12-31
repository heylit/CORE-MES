import type { Db } from '#cekirdek/db.ts';
import { UygulamaHatasi, cakisma, gecersiz } from '#cekirdek/hata.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import type { EmreUygulaCevabi, EmreUygulaGovdesi, YeniRotaCevabi } from '#paylasilan/sozlesme/rota.ts';
import { katmanliEmir, katmanliEmriYenile, katmanliEzilenler, katmanliYenilemeEngeli, parcalarinSerbestStogu, type KatmanliEmir } from '../../uretim-emirleri/disari.ts';
import { emreKopyalanabilirMi, patlatmaOzeti, type PatlamisSatir } from '../kurallar.ts';
import { dugumleriEslestir, type EslemeDugumu } from '../katmanli-yenile-kurallar.ts';
import * as s from '../sorgular.ts';
import { isEmriGirdileri, patlatmaKur, revizyonuAl, urunOzetleri } from './ortak.ts';
import { katmanliGirdiler, revizyonGetir, tekKatmanliEmreUygula } from './okuma.ts';

// 5693: hiç başlamamış çok katmanlı emre yürürlükteki rotalar (kök ve alt parçalar) uygulanır. Emrin patlatması donmuş kalır; yenisi ayrıca yazılır
// ve emir ona bağlanır (ADR 0022). Pencerenin okuması ve uygulama aynı hesabı kullanır.

export const ZATEN_YURURLUKTE = 'Emir zaten yürürlükteki rotayla açılmış.';
export const ROTA_BU_SIRADA_DEGISTI = 'Rota bu sırada değişti; pencereyi yeniden açın.';

interface Uygulanacak {
  revizyonId: number; satirlar: PatlamisSatir[]; ozet: string;
  girdiler: Awaited<ReturnType<typeof katmanliGirdiler>>; esler: Map<string, string>; eskiRevizyonlar: Map<string, number>;
}
interface Hesap { hal: YeniRotaCevabi['hal']; neden: string | null; parcalar: YeniRotaCevabi['parcalar']; uygulanacak: Uygulanacak | null }

async function hesapla(db: Db, kisiId: number, emirId: number, e: KatmanliEmir): Promise<Hesap> {
  const engelli = (neden: string, parcalar: Hesap['parcalar'] = []): Hesap => ({ hal: 'engelli', neden, parcalar, uygulanacak: null });
  const revizyonId = await s.rotadaYururluktekiRevizyonId(db, revizyonuAl(await s.revizyonOku(db, e.kaynakRevizyonId)).rotaId);
  const kokRota = revizyonId === null ? null : await revizyonGetir(db, revizyonId);
  if (revizyonId === null || kokRota === null || emreKopyalanabilirMi({ durum: 'yururlukte', adimSayisi: kokRota.adimlar.length }) !== null) return engelli('Emrin rotasının yürürlükte revizyonu yok.');
  const eski = await s.patlatmaSatirlariOku(db, e.patlatmaId);
  // Emirdeki parça açıldığı rotada kalır (kök gibi); emrin türüne düşen rotayı yalnız emre yeni giren parça alır.
  const acildigi = [...new Map(eski.filter((x) => x.dugum !== '0' && e.dugumler.has(x.dugum)).map((x) => [x.malzemeId, x.revizyonId]))];
  const rotasi = new Map((await s.revizyonlariOku(db, acildigi.map(([, r]) => r))).map((r) => [r.id, r.rotaId]));
  const yeni = await patlatmaKur(db, revizyonId, e.malzemeNo, e.emirTuru, undefined, new Map(acildigi.map(([m, r]) => [m, rotasi.get(r)!])));
  if ('ileti' in yeni) return engelli(yeni.ileti);

  const icerikler = await s.iceriklerOku(db, [...new Set([...eski, ...yeni.satirlar].map((x) => x.revizyonId))]);
  type Satir = Pick<PatlamisSatir, 'dugum' | 'malzemeId' | 'revizyonId' | 'tuketenDugum' | 'tuketenOpNo'>;
  const dugumleri = (satirlar: readonly Satir[]) => {
    const bas = new Map<string, Satir>(satirlar.map((x) => [x.dugum, x]));
    const l: EslemeDugumu[] = [...bas.values()].map((x) => ({
      dugum: x.dugum, malzemeId: x.malzemeId, ust: x.tuketenDugum,
      tuketenOperasyon: x.tuketenDugum === null ? null : icerikler.get(bas.get(x.tuketenDugum)!.revizyonId)?.adimlar.find((a) => a.opNo === x.tuketenOpNo)?.operasyonId ?? null,
    }));
    return { bas, l, bilesenler: new Map([...bas].map(([d, x]) => [d, new Set(icerikler.get(x.revizyonId)?.bilesenler.map((b) => b.malzemeId))])) };
  };
  const [o, y] = [dugumleri(eski), dugumleri(yeni.satirlar)];
  const es = dugumleriEslestir({ eski: o.l, yeni: y.l, emirde: e.dugumler, eskiBilesenler: o.bilesenler, yeniBilesenler: y.bilesenler });
  const parcaAdi = async (no: number): Promise<string> => { const u = (await urunOzetleri(db, [no])).get(no); return u === undefined ? `#${String(no)}` : [u.stokKodu, u.ad].filter(Boolean).join(' '); };
  if ('belirsiz' in es) return engelli(`${await parcaAdi(es.belirsiz)} parçasının yeni rotada emirdeki hangi parçaya karşılık geldiği belirsiz; rota uygulanmaz.`);
  if ('rotasiz' in es) return engelli(`${await parcaAdi(es.rotasiz)} parçasının yürürlükte rotası yok; rota uygulanmaz.`);

  const emirde = new Map([...e.dugumler].map((d) => [o.bas.get(d)!.malzemeId, o.bas.get(d)!.revizyonId]));
  const emreGiren = [...es.esler.keys(), ...es.giren];
  const gelen = new Map(emreGiren.map((d) => [y.bas.get(d)!.malzemeId, y.bas.get(d)!.revizyonId]));
  const [eskiYeri, yeniYeri] = [new Set(es.cikan.map((d) => o.bas.get(d)!.malzemeId)), new Set(es.giren.map((d) => y.bas.get(d)!.malzemeId))];
  const tasinan = new Set(es.tasinan.map((d) => y.bas.get(d)!.malzemeId));
  const yeri = (m: number) => (!emirde.has(m) || !gelen.has(m) ? null : tasinan.has(m) ? 'tasinir' as const : yeniYeri.has(m) ? 'girer' as const : eskiYeri.has(m) ? 'cikar' as const : null);
  const degisen = [...new Set([...gelen.keys(), ...emirde.keys()])].filter((m) => emirde.get(m) !== gelen.get(m) || yeri(m) !== null);
  if (degisen.length === 0) return { hal: 'guncel', neden: null, parcalar: [], uygulanacak: null };
  const kartlar = await urunOzetleri(db, degisen);
  const harfler = new Map((await s.revizyonlariOku(db, degisen.flatMap((m) => [emirde.get(m), gelen.get(m)]).filter((x) => x !== undefined))).map((r) => [r.id, r.harf]));
  const stok = await parcalarinSerbestStogu(db, degisen.filter((m) => !emirde.has(m)), emirId);
  const parcalar = degisen.map((m) => {
    const [a, b] = [emirde.get(m), gelen.get(m)];
    return {
      malzemeId: m, kod: kartlar.get(m)?.stokKodu ?? null, ad: kartlar.get(m)?.ad ?? null, eskiHarf: a === undefined ? null : harfler.get(a) ?? null, yeniHarf: b === undefined ? null : harfler.get(b) ?? null,
      serbestStok: a === undefined ? stok.get(m) ?? null : null,
      degisim: a === undefined ? 'yeni' as const : b === undefined ? 'cikacak' as const : a === b ? 'yeri' as const : 'degisti' as const,
      yer: yeri(m),
    };
  });

  const girecek = new Set(emreGiren);
  let girdiler: Uygulanacak['girdiler'];
  try {
    girdiler = await katmanliGirdiler(db, kisiId, yeni.satirlar.filter((x) => girecek.has(x.dugum)), yeni.satirlar, kokRota, [], es.disarida);
  } catch (h) {
    if (!(h instanceof UygulamaHatasi)) throw h;
    // Kural düğümü yoluyla ("0.2 düğümünün ...") söyler; kullanıcı parçayı tanır.
    const parca = y.bas.get(/^(0(?:\.\d+)*) düğümünün /.exec(h.message)?.[1] ?? '');
    return engelli(parca === undefined ? h.message : h.message.replace(/^\S+ düğümünün/, `${await parcaAdi(parca.malzemeId)} parçasının`), parcalar);
  }
  const neden = await katmanliYenilemeEngeli(db, emirId, { isEmirleri: girdiler.girdiler, esler: es.esler });
  if (neden !== null) return engelli(neden, parcalar);
  return {
    hal: 'uygulanabilir', neden: null, parcalar,
    uygulanacak: { revizyonId, satirlar: yeni.satirlar, ozet: patlatmaOzeti(yeni.satirlar), girdiler, esler: es.esler, eskiRevizyonlar: new Map([...o.bas].map(([d, x]) => [d, x.revizyonId])) },
  };
}

const eskiRotaOku = (db: Db) => async (id: number) => {
  const [r, rota] = [await s.revizyonOku(db, id), await revizyonGetir(db, id)];
  return r === null || rota === null ? [] : isEmriGirdileri(db, r.malzemeId, rota);
};

// Pencerenin okuması; kayıt yazmaz. Tek katmanlı emirde ekran kendi karşılaştırmasını kullanır.
export async function emrinYeniRotasi(db: Db, kullanici: Kullanici, emirId: number): Promise<YeniRotaCevabi> {
  const e = await katmanliEmir(db, emirId, false);
  if (e === null) return { cokKatmanli: false, hal: 'guncel', neden: null, parcalar: [], ezilen: [], surum: null, ozet: null };
  const h = await hesapla(db, kullanici.id, emirId, e);
  const u = h.uygulanacak;
  const ezilen = u === null ? [] : await katmanliEzilenler(db, emirId, { isEmirleri: u.girdiler.girdiler, dugumler: { esler: u.esler, eskiRevizyonlar: u.eskiRevizyonlar }, eskiRota: eskiRotaOku(db) });
  return { cokKatmanli: true, hal: h.hal, neden: h.neden, parcalar: h.parcalar, ezilen, surum: e.surum, ozet: h.uygulanacak?.ozet ?? null };
}

// "Rotayı güncelle". gosterilen: çok katmanlı emirde pencerenin okuduğu emir sürümü ve rota özeti.
export async function emreUygula(db: Db, kullanici: Kullanici, emirId: number, gosterilen?: EmreUygulaGovdesi): Promise<EmreUygulaCevabi> {
  const e = await katmanliEmir(db, emirId, true);
  if (e === null) return tekKatmanliEmreUygula(db, kullanici, emirId);
  const { hal, neden, uygulanacak: u } = await hesapla(db, kullanici.id, emirId, e);
  if (hal === 'guncel') throw cakisma(ZATEN_YURURLUKTE);
  if (u === null) throw cakisma(neden ?? ZATEN_YURURLUKTE);
  if (gosterilen?.ozet !== undefined && gosterilen.ozet !== u.ozet) throw cakisma(ROTA_BU_SIRADA_DEGISTI);
  const patlatmaId = await s.patlatmaYaz(db, { kokMalzemeId: e.malzemeNo, kokRevizyonId: u.revizyonId, ozet: u.ozet, kisiId: kullanici.id }, u.satirlar);
  const { degisenler, uyari, adimlar } = await katmanliEmriYenile(db, kullanici, emirId, {
    surum: gosterilen?.surum ?? e.surum, kaynakRotaRevizyonId: u.revizyonId, patlatmaId, isEmirleri: u.girdiler.girdiler, dugumler: { esler: u.esler, eskiRevizyonlar: u.eskiRevizyonlar }, eskiRota: eskiRotaOku(db),
  });
  const idler = adimlar.map((x) => x.id);
  await s.isEmriSabitleriniSil(db, idler);
  await s.isEmriEkipmaniniSil(db, idler);
  await s.isEmriYeriniSil(db, idler);
  const adimi = new Map(adimlar.map((x) => [`${x.dugum}|${String(x.kaynakOpNo)}`, x.id]));
  await u.girdiler.sabitle(u.girdiler.girdiler.map((x) => adimi.get(`${x.dugum.ad}|${String(x.dugum.kaynakOpNo)}`)));
  const r = revizyonuAl(await s.revizyonOku(db, u.revizyonId));
  if (idler.length !== u.girdiler.girdiler.length) throw gecersiz('Emrin adımları yeni rotayla eşleşmedi.');
  return { degisenler, uyari, kaynakRevizyon: { id: r.id, harf: r.harf } };
}
