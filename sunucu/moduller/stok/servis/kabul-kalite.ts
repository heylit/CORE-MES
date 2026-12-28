import type { Db } from '#cekirdek/db.ts';
import { cakisma, dogrulama } from '#cekirdek/hata.ts';
import type { KaliteDurumu, MalKabulDuzeltKomutu } from '#paylasilan/sozlesme/stok.ts';
import { malzemeOzetleri } from '../../malzemeler/disari.ts';
import {
  ARTIRMA_YERINE_YENIDEN_KABUL, binde, bindenMetin, bosalanLotUyarisi, firmadaKarariOlanVar, firmayaDonduUyarisi, geriVerilecekler, GKK_ISTEYEN_GIRIS_TURLERI, giristenSonraCevrilen, kararliLotUyarisi, kararliSatirEslemesi, kararHareketleri, kendiLotunaDonduMu, REDDIN_CIKISI_VAR,
  sonradanKararAlan, uretimdekiLotUyarisi, type EskiKabulSatiri, type GeriVerilen, type KaliteHareketi,
} from '../kurallar.ts';
import * as sorgular from '../sorgular.ts';
import { dusumDenetle } from './hareket.ts';
import { akistan, bakiyeDegistir, hareket } from './ortak.ts';
import { yoldakiniKoru } from './yoldaki.ts';

type Satirlar = MalKabulDuzeltKomutu['satirlar'];
export interface KararliDuzeltme {
  satirlar: Satirlar;
  // Doğrusu aynı lota yazılan giriş, doğrusundan sonra ters çevrilir: önce düşülseydi net sonucu yeten satır da eksi onayı isterdi.
  sonraTersler: ReadonlySet<number>;
  // Doğru satırın sırası → fasondan dönen parçanın ilk kabuldeki kalitesi; firmada bugün kalan başka kalitede olabilir.
  donusKalitesi: ReadonlyMap<number, KaliteDurumu>;
  // Kabulü kalkan lotun kararını yazan hareketler, yeniden eskiye: girişten önce ters çevrilir, parça kendi kalitesinden düşer.
  kararTersleri: readonly number[];
  // Doğrusu aynı lota yazılan satırlar (sırası).
  yerinde: ReadonlySet<number>;
  uyarilar: string[];
}

