import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  Ders, DersEtkisi, DersKategorisi, DersYazGovdesi, OncekiUretim, ParcaOgrenilenleriCevabi,
} from '#paylasilan/sozlesme/uretim-ogrenilenleri.ts';
import {
  CokSatir, Dugme, DurumKutusu, FormHucre, FormIzgara, Girdi, Kart, OnayPenceresi, Pencere, Rozet, Secim, Simge, Tablo, type Sutun,
} from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { yeniIstekKimligi } from '../../ortak/veri/istek-kimligi.ts';
import { BOS_ZAMAN, tarihSaatMetni } from '../../ortak/veri/zaman-metni.ts';

// 4320 (B): emrin Kayıtlar sekmesindeki "Bu parçanın önceki emirleri". Aynı parçanın son bitmiş emirleri (hesaplanır) ve öğrenilen notları; not parçaya (malzeme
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
  { anahtar: 'emir', baslik: 'Emir', kirilmaz: true, kartTamSatir: true, hucre: (u) => <span className="mono">{u.emirNo}</span> },
  { anahtar: 'bitis', baslik: 'Bitiş', kirilmaz: true, kartta: true, hucre: (u) => gunMetni(u.bitis) },
  { anahtar: 'adet', baslik: 'Sağlam / adet', hizala: 'sag', kirilmaz: true, kartta: true, hucre: (u) => `${u.saglam === null ? BOS_ZAMAN : String(u.saglam)} / ${String(u.adet)}` },
  { anahtar: 'fire', baslik: 'Fire', hizala: 'sag', kirilmaz: true, kartta: true, hucre: (u) => fireMetni(u.fireYuzde) },
  { anahtar: 'plan', baslik: 'Plan süre', kirilmaz: true, kartta: true, hucre: (u) => dakikaMetni(u.planDk) },
  { anahtar: 'gercek', baslik: 'Gerçek süre', kirilmaz: true, kartta: true, hucre: (u) => dakikaMetni(u.gercekDk) },
  { anahtar: 'hatali', baslik: 'Hatalı kayıt', hizala: 'sag', kartta: true, hucre: (u) => String(u.hataliKayit) },
  { anahtar: 'not', baslik: 'Son durum notu', kartta: true, kartTamSatir: true, hucre: (u) => <span>{u.sonDurum ?? BOS_ZAMAN}</span> },
];

// Sözleşmenin zod taşıyan sabitleri istemciye değer olarak girmez; sıra ve sınır burada aynıdır (sunucu yine denetler).
const KATEGORILER: readonly DersKategorisi[] = ['sure', 'fikstur', 'takim', 'olcu', 'malzeme', 'fason', 'diger'];
const METIN_EN_COK = 500;
const ETKI_ADI: Record<DersEtkisi, string> = { bilgi: 'Bilgi', uygulanmali: 'Uygulanmalı' };

const dersSutunlari = (kaldir: (d: Ders) => void): Sutun<Ders>[] => [
  { anahtar: 'kategori', baslik: 'Konu', hucre: (d) => `${DERS_KATEGORI_ADI[d.kategori]}${d.opNo === null ? '' : ` · OP ${String(d.opNo)}`}` },
  {
    anahtar: 'metin', baslik: 'Öğrenilen', kartta: true, kartTamSatir: true,
    hucre: (d) => <span>{d.metin}<br /><small>{[d.yazan, d.revizyonKodu === null ? null : `Rev ${d.revizyonKodu}'de yazıldı`, d.emirNo].filter((p) => p !== null).join(' · ')}</small></span>,
  },
  {
    anahtar: 'etki', baslik: 'Etki', kirilmaz: true, kartRozet: true,
    hucre: (d) => <Rozet ton={d.etki === 'uygulanmali' ? 'uyari' : 'bilgi'}>{ETKI_ADI[d.etki]}</Rozet>,
  },
  {
    anahtar: 'islem', baslik: '', kirilmaz: true, kartta: true,
    hucre: (d) => (d.kaldirabilir ? <Dugme simge="trash" onClick={() => { kaldir(d); }} aria-label={`Notu kaldır: ${d.metin}`}>Kaldır</Dugme> : null),
  },
];

