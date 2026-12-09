import { useQuery } from '@tanstack/react-query';
import type { Ders, DersKategorisi, OncekiUretim, ParcaOgrenilenleriCevabi } from '#paylasilan/sozlesme/uretim-ogrenilenleri.ts';
import { DurumKutusu, Kart, Rozet, Tablo, type Sutun } from '../../ortak/arayuz/index.ts';
import { api } from '../../ortak/veri/api.ts';
import { BOS_ZAMAN, tarihSaatMetni } from '../../ortak/veri/zaman-metni.ts';

// 4320 (B): emrin "Parça geçmişi" sekmesi. Aynı parçanın son bitmiş emirleri (hesaplanır) ve öğrenilen notları; not parçaya (malzeme
// kartına) bağlıdır, emre değil. Bilinmeyen değer tire ile yazılır, sıfır uydurulmaz.
export const parcaOgrenilenleriAnahtari = (malzemeNo: number) => ['uretim-emirleri', 'parca-ogrenilenleri', malzemeNo] as const;
export const useParcaOgrenilenleri = (malzemeNo: number | null) => useQuery({
  queryKey: parcaOgrenilenleriAnahtari(malzemeNo ?? 0),
  queryFn: () => api.get<ParcaOgrenilenleriCevabi>(`/uretim-emirleri/parca-ogrenilenleri?malzemeNo=${String(malzemeNo)}`),
  enabled: malzemeNo !== null,
});

export const DERS_KATEGORI_ADI: Record<DersKategorisi, string> = {
  sure: 'Süre', fikstur: 'Fikstür / bağlama', takim: 'Takım', olcu: 'Ölçü / kalite', malzeme: 'Malzeme', fason: 'Fason', diger: 'Diğer',
};

export function dakikaMetni(dk: number | null): string {
  if (dk === null) return BOS_ZAMAN;
  // Ölçülmüş ama yarım dakikanın altındaki süre sıfır yazılmaz; ölçülmemiş süre tiredir.
  if (dk === 0) return '1 dk altı';
  const sa = Math.floor(dk / 60), kalan = dk % 60;
  return sa === 0 ? `${String(kalan)} dk` : `${String(sa)} sa ${String(kalan).padStart(2, '0')} dk`;
}
const fireMetni = (y: number | null): string => (y === null ? BOS_ZAMAN : `%${y.toLocaleString('tr-TR', { maximumFractionDigits: 1 })}`);
const gunMetni = (iso: string): string => tarihSaatMetni(iso).split(' ')[0] ?? iso;

const gecmisSutunlari: Sutun<OncekiUretim>[] = [
  { anahtar: 'emir', baslik: 'Emir', hucre: (u) => <span className="mono">{u.emirNo}</span> },
  { anahtar: 'bitis', baslik: 'Bitiş', kirilmaz: true, kartta: true, hucre: (u) => gunMetni(u.bitis) },
  { anahtar: 'adet', baslik: 'Sağlam / adet', hizala: 'sag', kirilmaz: true, kartta: true, hucre: (u) => `${u.saglam === null ? BOS_ZAMAN : String(u.saglam)} / ${String(u.adet)}` },
  { anahtar: 'fire', baslik: 'Fire', hizala: 'sag', kirilmaz: true, kartta: true, hucre: (u) => fireMetni(u.fireYuzde) },
  { anahtar: 'plan', baslik: 'Plan süre', kirilmaz: true, kartta: true, hucre: (u) => dakikaMetni(u.planDk) },
  { anahtar: 'gercek', baslik: 'Gerçek süre', kirilmaz: true, kartta: true, hucre: (u) => dakikaMetni(u.gercekDk) },
  { anahtar: 'hatali', baslik: 'Hatalı kayıt', hizala: 'sag', kartta: true, hucre: (u) => String(u.hataliKayit) },
  { anahtar: 'not', baslik: 'Son durum notu', kartta: true, kartTamSatir: true, hucre: (u) => <span>{u.sonDurum ?? BOS_ZAMAN}</span> },
];

const dersSutunlari: Sutun<Ders>[] = [
  { anahtar: 'kategori', baslik: 'Konu', hucre: (d) => `${DERS_KATEGORI_ADI[d.kategori]}${d.opNo === null ? '' : ` · OP ${String(d.opNo)}`}` },
  {
    anahtar: 'metin', baslik: 'Öğrenilen', kartta: true, kartTamSatir: true,
    hucre: (d) => <span>{d.metin}<br /><small>{[d.yazan, d.revizyonKodu === null ? null : `Rev ${d.revizyonKodu}'de yazıldı`, d.emirNo].filter((p) => p !== null).join(' · ')}</small></span>,
  },
  {
    anahtar: 'etki', baslik: 'Etki', kirilmaz: true, kartRozet: true,
    hucre: (d) => <Rozet ton={d.etki === 'uygulanmali' ? 'uyari' : 'bilgi'}>{d.etki === 'uygulanmali' ? 'Uygulanmalı' : 'Bilgi'}</Rozet>,
  },
];

export function ParcaGecmisi({ malzemeNo }: { malzemeNo: number | null }) {
  const ogrenilenler = useParcaOgrenilenleri(malzemeNo);
  if (malzemeNo === null) return <DurumKutusu durum="bos" mesaj="Bu emir bir malzeme kartına bağlı değil; parça geçmişi tutulmaz." />;
  if (ogrenilenler.isPending) return <DurumKutusu durum="yukleniyor" />;
  if (ogrenilenler.isError) return <DurumKutusu durum="hata" hata={ogrenilenler.error} yenile={() => { void ogrenilenler.refetch(); }} />;
  const veri = ogrenilenler.data;
  return (
    <>
      <Kart baslik="Önceki üretimler" simge="clock">
        <Tablo etiket="Aynı parçanın önceki üretimleri" sutunlar={gecmisSutunlari} satirlar={veri.gecmis} satirAnahtari={(u) => u.emirId}
          bosMesaj="Bu parça ilk kez üretiliyor; bitmiş emri yok." />
      </Kart>
      <Kart baslik="Öğrenilenler" simge="file">
        <Tablo etiket="Parçanın öğrenilenleri" sutunlar={dersSutunlari} satirlar={veri.dersler} satirAnahtari={(d) => d.id}
          bosMesaj="Bu parça için henüz öğrenilen not yok." />
      </Kart>
    </>
  );
}