// Yeni lota yazılan doğru satır, eski lotta karar almış parçayı sağlam olarak yeniden sokardı. Giriş kontrollü satırın kararı giriş
// kontrolündedir; kararıyla giren satır (fason dönüşü) kararını firmadaki parçadan yeniden alır.
export async function kararliLotuKoru(db: Db, tur: string, eskiler: readonly sorgular.MalKabulSatirHam[], g: Satirlar): Promise<KararliDuzeltme> {
  const bos: KararliDuzeltme = { satirlar: g, sonraTersler: new Set(), donusKalitesi: new Map(), kararTersleri: [], yerinde: new Set(), uyarilar: [] };
  const hareketler = new Map((await sorgular.hareketleriBul(db, eskiler.flatMap((s) => [s.hareketId, s.fasonCikisHareketId].filter((x) => x !== null)))).map((h) => [h.id, h]));
  const lotlu = eskiler.filter((s) => s.partiId !== null && s.hareketId !== null && !s.gkk && (hareketler.get(s.hareketId)?.hedefKaliteDurumu ?? 'serbest') === 'serbest');
  if (lotlu.length === 0) return bos;
  const lotlar = [...new Set(lotlu.map((s) => s.partiId!))];
  // Kararı veren işlem lotun satırlarını kilitler; geçmiş o kilitten sonra okunur.
  await sorgular.partiSatirlariniKilitle(db, lotlar);
  const karar = new Map<number, { kararAlan: bigint; lotaGiren: bigint; hareketler: KaliteHareketi[]; sonra: number }>();
  for (const partiId of lotlar) {
    const satirlari = lotlu.filter((s) => s.partiId === partiId), { malzemeId, konumId } = satirlari[0]!;
    const sonra = await sorgular.ilkHareket(db, satirlari.map((s) => s.hareketId!));
    const gecmis = await sorgular.kaliteHareketleri(db, { malzemeId, partiId, konumId: konumId! }, sonra);
    karar.set(partiId, {
      kararAlan: sonradanKararAlan(gecmis, sonra), hareketler: kararHareketleri(gecmis, sonra), sonra,
      lotaGiren: binde(await sorgular.lotaGiren(db, malzemeId, partiId)),
    });
  }
  if ([...karar.values()].every((x) => x.kararAlan <= 0n)) return bos;
  const kartlar = await malzemeOzetleri(db, [...new Set(eskiler.map((s) => s.malzemeId))]);
  const sertifikalar = new Map((await sorgular.partiKimlikleri(db, lotlar)).map((p) => [p.partiId, p.sertifikaNo]));
  const eski = eskiler.map((s): EskiKabulSatiri => ({
    malzemeId: s.malzemeId, malzemeAdi: kartlar.get(s.malzemeId)?.ad ?? kartlar.get(s.malzemeId)?.kod ?? '', birim: kartlar.get(s.malzemeId)?.birim ?? null, miktar: s.sayilanMiktar, konumId: s.konumId,
    partiId: s.partiId, lotNo: s.lotNo, tedarikciPartiNo: s.tedarikciPartiNo, dokumNo: s.dokumNo, sertifikaNo: sertifikalar.get(s.partiId ?? 0) ?? null,
    kararAlan: lotlu.includes(s) ? karar.get(s.partiId!)!.kararAlan : 0n, lotaGiren: lotlu.includes(s) ? karar.get(s.partiId!)!.lotaGiren : 0n, kendiLotu: kendiLotunaDonduMu(s),
    kendiligindenKontrole: GKK_ISTEYEN_GIRIS_TURLERI.includes(tur) && s.fasonCikisHareketId === null,
  }));
  const sonuc = kararliSatirEslemesi(eski, g.map((s) => ({
    malzemeId: Number(s.malzemeId), miktar: s.miktar, konumId: s.konumId === undefined ? null : Number(s.konumId), partiId: s.partiId === undefined ? null : Number(s.partiId), parti: s.parti ?? null,
  })));
  if ('engel' in sonuc) throw sonuc.engel.alan === 'satirlar' ? cakisma(sonuc.engel.ileti) : dogrulama(sonuc.engel.ileti, sonuc.engel.alan);
  const bosalanlar: { e: EskiKabulSatiri; hareketler: KaliteHareketi[] }[] = [], uretimde: EskiKabulSatiri[] = [];
  for (const p of sonuc.bosalanlar) {
    const e = eski.find((x) => x.partiId === p)!, { hareketler: h, sonra } = karar.get(p)!;
    // Üretime girmiş lotun parçası sayımda durur, kabul kalkınca stoktan çıkmaz: kararı geri alınsaydı stokta sağlam kalırdı.
    if (await sorgular.uretimeGirmisMi(db, p, sonra)) uretimde.push(e);
    else bosalanlar.push({ e, hareketler: h });
  }
  const cikmis = bosalanlar.find((x) => x.hareketler.some((h) => h.kaynak === null || h.hedef === null));
  if (cikmis !== undefined) throw cakisma(REDDIN_CIKISI_VAR(cikmis.e));
  const eslesen = [...sonuc.esleme].map(([d, e]) => ({ d, e: eskiler[e]!, bilgi: eski[e]! }));
  for (const { d, e, bilgi } of eslesen) {
    if (!bilgi.kendiLotu || binde(g[d]!.miktar) <= binde(e.sayilanMiktar)) continue;
    const girdigi = hareketler.get(e.fasonCikisHareketId!)?.kaynakKaliteDurumu ?? 'serbest';
    if (firmadaKarariOlanVar(await sorgular.kaliteSatirlariniKilitle(db, e.malzemeId, e.fasonKonumId!, e.partiId), girdigi)) throw dogrulama(ARTIRMA_YERINE_YENIDEN_KABUL(bilgi.malzemeAdi), `satirlar.${String(d)}.miktar`);
  }
  return {
    satirlar: g.map((s, d) => {
      const x = eslesen.find((y) => y.d === d);
      if (x === undefined) return s;
      const { parti: _parti, ...geri } = s;
      return { ...geri, partiId: x.e.partiId!, konumId: x.e.konumId! };
    }),
    sonraTersler: new Set(eslesen.map((x) => x.e.hareketId!)),
    donusKalitesi: new Map(eslesen.flatMap((x) => (x.e.fasonCikisHareketId === null ? [] : [[x.d, hareketler.get(x.e.fasonCikisHareketId)?.kaynakKaliteDurumu ?? 'serbest']]))),
    kararTersleri: [...new Set(bosalanlar.flatMap((x) => x.hareketler.map((h) => h.id)))].sort((a, b) => b - a),
    yerinde: new Set(eslesen.map((x) => x.d)),
    uyarilar: [...new Set([...eslesen.filter((x) => binde(g[x.d]!.miktar) !== 0n).map((x) => kararliLotUyarisi(x.bilgi)), ...bosalanlar.map((x) => bosalanLotUyarisi(x.e, g.some((s) => binde(s.miktar) !== 0n))), ...uretimde.map(uretimdekiLotUyarisi)])],
  };
}

