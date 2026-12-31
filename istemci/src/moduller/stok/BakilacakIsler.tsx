// Yazılım hatasından etkilenmiş olabilecek işler (5515): Kalite Merkezi ve Defter farkları aynı parçayı çizer. Yalnız gösterir, düzeltme düğmesi yoktur.
import { useState } from 'react';
import { Link } from 'react-router-dom';
import type { BakilacakIs, BakilacakIsNedeni } from '#paylasilan/sozlesme/stok.ts';
import { DurumKutusu, Kart, Rozet, type Sutun } from '../../ortak/arayuz/index.ts';
import { useBakilacakIsler } from '../../ortak/arayuz/bakilacak-isler-yuvasi.tsx';
import { birimliMiktar, zamanMetni } from './gorunum.ts';
import { hataMetni } from './ortak.tsx';
import { StokIzgarasi } from './StokIzgarasi.tsx';
import './stok.css';

const AYIR = 'Sonraki sayımları 0 yapın, kırmızıya dönen parçayı ayırın, sayımları yeniden girin.';
const NEDENLER: Readonly<Record<BakilacakIsNedeni, { ne: string; yap: string }>> = {
  karismis: { ne: 'Reddedilen parça serbest görünüyor', yap: AYIR },
  'atlanan-kirmizi': { ne: 'Kırmızı parça teslim alınmadan sayılmış, devamı serbest görünüyor', yap: 'Parçanın bugün durduğu lot için (ürün olduysa ürünün lotu) uygunsuzluk açın.' },
  hurda: { ne: 'Hurda, reddedilen parçadan düşülmüş', yap: AYIR },
  gecmis: { ne: 'Reddedilen parça ilerlemiş', yap: 'Parçanın durduğu lot için uygunsuzluk açın.' },
  erken: { ne: 'Parça kararı verilmeden ilerlemiş', yap: 'Önce bu operasyonun kararını verin. Karar ret ise parçanın durduğu lot için uygunsuzluk açın.' },
  'alis-lotu': { ne: 'Alış lotunun uygunsuzluğu üretim lotuna işlememiş', yap: 'Üretim lotu için ayrıca uygunsuzluk açın: parça no ham malzemenin kodu, miktar boş.' },
  kararda: { ne: 'Önceki operasyonu reddedilmiş, karar bekliyor', yap: 'Bu operasyon için de ret verin.' },
  takili: { ne: 'Parça karar bekler durumda takılı', yap: 'Sevk edilemez, düzeltme bekliyor.' },
  girmeyen: { ne: 'Biten parça ürün stoğuna girmemiş', yap: 'İstasyonda sayım yapıp farkı onaylayın.' },
  'eksik-teslim': { ne: 'Yerinde kalan ham malzeme stoktan düşülmüş', yap: "Depo işleri > Sayım düzeltme ve onaylar'dan önce malzemenin durduğu yeri, sonra gittiği sanılan yeri sayın." },
  'donen-malzeme': { ne: 'Geri dönen ham malzeme işin eksisini kapatmamış', yap: "Depo işleri > Sayım düzeltme ve onaylar'dan önce malzemenin durduğu yeri, sonra eksinin olduğu yeri sayın." },
  'eksik-dal': { ne: 'Operasyon eksik adetle bitmiş', yap: 'Bilerek eksik kapatılmadıysa Üretim Terminali\'nde bu operasyonu açın, "Devam et" deyip eksik adedi sayın, bitirin. Sonraki operasyonlar da bittiyse sırayla aynısını yapın.' },
};
const HAM: readonly BakilacakIsNedeni[] = ['alis-lotu', 'eksik-teslim', 'donen-malzeme'];
const yapilacak = (s: BakilacakIs): string => {
  const { yap } = NEDENLER[s.neden];
  if (!s.sevkEdildi) return yap;
  return s.elde ? `${yap} Sevk edileni kalite değerlendirsin.` : s.neden === 'erken' ? 'Önce bu operasyonun kararını verin. Karar ret ise sevk edileni kalite değerlendirsin.' : 'Sevk edileni kalite değerlendirsin.';
};
const isAdi = (s: BakilacakIs): string => s.emirNo ?? 'İşi bilinmiyor';
const opAdi = (s: BakilacakIs): string => (s.opNo !== null ? `OP ${String(s.opNo)}` : HAM.includes(s.neden) ? 'Ham malzeme' : 'Son operasyon');
const adet = (s: BakilacakIs): string => (s.miktar === null ? 'Bilinmiyor' : birimliMiktar(s.miktar, s.birim ?? 'adet'));