// Yeni not: konu, OP (isteğe bağlı), etki ve metin. Emirden açılınca not o emre (ve emrin parça revizyonuna) bağlanır.
function OgrenilenEkle({ malzemeNo, emirId, kapat }: { malzemeNo: number; emirId: number | null; kapat: () => void }) {
  const istemci = useQueryClient();
  const [kategori, kategoriYaz] = useState<DersKategorisi>('fikstur');
  const [op, opYaz] = useState('');
  const [etki, etkiYaz] = useState<DersEtkisi>('bilgi');
  const [metin, metinYaz] = useState('');
  const [mesgul, mesgulYaz] = useState(false);
  const [hata, hataYaz] = useState<string | null>(null);
  const opNo = op.trim() === '' ? null : Number(op);
  const opGecersiz = opNo !== null && (!Number.isInteger(opNo) || opNo <= 0);
  const kaydet = async () => {
    mesgulYaz(true); hataYaz(null);
    try {
      const govde: DersYazGovdesi = { malzemeNo, emirId, opNo, kategori, metin: metin.trim(), etki };
      const c = await api.post<ParcaOgrenilenleriCevabi>('/uretim-emirleri/parca-ogrenilenleri', govde, { istekKimligi: yeniIstekKimligi() });
      istemci.setQueryData(parcaOgrenilenleriAnahtari(malzemeNo), c);
      kapat();
    } catch (h) {
      hataYaz(hataIletisi(h, 'Öğrenilen yazılamadı.'));
    } finally {
      mesgulYaz(false);
    }
  };
  return (
    <Pencere acik kapat={kapat} baslik="Öğrenilen ekle"
      alt={(
        <>
          <Dugme disabled={mesgul} onClick={kapat}>Vazgeç</Dugme>
          <Dugme tur="birincil" yukleniyor={mesgul} disabled={mesgul || metin.trim() === '' || opGecersiz} onClick={() => { void kaydet(); }}>Kaydet</Dugme>
        </>
      )}>
      <FormIzgara>
        <FormHucre genislik="yarim">
          <Secim etiket="Konu" value={kategori} onChange={(o) => { kategoriYaz(o.target.value as DersKategorisi); }}
            secenekler={KATEGORILER.map((k) => ({ deger: k, baslik: DERS_KATEGORI_ADI[k] }))} />
        </FormHucre>
        <FormHucre genislik="yarim">
          <Girdi etiket="OP (isteğe bağlı)" inputMode="numeric" value={op} onChange={(o) => { opYaz(o.target.value); }} hata={opGecersiz ? 'OP pozitif tam sayı olmalı.' : undefined} />
        </FormHucre>
        <FormHucre genislik="tam">
          <Secim etiket="Etki" value={etki} onChange={(o) => { etkiYaz(o.target.value as DersEtkisi); }}
            secenekler={(['bilgi', 'uygulanmali'] as const).map((e) => ({ deger: e, baslik: e === 'uygulanmali' ? 'Sonraki üretimde uygulanmalı' : 'Bilgi' }))} />
        </FormHucre>
        <FormHucre genislik="tam">
          <CokSatir etiket="Öğrenilen" required rows={4} maxLength={METIN_EN_COK} value={metin} onChange={(o) => { metinYaz(o.target.value); }}
            ipucu={`${String(metin.length)}/${String(METIN_EN_COK)} · Not sonradan değişmez; düzeltmek için yenisini yazıp eskisini kaldırın.`} />
        </FormHucre>
      </FormIzgara>
      {hata !== null && <p role="alert"><Simge ad="alert" boyut="k" /> {hata}</p>}
    </Pencere>
  );
}

export function ParcaGecmisi({ malzemeNo, emirId = null }: { malzemeNo: number | null; emirId?: number | null }) {
  const istemci = useQueryClient();
  const ogrenilenler = useParcaOgrenilenleri(malzemeNo);
  const [ekle, ekleYaz] = useState(false);
  const [kaldirilacak, kaldirilacakYaz] = useState<Ders | null>(null);
  const [kaldiriliyor, kaldiriliyorYaz] = useState(false);
  const [hata, hataYaz] = useState<string | null>(null);
  if (malzemeNo === null) return <DurumKutusu durum="bos" mesaj="Bu emir bir malzeme kartına bağlı değil; parça geçmişi tutulmaz." />;
  if (ogrenilenler.isPending) return <DurumKutusu durum="yukleniyor" />;
  if (ogrenilenler.isError) return <DurumKutusu durum="hata" hata={ogrenilenler.error} yenile={() => { void ogrenilenler.refetch(); }} />;
  const veri = ogrenilenler.data;
  const kaldir = async (d: Ders) => {
    kaldiriliyorYaz(true); hataYaz(null);
    try {
      const c = await api.post<ParcaOgrenilenleriCevabi>(`/uretim-emirleri/parca-ogrenilenleri/${String(d.id)}/kaldir`, undefined, { istekKimligi: yeniIstekKimligi() });
      istemci.setQueryData(parcaOgrenilenleriAnahtari(malzemeNo), c);
      kaldirilacakYaz(null);
    } catch (h) {
      hataYaz(hataIletisi(h, 'Not kaldırılamadı.'));
    } finally {
      kaldiriliyorYaz(false);
    }
  };
  return (
    <>
      <Kart baslik="Önceki üretimler" simge="clock">
        <Tablo etiket="Aynı parçanın önceki üretimleri" sutunlar={gecmisSutunlari} satirlar={veri.gecmis} satirAnahtari={(u) => u.emirId}
          bosMesaj="Bu parça ilk kez üretiliyor; bitmiş emri yok." />
      </Kart>
      <Kart baslik="Öğrenilenler" simge="file" sag={veri.yazabilir ? <Dugme simge="plus" onClick={() => { ekleYaz(true); }}>Öğrenilen ekle</Dugme> : undefined}>
        <Tablo etiket="Parçanın öğrenilenleri" sutunlar={dersSutunlari((d) => { hataYaz(null); kaldirilacakYaz(d); })} satirlar={veri.dersler} satirAnahtari={(d) => d.id}
          bosMesaj="Bu parça için henüz öğrenilen not yok." />
      </Kart>
      {ekle && <OgrenilenEkle malzemeNo={malzemeNo} emirId={emirId} kapat={() => { ekleYaz(false); }} />}
      <OnayPenceresi acik={kaldirilacak !== null} baslik="Not kaldırılsın mı?" onayMetni="Kaldır" tehlikeli yukleniyor={kaldiriliyor}
        onayla={() => { if (kaldirilacak !== null) void kaldir(kaldirilacak); }} vazgec={() => { kaldirilacakYaz(null); }}>
        <p>Not listeden kalkar; kaydı ve kimin kaldırdığı izde kalır.</p>
        {kaldirilacak !== null && <p><b>{kaldirilacak.metin}</b></p>}
        {hata !== null && <p role="alert"><Simge ad="alert" boyut="k" /> {hata}</p>}
      </OnayPenceresi>
    </>
  );
}
