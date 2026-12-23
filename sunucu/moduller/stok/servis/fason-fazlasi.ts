import type { Db } from '#cekirdek/db.ts';
import { onayGerekli } from '#cekirdek/hata.ts';
import { islemKilidiAl } from '#cekirdek/kilit.ts';
import type { FasonFazlasiKalemi, MalKabulKomutu } from '#paylasilan/sozlesme/stok.ts';
import { firmaAdlari } from '../../musteri-tedarikci/disari.ts';
import { fasonFazlaBildir, isEmriOzetleri } from '../../uretim-emirleri/disari.ts';
import { fasonFazlasiMetni, type FasonDonusPayi } from '../kurallar.ts';

// 4827: bir mal kabul belgesindeki fason dönüşlerinin iş emri başına toplamı. Aynı iş iki satırda gelebilir (8 + 4); kişiye tek kalem sorulur
// ve tek bildirim yazılır.
interface DonusToplami extends FasonDonusPayi {
  satir: number; firmada: number; girilen: number; fazlaOnayi: number; tasinmamisOnayi: number;
  // Bildirim işin belgede en son yazılan satırına bağlanır.
  malKabulSatirId: number | null;
}
export type FasonDonusleri = Map<number, DonusToplami>;

// Bir belgede birden çok iş varsa kilitler hep aynı sırada alınır: ters satır sıralı iki belge birbirini beklemez.
export async function fasonDonusleriniKilitle(db: Db, satirlar: MalKabulKomutu['satirlar']): Promise<void> {
  const isler = new Set(satirlar.flatMap((s) => (s.fasonIsi === undefined ? [] : [Number(s.fasonIsi.isEmriId)])));
  for (const id of [...isler].sort((a, b) => a - b)) await islemKilidiAl(db, 'stok_fason_donus', id);
}

export function fasonDonusuEkle(
  donusler: FasonDonusleri, satir: number, fasonIsi: NonNullable<MalKabulKomutu['satirlar'][number]['fasonIsi']>, d: { firmada: number; girilen: number; pay: FasonDonusPayi },
): DonusToplami {
  const isEmriId = Number(fasonIsi.isEmriId);
  const t = donusler.get(isEmriId) ?? { satir, firmada: d.firmada, girilen: 0, islenen: 0, fazla: 0, tasinmamis: 0, fazlaOnayi: 0, tasinmamisOnayi: 0, malKabulSatirId: null };
  t.girilen += d.girilen + (fasonIsi.hasarAdet ?? 0);
  t.islenen += d.pay.islenen;
  t.fazla += d.pay.fazla;
  t.tasinmamis += d.pay.tasinmamis;
  t.fazlaOnayi += fasonIsi.fazlaBildirimi ?? 0;
  t.tasinmamisOnayi += fasonIsi.tasinmamisOnayi ?? 0;
  donusler.set(isEmriId, t);
  return t;
}

// Bütün satırlar işlenen adetle yazıldıktan sonra çağrılır: başka bir engel varsa önce o söylenir, birden çok iş tek seferde sorulur. Onaysız
// fazla işlemin tamamını geri sardırır. Onay kişinin gördüğü sayıdır; o arada büyüdüyse yeniden sorulur, küçüldüyse gerçek sayı yazılır.
export async function fasonFazlalariniSonuclandir(db: Db, kisiId: number, donusler: FasonDonusleri): Promise<FasonFazlasiKalemi[]> {
  const eksikler = [...donusler].filter(([, t]) => t.fazla > 0 || t.tasinmamis > 0);
  if (eksikler.length === 0) return [];
  const isler = await isEmriOzetleri(db, eksikler.map(([id]) => id));
  const firmaIdleri = [...isler.values()].flatMap((x) => (x.kaynak?.tur === 'fason' && x.kaynak.id !== null ? [x.kaynak.id] : []));
  const adlar = await firmaAdlari(db, firmaIdleri);
  const kalemler = eksikler.map(([isEmriId, t]): FasonFazlasiKalemi => {
    const is = isler.get(isEmriId)!;
    return {
      satir: t.satir, isEmriId, emirNo: is.emirNo, opNo: is.opNo, firmaAd: is.kaynak?.tur === 'fason' && is.kaynak.id !== null ? adlar.get(is.kaynak.id) ?? null : null,
      firmada: t.firmada, girilen: t.girilen, islenecek: t.islenen, fazla: t.fazla, tasinmamis: t.tasinmamis,
    };
  });
  const sorulacak = kalemler.filter((k) => { const t = donusler.get(k.isEmriId)!; return k.fazla > t.fazlaOnayi || k.tasinmamis > t.tasinmamisOnayi; });
  if (sorulacak.length > 0) throw onayGerekli(sorulacak.map(fasonFazlasiMetni).join(' '), { fasonFazlasi: sorulacak });
  for (const k of kalemler) {
    if (k.fazla <= 0) continue;
    const malKabulSatirId = donusler.get(k.isEmriId)!.malKabulSatirId;
    if (malKabulSatirId === null) throw new Error('Fason fazlasının mal kabul satırı yok.');
    await fasonFazlaBildir(db, { isEmriId: k.isEmriId, malKabulSatirId, firmadaAdet: k.firmada, girilenAdet: k.girilen, fazlaAdet: k.fazla, kisiId });
  }
  return kalemler;
}