const oncelik = (s: BakilacakIs): string => (s.once ? 'Önce bakın' : 'Bekleyebilir');
const SUTUNLAR: Sutun<BakilacakIs>[] = [
  {
    anahtar: 'is', baslik: 'İş', sabit: 'sol', mono: true, kartta: true, csv: (s) => `${isAdi(s)} ${opAdi(s)}, ${oncelik(s)}`,
    hucre: (s) => <div>{s.emirId === null ? isAdi(s) : <Link to={`/uretim-emirleri/${String(s.emirId)}`}>{isAdi(s)}</Link>}<small className="tc-stok-karsi-alt">{opAdi(s)}</small><Rozet ton={s.once ? 'hata' : 'uyari'}>{oncelik(s)}</Rozet></div>,
  },
  { anahtar: 'adet', baslik: 'En çok', hizala: 'sag', kartta: true, csv: adet, hucre: (s) => <strong>{adet(s)}</strong> },
  {
    anahtar: 'ne', baslik: 'Ne olmuş, ne yapılacak', kartta: true, csv: (s) => [NEDENLER[s.neden].ne, ...s.ayrinti, `Yapılacak: ${yapilacak(s)}`].join('. '),
    hucre: (s) => (
      <div className="tc-stok-bakilacak">
        <strong>{NEDENLER[s.neden].ne}</strong>
        {s.ayrinti.map((a) => <small key={a} className="tc-stok-karsi-alt">{a}</small>)}
        <div>Yapılacak: {yapilacak(s)}</div>
      </div>
    ),
  },
];

type Suzgec = 'hepsi' | 'once' | 'sevk';
const SUZGECLER: readonly { ad: string; deger: Suzgec; uyar: (s: BakilacakIs) => boolean }[] = [
  { ad: 'Hepsi', deger: 'hepsi', uyar: () => true },
  { ad: 'Önce bakın', deger: 'once', uyar: (s) => s.once },
  { ad: 'Sevk edilmiş', deger: 'sevk', uyar: (s) => s.sevkEdildi },
];

export function BakilacakIsler() {
  const cevap = useBakilacakIsler();
  const [suzgec, suzgecYaz] = useState<Suzgec>('hepsi');
  if (cevap.isPending) return <DurumKutusu durum="yukleniyor" />;
  if (cevap.isError) return <Kart baslik="Bakılacak işler"><DurumKutusu durum="hata" mesaj={`Bakılacak işler listesi alınamadı. ${hataMetni(cevap.error)}`} yenile={() => void cevap.refetch()} /></Kart>;
  const { zaman, guncel, satirSayisi, satirlar } = cevap.data;
  if (zaman === null) return <Kart baslik="Bakılacak işler · henüz hesaplanmadı"><DurumKutusu durum="bos" mesaj="Henüz hesaplanmadı. Liste gece hesaplanır." /></Kart>;
  const etkin = SUZGECLER.find((g) => g.deger === suzgec) ?? SUZGECLER[0]!;
  return (
    <Kart baslik={`Bakılacak işler · ${zamanMetni(zaman)}`}>
      {!guncel && <Rozet ton="uyari">Son gecenin hesabı yapılamadı, liste eski</Rozet>}
      <p className="tc-stok-not tc-stok-karsi-aciklama">Bir program hatasından etkilenmiş olabilecek işler. Kesin sonuç değildir: önce parçaya bakın. Listede olmayan iş sağlam demek değildir.</p>
      {satirSayisi > satirlar.length && <p className="tc-stok-not">{`${String(satirSayisi)} satırın ilk ${String(satirlar.length)} tanesi görünüyor.`}</p>}
      <StokIzgarasi anahtar="stok:bakilacak-isler" etiket="Bakılacak işler" sutunlar={SUTUNLAR} satirlar={satirlar.filter(etkin.uyar)} satirAnahtari={(s) => s.anahtar} kip="kayit"
        bosMesaj={!guncel ? 'Son gecenin hesabı yapılamadı. Önceki hesapta satır yoktu.' : satirlar.length > 0 ? 'Bu süzgeçte iş yok.' : 'Bakılacak iş yok.'}
        gorunumler={{
          hazir: SUZGECLER.map((g) => ({ ad: g.ad, deger: g.deger, etkin: g.deger === suzgec, sayi: satirlar.filter(g.uyar).length })),
          simdiki: () => suzgec, uygula: (d) => { suzgecYaz(SUZGECLER.find((g) => g.deger === d)?.deger ?? 'hepsi'); },
        }} />
      {satirlar.length > 0 && <p className="tc-stok-not">Liste her gece yenilenir; düzelen işlerin çoğu düşer, sevk edilmiş parçanın satırı kalır.</p>}
    </Kart>
  );
}
