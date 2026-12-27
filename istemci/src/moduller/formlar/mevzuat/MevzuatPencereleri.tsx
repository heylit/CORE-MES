import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { DisKaynakAyrintisi } from '#paylasilan/sozlesme/dis-kaynak.ts';
import { AZAMI_KONTROL_ARALIGI_AY, DIS_KAYNAK_TURLERI, DIS_KAYNAK_TUR_ADLARI, guvenliBaglanti, type DisKaynakTuru } from '#paylasilan/sozlesme/dis-kaynak-sabitleri.ts';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import { CokSatir, Girdi, Secim } from '../../../ortak/arayuz/index.ts';
import { useAcilisFormu } from '../../../ortak/veri/acilis-kaydi.ts';
import { api, eskiSurumHatasiMi, hataIletisi } from '../../../ortak/veri/api.ts';
import { yeniIstekKimligi } from '../../../ortak/veri/istek-kimligi.ts';
import { KomutPenceresi } from '../belgeler/BelgePencereleri.tsx';
import { RolSecimi } from '../RolSecimi.tsx';
import { anahtarlar } from '../anahtarlar.ts';
import { useBelgeSecenekleri } from '../veri.ts';

const yolu = (id: number): string => `/dis-kaynaklar/${String(id)}`;

// Yazmanın cevabı kaydın son hâlidir; liste de yenilenir.
function useMevzuatKomutu<G>(yap: (g: G) => Promise<DisKaynakAyrintisi>, sonra: (a: DisKaynakAyrintisi) => void) {
  const istemci = useQueryClient();
  return useMutation({
    mutationFn: yap,
    onSuccess: (a) => {
      istemci.setQueryData(anahtarlar.disKaynak(a.kaynak.id), a);
      void istemci.invalidateQueries({ queryKey: anahtarlar.disKaynaklar, exact: true });
      sonra(a);
    },
    onError: (h) => { if (eskiSurumHatasiMi(h)) void istemci.invalidateQueries({ queryKey: anahtarlar.disKaynaklar }); },
  });
}

interface Taslak { tur: DisKaynakTuru | null; numara: string; ad: string; yayimlayan: string; baglanti: string; yayin: string; bolumler: number[]; aralik: string }
const aralikOku = (m: string): number | null | undefined => {
  if (m.trim() === '') return null;
  const n = Number(m);
  return Number.isInteger(n) && n >= 1 && n <= AZAMI_KONTROL_ARALIGI_AY ? n : undefined;
};
const baglantiHatasi = (m: string): string | undefined => (m.trim() === '' || guvenliBaglanti(m) !== null ? undefined : 'http:// ya da https:// ile başlayan bir adres yazın.');
function govdesi(t: Taslak) {
  const aralikAy = aralikOku(t.aralik);
  if (t.tur === null || t.ad.trim() === '' || aralikAy === undefined || baglantiHatasi(t.baglanti) !== undefined) return null;
  return { tur: t.tur, numara: t.numara, ad: t.ad, yayimlayan: t.yayimlayan, baglanti: t.baglanti, yayin: t.yayin, bolumler: t.bolumler, aralikAy };
}
type Govde = NonNullable<ReturnType<typeof govdesi>>;