export interface FirmayaVerilen extends GeriVerilen { malzemeId: number; partiId: number | null }
// Fasondan kendi lotuna dönen satırın girişi ters çevrilmeden, çıkışı çevrildikten sonra: o arada karar almış ya da karantinaya taşınmış parça
// bugünkü durumuyla firmaya döner, karşılığı girdiği kalitede firmadan gelir ve girişin tersiyle çıkar. Hiçbir harekette kalite değişmez, kararın
// sahibi aynı kalır. Kusurlu parça önce yazılır: kayıtlı gönderimin parçası firmadan eksilmiş görünmez. Kabul yerinin satırı çağıranda kilitlidir
// (yoldakiniSondaKoru): aynı anda verilen karar bundan önce ya da sonradır.
export async function donusuKalitesiyleGeriVer(db: Db, kisiId: number, s: sorgular.MalKabulSatirHam, belgeNo: string, eksiOnay: boolean): Promise<{ hareketIdler: number[]; verilen: FirmayaVerilen[] }> {
  const bos = { hareketIdler: [], verilen: [] };
  if (s.hareketId === null || s.konumId === null || s.fasonKonumId === null || !kendiLotunaDonduMu(s)) return bos;
  const giris = await sorgular.hareketBul(db, s.hareketId);
  const kalite = giris?.hedefKaliteDurumu ?? 'serbest', { malzemeId, partiId, konumId, fasonKonumId } = s;
  const yerler = await sorgular.donusYerleri(db, { malzemeId, partiId, konumId });
  const cevrilen = giristenSonraCevrilen(await sorgular.depodakiHalGecmisi(db, { malzemeId, partiId, konumId, girdigi: kalite }), await sorgular.ilkHareket(db, [s.hareketId]), kalite);
  const aranan = { konumId, kalite, miktar: binde(giris!.miktar) };
  const verilen = geriVerilecekler(yerler, aranan, cevrilen), yoldakiyle = geriVerilecekler(yerler, aranan, cevrilen, true);
  const toplam = (l: readonly GeriVerilen[]): bigint => l.reduce((t, v) => t + v.miktar, 0n);
  if (toplam(yoldakiyle) > toplam(verilen)) await yoldakiniKoru(db, yoldakiyle.map((v) => ({ malzemeId, partiId, statuId: null, konumId: v.konumId, kaliteDurumu: v.kaliteDurumu, fark: -v.miktar })));
  const tasi = async (kaliteDurumu: KaliteDurumu, miktar: bigint, kaynak: number, hedef: number, onayliEksi: boolean): Promise<number> => {
    const anahtar = { malzemeId, partiId, kaliteDurumu };
    const id = await sorgular.hareketYaz(db, hareket({
      tur: 'transfer', malzemeId, miktar: bindenMetin(miktar), kisiId, partiId, partiSecimi: partiId === null ? null : 'kisi', kaynakKonumId: kaynak, hedefKonumId: hedef, onayliEksi,
      kaynakKaliteDurumu: kaliteDurumu, hedefKaliteDurumu: kaliteDurumu, aciklama: `Düzeltme: ${belgeNo} · emirsiz fason`,
    }));
    await bakiyeDegistir(db, { ...anahtar, konumId: kaynak, fark: -miktar });
    await bakiyeDegistir(db, { ...anahtar, konumId: hedef, fark: miktar });
    return id;
  };
  const hareketIdler: number[] = [];
  // Akış adı taşıyan hareket elle geri alınmaz: tek başına geri alınsa firmada gönderimi olmayan parça kalırdı.
  await akistan(db, 'fason', async () => {
    for (const v of verilen) {
      hareketIdler.push(await tasi(v.kaliteDurumu, v.miktar, v.konumId, fasonKonumId, false));
      const firmada = await sorgular.bakiyeKilitle(db, malzemeId, fasonKonumId, partiId, null, kalite);
      hareketIdler.push(await tasi(kalite, v.miktar, fasonKonumId, konumId, dusumDenetle(firmada?.miktar ?? '0', bindenMetin(v.miktar), eksiOnay)));
    }
  });
  return { hareketIdler, verilen: verilen.filter((v) => v.kaliteDurumu !== kalite).map((v) => ({ ...v, malzemeId, partiId })) };
}
// Aynı düzeltmede yeniden kabul edilen parça firmada kalmamıştır, sayılmaz.
export async function firmadaKalanUyarilari(db: Db, verilen: readonly FirmayaVerilen[], yeniHareketler: readonly number[]): Promise<string[]> {
  if (verilen.length === 0) return [];
  const girenler = (await sorgular.hareketleriBul(db, yeniHareketler)).filter((h) => h.tur === 'giris');
  const kartlar = await malzemeOzetleri(db, [...new Set(verilen.map((v) => v.malzemeId))]);
  const kalan = new Map<string, FirmayaVerilen>();
  for (const v of verilen) {
    const no = `${String(v.malzemeId)}:${String(v.partiId)}:${v.kaliteDurumu}`;
    const donen = girenler.filter((h) => h.malzemeId === v.malzemeId && h.partiId === v.partiId && (h.hedefKaliteDurumu ?? 'serbest') === v.kaliteDurumu).reduce((t, h) => t + binde(h.miktar), 0n);
    kalan.set(no, { ...v, miktar: (kalan.get(no)?.miktar ?? -donen) + v.miktar });
  }
  const olan = [...kalan.values()].filter((v) => v.miktar > 0n);
  return [...new Set(olan.map((v) => v.malzemeId))].map((m) => firmayaDonduUyarisi(kartlar.get(m)?.ad ?? kartlar.get(m)?.kod ?? '', kartlar.get(m)?.birim ?? null, olan.filter((v) => v.malzemeId === m)));
}
