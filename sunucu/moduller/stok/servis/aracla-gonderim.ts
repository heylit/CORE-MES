// 5416: seçilen yükleri aracı onaylayarak gönderme. Araç, onay ve bütün çıkışlar tek işlemdedir: bir satır gönderilemezse hiçbiri yazılmaz ve
// gönderilemeyen satırların hepsi nedeniyle döner. Bırakılmış kalemde rota hesabı sürerken emir kilidi
// tutulmaz; yeni bırakılan satırda tutulur, o emrin sayımı gönderim bitene kadar bekler.
import { kayitNoktasi, type Db } from '#cekirdek/db.ts';
import type { Gunluk } from '#cekirdek/gunluk.ts';
import { cakisma, onayGerekli, type UygulamaHatasi } from '#cekirdek/hata.ts';
import type { FazlaSevkSatiri } from '#paylasilan/sozlesme/sevkiyat.ts';
import type { AraclaGonderimCevabi, AraclaGonderimKomutu, AraclaGonderimReddi } from '#paylasilan/sozlesme/stok.ts';
import { araciHazirla, araclaKilitle, araclaYukleriHazirla, fazlaSevkIletisi, haritaKaynagi, type AraclaIstegi, type HaritaKaynagi, type SevkYazan } from '../../sevkiyat/disari.ts';
import { depoCikisiYap, gidisKaynaklariniKilitle } from './dis-akis.ts';

const satirReddi = (engeller: ReadonlyMap<number, string>): UygulamaHatasi => {
  const satirlar = [...engeller].map(([sira, neden]) => ({ sira, neden })).sort((a, b) => a.sira - b.sira);
  return cakisma(`${String(satirlar.length)} satır gönderilemiyor; hiçbiri yazılmadı.`, { satirlar, arac: null } satisfies AraclaGonderimReddi);
};

export async function araclaGonder(db: Db, yazan: SevkYazan, g: AraclaGonderimKomutu, gunluk?: Gunluk, kaynak: HaritaKaynagi = haritaKaynagi): Promise<AraclaGonderimCevabi> {
  const istek: AraclaIstegi = { ...g, satirlar: g.satirlar.map((s) => ({ birak: s.birak ?? null, kalemId: s.kalemId ?? null, gorulenIsId: s.gorulenIsId, adet: s.adet ?? null })) };
  const kilit = await araclaKilitle(db, yazan, istek);
  const anahtarlar = istek.satirlar.flatMap((s) => (s.birak === null ? [] : [s.birak.split(':') as [string, string]])), noOf = (tur: string) => anahtarlar.flatMap(([t, no]) => (t === tur ? [Number(no)] : []));
  // Bırakma emri ve satış satırını kendisi okur; bırakılacak satır varsa bütün kaynaklar baştan, tek sırada kilitlenir.
  if (anahtarlar.length > 0) await gidisKaynaklariniKilitle(db, [...istek.satirlar.flatMap((s) => (s.kalemId === null ? [] : [s.kalemId])), ...noOf('kalem')], noOf('fason'));
  const { yukler, engeller, uyarilar } = await araclaYukleriHazirla(db, yazan, kilit, istek);
  // Hazırlıkta reddedilen satır varsa araca bakılmaz: işlem zaten geri alınacak, kalan satırların stok nedenleri de toplanır.
  if (engeller.size === 0) {
    const arac = await kayitNoktasi(db, () => araciHazirla(db, yazan, kilit, istek, yukler.map((y) => y.isId), kaynak));
    if (!arac.tamam) throw cakisma(arac.hata.message, { satirlar: [], arac: arac.hata.message } satisfies AraclaGonderimReddi);
    uyarilar.push(...arac.deger);
  }
  await gidisKaynaklariniKilitle(db, yukler.map((y) => y.kalemId));
  const fazla = new Map<string, FazlaSevkSatiri>();
  for (const y of yukler) {
    const cikis = await kayitNoktasi(db, () => depoCikisiYap(db, yazan.kisiId, y.kalemId, { adet: g.satirlar[y.sira]!.adet, fazlaOnayi: g.fazlaOnayi }, gunluk, { beklemeden: true, teslimAlir: yazan.yetkili('stok.transfer') }));
    if (cikis.tamam) uyarilar.push(...cikis.deger.uyarilar ?? []);
    else if (cikis.hata.kod === 'ONAY_GEREKLI') for (const f of (cikis.hata.ayrinti as { fazlaSevk: FazlaSevkSatiri[] }).fazlaSevk) fazla.set(`${String(f.satirId)}:${String(f.takvimId)}`, f);
    else engeller.set(y.sira, cikis.hata.message);
  }
  if (engeller.size > 0) throw satirReddi(engeller);
  if (fazla.size > 0) throw onayGerekli(fazlaSevkIletisi([...fazla.values()]), { fazlaSevk: [...fazla.values()] });
  return { kalemIdler: yukler.map((y) => y.kalemId), ...(uyarilar.length > 0 ? { uyarilar: [...new Set(uyarilar)] } : {}) };
}
