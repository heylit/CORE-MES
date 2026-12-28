import type { Db } from '#cekirdek/db.ts';
import { cakisma, dogrulama } from '#cekirdek/hata.ts';
import type { KaliteDurumu, MalKabulDuzeltKomutu } from '#paylasilan/sozlesme/stok.ts';
import { malzemeOzetleri } from '../../malzemeler/disari.ts';
import { binde, bosalanLotUyarisi, kararliLotUyarisi, kararliSatirEslemesi, kararHareketleri, REDDIN_CIKISI_VAR, sonradanKararAlan, uretimdekiLotUyarisi, type EskiKabulSatiri, type KaliteHareketi } from '../kurallar.ts';
import * as sorgular from '../sorgular.ts';

type Satirlar = MalKabulDuzeltKomutu['satirlar'];
export interface KararliDuzeltme {
  satirlar: Satirlar;
  // Doğrusu aynı lota yazılan giriş, doğrusundan sonra ters çevrilir: önce düşülseydi net sonucu yeten satır da eksi onayı isterdi.
  sonraTersler: ReadonlySet<number>;
  // Doğru satırın sırası → fasondan dönen parçanın ilk kabuldeki kalitesi; firmada bugün kalan başka kalitede olabilir.
  donusKalitesi: ReadonlyMap<number, KaliteDurumu>;
  // Kabulü kalkan lotun kararını yazan hareketler, yeniden eskiye: girişten önce ters çevrilir, parça kendi kalitesinden düşer.
  kararTersleri: readonly number[];
  uyarilar: string[];
}

// Yeni lota yazılan doğru satır, eski lotta karar almış parçayı sağlam olarak yeniden sokardı. Giriş kontrollü satırın kararı giriş
// kontrolündedir; kararıyla giren satır (fason dönüşü) kararını firmadaki parçadan yeniden alır.
export async function kararliLotuKoru(db: Db, eskiler: readonly sorgular.MalKabulSatirHam[], g: Satirlar): Promise<KararliDuzeltme> {
  const bos: KararliDuzeltme = { satirlar: g, sonraTersler: new Set(), donusKalitesi: new Map(), kararTersleri: [], uyarilar: [] };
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
    kararAlan: lotlu.includes(s) ? karar.get(s.partiId!)!.kararAlan : 0n, lotaGiren: lotlu.includes(s) ? karar.get(s.partiId!)!.lotaGiren : 0n,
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
    uyarilar: [...new Set([...eslesen.map((x) => kararliLotUyarisi(x.bilgi)), ...bosalanlar.map((x) => bosalanLotUyarisi(x.e)), ...uretimde.map(uretimdekiLotUyarisi)])],
  };
}
