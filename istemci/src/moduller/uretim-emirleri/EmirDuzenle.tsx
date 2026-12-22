import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { AdetOnizlemeCevabi, AdimliEmirAyrintisi, AdimliEmirCevabi, IzlemeEmri } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { EMIR_TURU_ADLARI } from '#paylasilan/sozlesme/emir-turleri.ts';
import { CokSatir, Dugme, FormBolumu, FormHucre, FormIzgara, Girdi, Pencere, Secim, Simge, useBildirim } from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { yeniIstekKimligi } from '../../ortak/veri/istek-kimligi.ts';
import { anahtarlar } from './anahtarlar.ts';
import { gunAdliMetni, gunMetni, parcaRevMetni, rotaMetni } from './gorunum.ts';
import { DuzenleNotu, KilitliAlan } from './KilitliAlan.tsx';

export const ONCELIK_ADI: Readonly<Record<number, string>> = { 1: 'Acil', 2: 'Yüksek', 3: 'Normal', 4: 'Düşük' };
interface Form { baslangic: string; teslim: string; aciklama: string; oncelik: string }

// 4549 D4, 4710: üretim emrinin başlangıç, teslim, öncelik ve açıklaması. Her alan görünür; değişmeyen alan sunucunun kilit nedeniyle salt
// okunurdur. Adet kendi nedenli ve ön izlemeli penceresinde değişir (adetDegistir); burada yalnız engeli okunur. Yalnız değişen alan gider.
export function EmirDuzenle({ emir, kunye, kapat, degisti, adetDegistir }: {
  emir: AdimliEmirAyrintisi; kunye: Pick<IzlemeEmri, 'rota' | 'parcaRevizyonu'>; kapat: () => void;
  // Emri okuyan üst modülün (Reçete ve Rota) önbelleği yenilensin.
  degisti?: () => void;
  // Yoksa adet penceresi bu ekranda açılamaz (Reçete ve Rota okuma yetkisi ister).
  adetDegistir?: () => void;
}) {
  const kilit = emir.kilitler ?? { hepsi: null, teslim: null, oncelik: null };
  const kapali = kilit.hepsi !== null;
  const ilk: Form = { baslangic: emir.baslangic ?? '', teslim: emir.teslim ?? '', aciklama: emir.aciklama ?? '', oncelik: String(emir.oncelik) };
  // Yalnız dokunulan alan tutulur: reddedilen kayıttan sonra emir yeniden okununca dokunulmayan alan yeni değerini alır, başkasının değişikliği
  // eski değerle ezilmez.
  const [yazilan, setYazilan] = useState<Partial<Form>>({});
  const f: Form = { ...ilk, ...yazilan };
  const yaz = (x: Partial<Form>) => { setYazilan((o) => ({ ...o, ...x })); };
  const fark = {
    ...(f.baslangic !== ilk.baslangic ? { baslangic: f.baslangic || null } : {}),
    ...(kilit.teslim === null && f.teslim !== ilk.teslim ? { teslim: f.teslim || null } : {}),
    ...(kilit.oncelik === null && f.oncelik !== ilk.oncelik ? { oncelik: Number(f.oncelik) } : {}),
    ...(f.aciklama.trim() !== ilk.aciklama ? { aciklama: f.aciklama.trim() || null } : {}),
  };
  const degisecek = Object.keys(fark).length > 0;
  const ters = f.baslangic !== '' && f.teslim !== '' && f.baslangic > f.teslim;
  const adet = useQuery({
    queryKey: [...anahtarlar.adimli(emir.id), 'adet-engeli', emir.surum],
    queryFn: () => api.get<AdetOnizlemeCevabi>(`/adimli-emirler/${String(emir.id)}/adet-onizleme?adet=${String(emir.adet)}`),
    enabled: !kapali,
    retry: false,
  });
  const adetNedeni = kapali ? null : adet.data?.engel ?? (adet.isError ? hataIletisi(adet.error, 'Adedin değişip değişmeyeceği okunamadı.')
    : adetDegistir === undefined ? 'Adet, Reçete ve Rota okuma yetkisiyle emir sayfasından değişir.' : degisecek ? 'Önce yazdıklarınızı kaydedin.' : null);
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const kaydet = useMutation({
    mutationFn: () => api.post<AdimliEmirCevabi>(`/adimli-emirler/${String(emir.id)}/duzenle`, { ...fark, surum: emir.surum }, { istekKimligi: yeniIstekKimligi() }),
    onSuccess: (c) => {
      istemci.setQueryData(anahtarlar.adimli(emir.id), c);
      void istemci.invalidateQueries({ queryKey: anahtarlar.hepsi });
      degisti?.();
      bildir('tamam', `${emir.emirNo} kaydedildi.`);
      kapat();
    },
    // Emir arada değişmiş ya da başlamış olabilir: sürüm ve kilitler yeniden okunur, yazılanlar pencerede kalır.
    onError: () => { void istemci.invalidateQueries({ queryKey: anahtarlar.adimli(emir.id) }); },
  });
  const gun = (t: string) => (t === '' ? 'Verilmedi' : gunMetni(t));
  const ipucu = (t: string) => (t === '' ? undefined : gunAdliMetni(t));
  const parti = emir.parti?.ustEmirId != null;
  return (
    <Pencere acik kapat={kapat} tur="yan" baslik={`${emir.emirNo} ${kapali ? 'bilgileri' : 'düzenle'}`}
      alt={kapali ? <Dugme onClick={kapat}>Kapat</Dugme> : (
        <>
          <Dugme onClick={kapat} disabled={kaydet.isPending}>Vazgeç</Dugme>
          <Dugme tur="birincil" simge="check" onClick={() => { kaydet.mutate(); }} yukleniyor={kaydet.isPending} disabled={!degisecek || ters}>Kaydet</Dugme>
        </>
      )}>
      <div className="tc-ed">
        {kapali && <DuzenleNotu>{kilit.hepsi}</DuzenleNotu>}
        <FormIzgara>
          <FormHucre genislik="kisa">
            {kapali ? <KilitliAlan etiket="Başlangıç" deger={gun(ilk.baslangic)} /> : (
              <Girdi etiket="Başlangıç" type="date" value={f.baslangic} onChange={(e) => { yaz({ baslangic: e.target.value }); }}
                ipucu={ipucu(f.baslangic)} hata={ters ? 'Başlangıç teslimden sonra olamaz.' : undefined} />
            )}
          </FormHucre>
          <FormHucre genislik="kisa">
            {kilit.teslim !== null ? <KilitliAlan etiket="Teslim" deger={gun(ilk.teslim)} neden={kapali ? null : kilit.teslim} /> : (
              <Girdi etiket="Teslim" type="date" value={f.teslim} onChange={(e) => { yaz({ teslim: e.target.value }); }} ipucu={ipucu(f.teslim)} />
            )}
          </FormHucre>
          <FormHucre genislik="kisa">
            {kilit.oncelik !== null ? <KilitliAlan etiket="Öncelik" deger={ONCELIK_ADI[emir.oncelik]} neden={kapali ? null : kilit.oncelik} /> : (
              <Secim etiket="Öncelik" value={f.oncelik} onChange={(e) => { yaz({ oncelik: e.target.value }); }}
                secenekler={Object.entries(ONCELIK_ADI).map(([deger, baslik]) => ({ deger, baslik }))} />
            )}
          </FormHucre>
          <FormHucre genislik="kisa">
            <KilitliAlan etiket="Adet" deger={String(emir.adet)} neden={adetNedeni}
              eylem={!kapali && adetNedeni === null && adetDegistir !== undefined
                ? <Dugme simge="edit" disabled={adet.isPending} onClick={() => { kapat(); adetDegistir(); }}>Değiştir</Dugme> : undefined} />
          </FormHucre>
          <FormHucre genislik="tam">
            {kapali ? <KilitliAlan etiket="Açıklama" deger={ilk.aciklama || 'Yok'} /> : (
              <CokSatir etiket="Açıklama" value={f.aciklama} maxLength={500} rows={2} onChange={(e) => { yaz({ aciklama: e.target.value }); }} />
            )}
          </FormHucre>
        </FormIzgara>
        <FormBolumu baslik="Açıldıktan sonra değişmeyen bilgiler" aciklama={kapali ? undefined : 'Yanlışsa bu emir kapatılıp doğru bilgiyle yenisi açılır.'}>
          <FormIzgara>
            <FormHucre genislik="yarim"><KilitliAlan etiket="Malzeme" deger={[emir.urun.kod, emir.urun.ad].filter(Boolean).join(' ')} neden="Rota, malzeme listesi ve lotlar bu malzemeye bağlı." /></FormHucre>
            {kunye.rota !== undefined && (
              <FormHucre genislik="kisa"><KilitliAlan etiket="Rota" deger={rotaMetni(kunye.rota) ?? 'Rotasız'} neden="Yeni revizyon varsa sayfada güncelleme önerilir." /></FormHucre>
            )}
            {kunye.parcaRevizyonu != null && (
              <FormHucre genislik="kisa"><KilitliAlan etiket="Parça revizyonu" deger={parcaRevMetni(kunye.parcaRevizyonu)} neden="Seçildikten sonra değişmez." /></FormHucre>
            )}
            <FormHucre genislik="kisa">
              <KilitliAlan etiket="Emir türü" deger={emir.emirTuru === undefined ? null : EMIR_TURU_ADLARI[emir.emirTuru]}
                neden={parti ? 'Emir sayfasında İşlemler menüsünden değişir.' : 'Yalnız partinin ya da kolun türü değişir.'} />
            </FormHucre>
          </FormIzgara>
        </FormBolumu>
        {kaydet.isError && <p className="tc-ed-hata" role="alert"><Simge ad="x" /> Kaydedilmedi: {hataIletisi(kaydet.error, 'Kaydedilemedi.')}</p>}
      </div>
    </Pencere>
  );
}
