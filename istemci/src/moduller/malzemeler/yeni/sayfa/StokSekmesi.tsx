import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import type { GelecekSatiri } from '#paylasilan/sozlesme/malzeme-izi.ts';
import type { BakiyeSatiri, MalzemeAyrintiCevabi } from '#paylasilan/sozlesme/stok.ts';
import { DurumKutusu, GitBaglantisi, Kart, Rozet, Tablo, type RozetTonu, type Sutun } from '../../../../ortak/arayuz/index.ts';
import { hataIletisi } from '../../../../ortak/veri/api.ts';
import { tarihMetni } from '../../../../ortak/veri/zaman-metni.ts';
import { STOK_METNI } from '../stok-miktari.tsx';
import { HAREKET_ADI, type KartGorunumu } from './GenelBolumleri.tsx';
import { useIzOkumasi, useStokOkumasi } from './okumalar.ts';
import { ayrilanOzeti, birimli, iseAyrilanlar, sayi } from './sayilar.ts';

type Hareket = MalzemeAyrintiCevabi['sonHareketler'][number];
type Durum = MalzemeAyrintiCevabi['satir']['durum'];
type Rezerve = MalzemeAyrintiCevabi['rezerveler'][number];
type Beklenen = GelecekSatiri & { sira: number };

const DURUM: Readonly<Record<Durum, { ad: string; ton: RozetTonu }>> = {
  yeterli: { ad: 'Yeterli', ton: 'tamam' }, kritik: { ad: 'Kritik', ton: 'uyari' }, eksi: { ad: 'Eksi', ton: 'hata' }, tanimsiz: { ad: 'Kritik seviye yok', ton: 'pasif' },
};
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

const REZERVE_SUTUNLARI: readonly Sutun<Rezerve>[] = [
  { anahtar: 'is', baslik: 'İş', mono: true, kirilmaz: true, hucre: (r) => <GitBaglantisi to={`/uretim-emirleri/${String(r.uretimEmriId)}`}>{r.emirNo ?? `#${String(r.uretimEmriId)}`}</GitBaglantisi> },
  { anahtar: 'miktar', baslik: 'Ayrılan', hizala: 'sag', hucre: (r) => <strong>{sayi(r.miktar)}</strong> },
];
const gelecekSutunlari = (tedarikciGorunur: boolean, bugun: string): readonly Sutun<Beklenen>[] => [
  { anahtar: 'siparis', baslik: 'Sipariş', mono: true, kirilmaz: true, hucre: (g) => g.siparisNo },
  ...(tedarikciGorunur ? [{ anahtar: 'tedarikci', baslik: 'Tedarikçi', kes: true, hucre: (g: Beklenen) => g.tedarikciAdi ?? '—' }] : []),
  { anahtar: 'tarih', baslik: 'Teslim', kirilmaz: true, hucre: (g) => (g.tarih === null ? 'tarih yok' : <span>{tarihMetni(g.tarih)}{g.tarih < bugun && <> <Rozet ton="uyari">gecikti</Rozet></>}</span>) },
  { anahtar: 'miktar', baslik: 'Miktar', hizala: 'sag', hucre: (g) => <strong>{birimli(g.miktar, g.birim)}</strong> },
];

const YERLESME_MS = 600;