function Alanlar({ t, yaz }: { t: Taslak; yaz: (t: Taslak) => void }) {
  const secenekler = useBelgeSecenekleri();
  const baglanti = baglantiHatasi(t.baglanti);
  const aralik = aralikOku(t.aralik) === undefined ? `1 ile ${String(AZAMI_KONTROL_ARALIGI_AY)} arasında bir sayı yazın.` : undefined;
  return (
    <>
      <div className="tc-frm-rev">
        <Secim etiket="Tür" required bosSecenek="Seçin" value={t.tur ?? ''} secenekler={DIS_KAYNAK_TURLERI.map((x) => ({ deger: x, baslik: DIS_KAYNAK_TUR_ADLARI[x] }))}
          onChange={(e) => yaz({ ...t, tur: (e.target.value || null) as DisKaynakTuru | null })} />
        <Girdi etiket="Numara" maxLength={60} value={t.numara} onChange={(e) => yaz({ ...t, numara: e.target.value })} />
      </div>
      <Girdi etiket="Ad" required maxLength={200} value={t.ad} onChange={(e) => yaz({ ...t, ad: e.target.value })} />
      <Girdi etiket="Resmî sayfanın bağlantısı" type="url" maxLength={500} value={t.baglanti} {...(baglanti === undefined ? {} : { hata: baglanti })} onChange={(e) => yaz({ ...t, baglanti: e.target.value })} />
      <div className="tc-frm-rev">
        <Girdi etiket="Yayımlayan" maxLength={120} value={t.yayimlayan} onChange={(e) => yaz({ ...t, yayimlayan: e.target.value })} />
        <Girdi etiket="Yayın bilgisi" maxLength={160} value={t.yayin} ipucu="Resmî Gazete tarihi ve sayısı ya da baskı" onChange={(e) => yaz({ ...t, yayin: e.target.value })} />
      </div>
      <Girdi etiket="Kaç ayda bir kontrol edilir" inputMode="numeric" maxLength={3} value={t.aralik} ipucu="Boşsa kontrol günü hesaplanmaz." {...(aralik === undefined ? {} : { hata: aralik })} onChange={(e) => yaz({ ...t, aralik: e.target.value })} />
      <RolSecimi etiket="İlgili bölümler" aciklama="Hiçbiri seçili değilse bütün şirket." secili={t.bolumler} yaz={(bolumler) => yaz({ ...t, bolumler })} roller={secenekler.data?.bolumler ?? []} />
      {secenekler.isError && <p className="tc-frm-hata" role="alert">Bölümler alınamadı.</p>}
    </>
  );
}

export function YeniMevzuat({ bolumId, sonra, kapat }: { bolumId: number | null; sonra: (id: number) => void; kapat: () => void }) {
  const [istekKimligi] = useState(yeniIstekKimligi);
  const [t, yaz] = useState<Taslak>({ tur: null, numara: '', ad: '', yayimlayan: '', baglanti: '', yayin: '', bolumler: bolumId === null ? [] : [bolumId], aralik: '12' });
  const ekle = useMevzuatKomutu((bilgi: Govde) => api.post<DisKaynakAyrintisi>('/dis-kaynaklar', { bilgi }, { istekKimligi }), (a) => sonra(a.kaynak.id));
  const bilgi = govdesi(t);
  return (
    <KomutPenceresi baslik="Yeni mevzuat ya da standart" dugme="Ekle" hazir={bilgi !== null} bekliyor={ekle.isPending} hata={ekle.isError ? hataIletisi(ekle.error, 'Eklenemedi.') : null}
      gonder={() => { if (bilgi !== null) ekle.mutate(bilgi); }} kapat={kapat}>
      <p className="tc-frm-soluk">Metnin kendisi saklanmaz: eskiyen kopya yanlış okunur, standartlar ayrıca telifle korunur.</p>
      <Alanlar t={t} yaz={yaz} />
    </KomutPenceresi>
  );
}

interface MevzuatPenceresi { veri: DisKaynakAyrintisi; kapat: () => void }

export function MevzuatBilgisi({ veri, kapat }: MevzuatPenceresi) {
  const { kayit, anahtar, yenile } = useAcilisFormu(veri, { surumu: (v) => v.kaynak.surum });
  return <MevzuatFormu key={anahtar} veri={kayit} kapat={kapat} yenile={yenile} />;
}

function MevzuatFormu({ veri, kapat, yenile }: MevzuatPenceresi & { yenile: (() => void) | undefined }) {
  const k = veri.kaynak;
  const [t, yaz] = useState<Taslak>({
    tur: k.tur, numara: k.numara ?? '', ad: k.ad, yayimlayan: veri.yayimlayan ?? '', baglanti: veri.baglanti ?? '', yayin: k.yayin ?? '', bolumler: k.bolumler, aralik: k.aralikAy === null ? '' : String(k.aralikAy),
  });
  const kaydet = useMevzuatKomutu((bilgi: Govde) => api.post<DisKaynakAyrintisi>(`${yolu(k.id)}/bilgi`, { bilgi, surum: k.surum }), kapat);
  const bilgi = govdesi(t);
  return (
    <KomutPenceresi baslik="Bilgileri düzenle" dugme="Kaydet" hazir={bilgi !== null} bekliyor={kaydet.isPending} hata={kaydet.isError ? hataIletisi(kaydet.error, 'Kaydedilemedi.') : null} yenile={yenile}
      gonder={() => { if (bilgi !== null) kaydet.mutate(bilgi); }} kapat={kapat}>
      <Alanlar t={t} yaz={yaz} />
    </KomutPenceresi>
  );
}

