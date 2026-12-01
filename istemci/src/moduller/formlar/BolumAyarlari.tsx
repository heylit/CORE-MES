import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { FormAyariCevabi, Kategori, KategorilerCevabi } from '#paylasilan/sozlesme/formlar.ts';
import { Dugme, DurumKutusu, Girdi, Kart } from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { yeniIstekKimligi } from '../../ortak/veri/istek-kimligi.ts';
import { anahtarlar } from './anahtarlar.ts';
import { useFormAyari, useKategoriler } from './veri.ts';
import './formlar.css';

// 4102: Sistem Ayarları > Formlar > Form bölümleri. Bölüm kodu yeni form numarasının parçasıdır (<önek>.<kod>.FR.<NNN>);
// kod değişince var olan numaralar değişmez. Şirket öneki depoda değil, burada tutulur.

function useYenile() {
  const istemci = useQueryClient();
  return () => {
    void istemci.invalidateQueries({ queryKey: anahtarlar.kategoriler });
    void istemci.invalidateQueries({ queryKey: anahtarlar.tasarimListesi });
    void istemci.invalidateQueries({ queryKey: ['formlar', 'siradaki-no'] });
  };
}

function OnekKarti({ ayar }: { ayar: FormAyariCevabi }) {
  const istemci = useQueryClient();
  const yenile = useYenile();
  const [onek, onekYaz] = useState(ayar.numaraOneki ?? '');
  const kaydet = useMutation({
    mutationFn: () => api.post<FormAyariCevabi>('/formlar/tasarim/ayar', { numaraOneki: onek.trim(), surum: ayar.surum }),
    onSuccess: (c) => { istemci.setQueryData(anahtarlar.ayar, c); onekYaz(c.numaraOneki ?? ''); yenile(); },
  });
  const ornek = `${onek.trim() === '' ? '' : `${onek.trim().toLocaleUpperCase('tr')}.`}KOD.FR.001`;
  return (
    <Kart baslik="Numara öneki" simge="gear">
      <form className="tc-frm-yeni" onSubmit={(e) => { e.preventDefault(); kaydet.mutate(); }}>
        <Girdi etiket="Önek" maxLength={10} value={onek} onChange={(e) => onekYaz(e.target.value)} ipucu={`Yeni numara: ${ornek}`} />
        <div className="tc-frm-yeni-dugme"><Dugme type="submit" simge="check" disabled={onek.trim() === (ayar.numaraOneki ?? '')} yukleniyor={kaydet.isPending}>Kaydet</Dugme></div>
      </form>
      {kaydet.isError && <p className="tc-frm-hata" role="alert">{hataIletisi(kaydet.error, 'Önek kaydedilemedi.')}</p>}
    </Kart>
  );
}

function BolumSatiri({ b }: { b: Kategori }) {
  const istemci = useQueryClient();
  const yenile = useYenile();
  const [kod, kodYaz] = useState(b.kod);
  const [ad, adYaz] = useState(b.ad);
  const kaydet = useMutation({
    mutationFn: () => api.post<KategorilerCevabi>(`/formlar/tasarim/kategoriler/${String(b.id)}/kaydet`, { kod, ad, surum: b.surum }),
    onSuccess: (c) => { istemci.setQueryData(anahtarlar.kategoriler, c); yenile(); },
  });
  const degisti = kod.trim() !== b.kod || ad.trim() !== b.ad;
  return (
    <li className="tc-frm-bolum">
      <form className="tc-frm-yeni" onSubmit={(e) => { e.preventDefault(); kaydet.mutate(); }} aria-label={`Bölüm ${b.ad}`}>
        <Girdi etiket="Kod" required maxLength={6} value={kod} onChange={(e) => kodYaz(e.target.value)} />
        <Girdi etiket="Ad" required maxLength={60} value={ad} onChange={(e) => adYaz(e.target.value)} ipucu={`${String(b.sablonSayisi)} form`} />
        <div className="tc-frm-yeni-dugme"><Dugme type="submit" simge="check" disabled={!degisti || kod.trim() === '' || ad.trim() === ''} yukleniyor={kaydet.isPending}>Kaydet</Dugme></div>
      </form>
      {kaydet.isError && <p className="tc-frm-hata" role="alert">{hataIletisi(kaydet.error, 'Bölüm kaydedilemedi.')}</p>}
    </li>
  );
}

function YeniBolum() {
  const istemci = useQueryClient();
  const yenile = useYenile();
  const [kod, kodYaz] = useState('');
  const [ad, adYaz] = useState('');
  const ekle = useMutation({
    mutationFn: () => api.post<KategorilerCevabi>('/formlar/tasarim/kategoriler/ekle', { kod, ad }, { istekKimligi: yeniIstekKimligi() }),
    onSuccess: (c) => { istemci.setQueryData(anahtarlar.kategoriler, c); kodYaz(''); adYaz(''); yenile(); },
  });
  return (
    <>
      <form className="tc-frm-yeni" onSubmit={(e) => { e.preventDefault(); ekle.mutate(); }} aria-label="Yeni bölüm">
        <Girdi etiket="Kod" required maxLength={6} value={kod} onChange={(e) => kodYaz(e.target.value)} ipucu="2-6 harf ya da rakam" />
        <Girdi etiket="Ad" required maxLength={60} value={ad} onChange={(e) => adYaz(e.target.value)} />
        <div className="tc-frm-yeni-dugme"><Dugme tur="birincil" type="submit" simge="plus" disabled={kod.trim() === '' || ad.trim() === ''} yukleniyor={ekle.isPending}>Bölüm ekle</Dugme></div>
      </form>
      {ekle.isError && <p className="tc-frm-hata" role="alert">{hataIletisi(ekle.error, 'Bölüm eklenemedi.')}</p>}
    </>
  );
}

export function BolumAyarlari() {
  const kategoriler = useKategoriler();
  const ayar = useFormAyari();
  if (kategoriler.isError || ayar.isError) {
    return <DurumKutusu durum="hata" mesaj={hataIletisi(kategoriler.error ?? ayar.error, 'Form bölümleri alınamadı')} yenile={() => { void kategoriler.refetch(); void ayar.refetch(); }} />;
  }
  if (kategoriler.data === undefined || ayar.data === undefined) return <DurumKutusu durum="yukleniyor" mesaj="Form bölümleri yükleniyor" />;
  return (
    <div className="tc-frm-yigin">
      <OnekKarti key={ayar.data.surum} ayar={ayar.data} />
      <Kart baslik="Bölümler" simge="layers">
        <div className="tc-frm-yigin">
          {kategoriler.data.kategoriler.length === 0 && <p className="tc-frm-soluk">Henüz bölüm yok. Formlar bölüme göre numaralanır.</p>}
          <ul className="tc-frm-bolumler">
            {kategoriler.data.kategoriler.map((b) => <BolumSatiri key={`${String(b.id)}-${String(b.surum)}`} b={b} />)}
          </ul>
          <YeniBolum />
        </div>
      </Kart>
    </div>
  );
}