// Malzeme sayfasının Stok ve ihtiyaç sekmesi: stok modülünün malzeme ayrıntısı ve beklenen siparişler, salt okunur. Ekran burada durur
// (modül kat kuralı: malzemeler başka modülün ekranını ithal etmez), veri ve yetki kendi modülünün ucundadır; işlemler Stok Merkezi'nde.
export function StokSekmesi({ g }: { g: KartGorunumu }) {
  const stok = useStokOkumasi(g.no, g.stokGorur);
  const iz = useIzOkumasi(g.no, g.izGorur);
  // Üstteki sayı ve Genel'deki "daha" bağları kendi bölümüne iner; bölümün yeri ancak okumalar bitince bellidir.
  const hedef = useLocation().hash.slice(1);
  const oturdu = !(g.stokGorur && stok.isPending) && !(g.izGorur && iz.isPending);
  useEffect(() => {
    const e = oturdu && hedef !== '' ? document.getElementById(hedef) : null;
    if (e === null) return;
    const hedefeIn = () => { e.scrollIntoView?.({ block: 'start' }); };
    hedefeIn();
    // Dar ekranda tablolar ilk çizimden sonra kart düzenine geçip uzar; üstteki bölüm büyüyünce hedef yeniden bulunur.
    if (typeof ResizeObserver === 'undefined' || e.parentElement === null) return;
    const izle = new ResizeObserver(hedefeIn);
    izle.observe(e.parentElement);
    const t = setTimeout(() => { izle.disconnect(); }, YERLESME_MS);
    return () => { clearTimeout(t); izle.disconnect(); };
  }, [hedef, oturdu]);
  return (
    <>
      {g.stokGorur && (stok.isPending ? <DurumKutusu durum="yukleniyor" />
        : stok.isError ? <DurumKutusu durum="hata" mesaj={hataIletisi(stok.error, 'Stok okunamadı')} yenile={() => void stok.refetch()} />
        : <Elde v={stok.data} no={g.no} />)}
      {g.izGorur && (
        <div id="gelecek" className="tc-ms-hedef">
          <Kart baslik="Gelecek" simge="truck" sag={<GitBaglantisi to={`/malzeme-izi/${String(g.no)}`}>Yetecek mi</GitBaglantisi>}>
            {iz.isPending ? <DurumKutusu durum="yukleniyor" />
              : iz.isError ? <DurumKutusu durum="hata" mesaj={hataIletisi(iz.error, 'Gelecek siparişler okunamadı')} yenile={() => void iz.refetch()} />
              : <Tablo etiket="Gelecek" sutunlar={gelecekSutunlari(iz.data.tedarikciGorunur, g.bugun)} satirlar={iz.data.gelecek.map((s, sira) => ({ ...s, sira }))} satirAnahtari={(s) => s.sira} bosMesaj="Açık satın alma siparişi yok." />}
          </Kart>
        </div>
      )}
      {stok.data && (
        <>
          <div id="ayrilan" className="tc-ms-hedef">
            <Kart baslik="İşlere ayrılan" simge="route">
              <Tablo etiket="İşlere ayrılan" sutunlar={REZERVE_SUTUNLARI} satirlar={iseAyrilanlar(stok.data.rezerveler)} satirAnahtari={(r) => r.uretimEmriId} bosMesaj="Hiçbir açık işe ayrılmamış." />
            </Kart>
          </div>
          <Kart
            baslik="Bakiye satırları" simge="layers"
            {...(g.kod !== '' ? { sag: <GitBaglantisi to={`/atolye?${new URLSearchParams({ ara: g.kod }).toString()}`}>Depoda göster</GitBaglantisi> } : {})}
          >
            <Tablo etiket="Bakiye satırları" sutunlar={BAKIYE_SUTUNLARI} satirlar={stok.data.bakiyeler} satirAnahtari={(b) => b.id} bosMesaj="Bu malzemenin stoğu yok." />
          </Kart>
          <Kart baslik="Son hareketler" simge="clock" sag={<GitBaglantisi to={`/stok/hareketler?malzemeId=${String(g.no)}`}>Bütün hareketler</GitBaglantisi>}>
            <Tablo etiket="Son hareketler" sutunlar={HAREKET_SUTUNLARI} satirlar={stok.data.sonHareketler} satirAnahtari={(h) => h.id} bosMesaj="Hareket yok." />
          </Kart>
        </>
      )}
    </>
  );
}

function Elde({ v, no }: { v: MalzemeAyrintiCevabi; no: number }) {
  const s = v.satir;
  const o = ayrilanOzeti(v);
  const d = DURUM[s.durum];
  return (
    <Kart baslik="Elde" simge="box" sag={<GitBaglantisi to={`/stok/malzemeler/${String(no)}`}>Stok Merkezi'nde aç</GitBaglantisi>}>
      <dl className="tc-ms-sayilar">
        <div><dt>Stokta serbest</dt><dd>{birimli(s.serbest, s.birim)}</dd></div>
        <div><dt>İşlere ayrılan</dt><dd>{birimli(o.ayrilan, s.birim)}</dd></div>
        {o.ayrilmamis < 0
          ? <div><dt>Ayrılan serbestten fazla</dt><dd>{birimli(-o.ayrilmamis, s.birim)}</dd></div>
          : <div><dt>Ayrılmamış</dt><dd>{birimli(o.ayrilmamis, s.birim)}</dd></div>}
        <div><dt>Toplam</dt><dd>{birimli(s.toplam, s.birim)}</dd></div>
        <div><dt>Ara durumda</dt><dd>{birimli(s.statude, s.birim)}</dd></div>
        {o.aradan > 0 && <div><dt>Ara durumdakinden ayrılan</dt><dd>{birimli(o.aradan, s.birim)}</dd></div>}
        <div><dt>Durum</dt><dd><Rozet ton={d.ton}>{d.ad}</Rozet></dd></div>
      </dl>
      <p className="tc-ms-not">{STOK_METNI.serbest}</p>
    </Kart>
  );
}