export function KontrolYaz({ veri, kapat }: { veri: DisKaynakAyrintisi; kapat: () => void }) {
  const k = veri.kaynak;
  const [istekKimligi] = useState(yeniIstekKimligi);
  const [bugun] = useState(() => tesisGunu(new Date()));
  const [sonuc, sonucYaz] = useState('');
  const [tarih, tarihYaz] = useState(bugun);
  const [aciklama, aciklamaYaz] = useState('');
  const yaz = useMevzuatKomutu(() => api.post<DisKaynakAyrintisi>(`${yolu(k.id)}/kontrol`, { sonuc, tarih, aciklama, surum: k.surum }, { istekKimligi }), kapat);
  const degismis = sonuc === 'degismis';
  return (
    <KomutPenceresi baslik="Kontrol ettim" dugme="Kontrolü kaydet" hazir={sonuc !== '' && tarih !== '' && (!degismis || aciklama.trim() !== '')} bekliyor={yaz.isPending} hata={yaz.isError ? hataIletisi(yaz.error, 'Kaydedilemedi.') : null}
      gonder={() => yaz.mutate(undefined)} kapat={kapat}>
      <p>Resmî sayfadaki metin, kayıttaki yayın bilgisiyle aynı mı? Kontrol adınızla kaydedilir, sonradan değişmez.</p>
      <Secim etiket="Sonuç" required bosSecenek="Seçin" value={sonuc} secenekler={[{ deger: 'ayni', baslik: 'Aynı' }, { deger: 'degismis', baslik: 'Değişmiş' }]} onChange={(e) => sonucYaz(e.target.value)} />
      <Girdi etiket="Kontrol tarihi" type="date" required max={bugun} value={tarih} onChange={(e) => tarihYaz(e.target.value)} />
      <CokSatir etiket={degismis ? 'Ne değişmiş' : 'Not'} required={degismis} rows={3} maxLength={1000} value={aciklama} onChange={(e) => aciklamaYaz(e.target.value)} />
    </KomutPenceresi>
  );
}

const METINLI = {
  etki: { baslik: 'Etkisini yaz', dugme: 'Kaydet', etiket: 'Şirkette ne değişecek', alan: 'aciklama', azami: 1000, aciklama: 'İlgili prosedür, talimat ve formlar kendiliğinden değişmez; gerekiyorsa yeni sürümünü ayrıca hazırlayın.' },
  kaldir: { baslik: 'Kaydı kaldır', dugme: 'Kaldır', etiket: 'Neden', alan: 'neden', azami: 500, aciklama: 'Kayıt silinmez, kontrolleriyle okunur. Kaldırma geri alınmaz.' },
} as const;
export function MetinliKomut({ veri, tur, kapat }: { veri: DisKaynakAyrintisi; tur: keyof typeof METINLI; kapat: () => void }) {
  const m = METINLI[tur];
  const [metin, metinYaz] = useState('');
  const yaz = useMevzuatKomutu(() => api.post<DisKaynakAyrintisi>(`${yolu(veri.kaynak.id)}/${tur}`, { [m.alan]: metin, surum: veri.kaynak.surum }), kapat);
  return (
    <KomutPenceresi baslik={m.baslik} dugme={m.dugme} hazir={metin.trim() !== ''} bekliyor={yaz.isPending} hata={yaz.isError ? hataIletisi(yaz.error, 'Kaydedilemedi.') : null} gonder={() => yaz.mutate(undefined)} kapat={kapat}>
      <p>{m.aciklama}</p>
      <CokSatir etiket={m.etiket} required rows={4} maxLength={m.azami} value={metin} onChange={(e) => metinYaz(e.target.value)} />
    </KomutPenceresi>
  );
}
