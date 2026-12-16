import { useQuery } from '@tanstack/react-query';
import type { BakiyeSatiri, HareketTuru, MalzemeAyrintiCevabi } from '#paylasilan/sozlesme/stok.ts';
import { DurumKutusu, GitBaglantisi, Kart, Rozet, Tablo, type RozetTonu, type Sutun } from '../../../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../../../ortak/veri/api.ts';

type Hareket = MalzemeAyrintiCevabi['sonHareketler'][number];
type Durum = MalzemeAyrintiCevabi['satir']['durum'];

const HAREKET_ADI: Readonly<Record<HareketTuru, string>> = {
  giris: 'Giriş', cikis: 'Çıkış', transfer: 'Taşıma', sayim_fazla: 'Sayım fazlası', sayim_eksik: 'Sayım eksiği', geri_alma: 'Geri alma',
};
const DURUM: Readonly<Record<Durum, { ad: string; ton: RozetTonu }>> = {
  yeterli: { ad: 'Yeterli', ton: 'tamam' }, kritik: { ad: 'Kritik', ton: 'uyari' }, eksi: { ad: 'Eksi', ton: 'hata' }, tanimsiz: { ad: 'Kritik seviye yok', ton: 'pasif' },
};

const sayi = (m: string): string => Number(m).toLocaleString('tr-TR', { maximumFractionDigits: 3 });
const birimli = (m: string, birim: string | null): string => (birim ? `${sayi(m)} ${birim}` : sayi(m));
const zaman = (z: string): string => new Date(z).toLocaleString('tr-TR', { dateStyle: 'short', timeStyle: 'short' });

const BAKIYE_SUTUNLARI: readonly Sutun<BakiyeSatiri>[] = [
  { anahtar: 'konum', baslik: 'Konum', mono: true, kirilmaz: true, hucre: (b) => b.konumKod },
  { anahtar: 'parti', baslik: 'Parti', kes: true, hucre: (b) => b.partiEtiketi ?? 'Parti bilinmiyor' },
  { anahtar: 'giris', baslik: 'İlk giriş', kirilmaz: true, kartta: true, hucre: (b) => zaman(b.ilkGiris) },
  { anahtar: 'miktar', baslik: 'Miktar', hizala: 'sag', hucre: (b) => <strong>{sayi(b.miktar)}</strong> },
];
const HAREKET_SUTUNLARI: readonly Sutun<Hareket>[] = [
  { anahtar: 'zaman', baslik: 'Zaman', kirilmaz: true, hucre: (h) => zaman(h.zaman) },
  { anahtar: 'tur', baslik: 'Hareket', hucre: (h) => HAREKET_ADI[h.tur] },
  { anahtar: 'yer', baslik: 'Nereden, nereye', kartta: true, hucre: (h) => [h.kaynakKonumKod, h.hedefKonumKod].filter(Boolean).join(' → ') || '—' },
  { anahtar: 'miktar', baslik: 'Miktar', hizala: 'sag', hucre: (h) => sayi(h.miktar) },
];

// Malzeme sayfasının Stok sekmesi (3839): Stok Merkezi'ndeki malzeme ayrıntısının ucundan salt okunur özet. Ekran burada durur (modül kat
// kuralı: malzemeler stok ekranını ithal etmez), veri ve yetki stok modülünün ucundadır. İşlemler yalnız Stok Merkezi'nde.
// 4520 a: kartın Depoda bölümü buraya taşındı; bakiye satırları gözleri zaten gösterir, "Depoda göster" haritayı kart koduyla açar.
export function StokSekmesi({ malzemeId, kod }: { malzemeId: number; kod?: string }) {
  const m = useQuery({ queryKey: ['malzemeler', 'sayfa', 'stok', malzemeId], queryFn: () => api.get<MalzemeAyrintiCevabi>(`/stok/malzemeler/${String(malzemeId)}`) });
  if (m.isPending) return <DurumKutusu durum="yukleniyor" />;
  if (m.isError) return <DurumKutusu durum="hata" mesaj={hataIletisi(m.error, 'Stok okunamadı')} yenile={() => void m.refetch()} />;
  const s = m.data.satir;
  const d = DURUM[s.durum];
  return (
    <>
      <Kart baslik="Elde" simge="box" sag={<GitBaglantisi to={`/stok/malzemeler/${String(malzemeId)}`}>Stok Merkezi'nde aç</GitBaglantisi>}>
        <dl className="tc-ms-sayilar">
          <div><dt>Toplam</dt><dd>{birimli(s.toplam, s.birim)}</dd></div>
          <div><dt>Serbest</dt><dd>{birimli(s.serbest, s.birim)}</dd></div>
          <div><dt>Statüde</dt><dd>{birimli(s.statude, s.birim)}</dd></div>
          <div><dt>Rezerve</dt><dd>{birimli(s.rezerve, s.birim)}</dd></div>
          <div><dt>Durum</dt><dd><Rozet ton={d.ton}>{d.ad}</Rozet></dd></div>
        </dl>
      </Kart>
      <Kart
        baslik="Bakiye satırları" simge="layers"
        {...(kod ? { sag: <GitBaglantisi to={`/atolye?${new URLSearchParams({ ara: kod }).toString()}`}>Depoda göster</GitBaglantisi> } : {})}
      >
        <Tablo etiket="Bakiye satırları" sutunlar={BAKIYE_SUTUNLARI} satirlar={m.data.bakiyeler} satirAnahtari={(b) => b.id} bosMesaj="Bu malzemenin stoğu yok." />
      </Kart>
      <Kart baslik="Son hareketler" simge="clock" sag={<GitBaglantisi to={`/stok/hareketler?malzemeId=${String(malzemeId)}`}>Bütün hareketler</GitBaglantisi>}>
        <Tablo etiket="Son hareketler" sutunlar={HAREKET_SUTUNLARI} satirlar={m.data.sonHareketler} satirAnahtari={(h) => h.id} bosMesaj="Hareket yok." />
      </Kart>
    </>
  );
}
