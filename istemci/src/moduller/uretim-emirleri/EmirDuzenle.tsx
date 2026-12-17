import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { AdimliEmirCevabi, AdimliEmirAyrintisi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { CokSatir, Dugme, Girdi, Pencere, Simge } from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { yeniIstekKimligi } from '../../ortak/veri/istek-kimligi.ts';
import { anahtarlar } from './anahtarlar.ts';

// 4549 D4: üretim emrinin başlangıç, teslim ve açıklaması. Siparişe bağlı teslim burada değişmez (termin önerisi yolundadır).
// Adet ve öncelik kendi pencerelerindedir. Yalnız değişen alan gider.
export function EmirDuzenle({ emir, kapat }: { emir: AdimliEmirAyrintisi; kapat: () => void }) {
  const ilk = { baslangic: emir.baslangic ?? '', teslim: emir.teslim ?? '', aciklama: emir.aciklama ?? '' };
  const [f, setF] = useState(ilk);
  const bagli = emir.teslimBagli === true;
  const ters = f.baslangic !== '' && f.teslim !== '' && f.baslangic > f.teslim;
  const qc = useQueryClient();
  const kaydet = useMutation({
    mutationFn: () => api.post<AdimliEmirCevabi>(`/adimli-emirler/${String(emir.id)}/duzenle`, {
      ...(f.baslangic !== ilk.baslangic ? { baslangic: f.baslangic || null } : {}),
      ...(f.teslim !== ilk.teslim ? { teslim: f.teslim || null } : {}),
      ...(f.aciklama.trim() !== ilk.aciklama ? { aciklama: f.aciklama.trim() || null } : {}),
      surum: emir.surum,
    }, { istekKimligi: yeniIstekKimligi() }),
    onSuccess: (c) => { qc.setQueryData(anahtarlar.adimli(emir.id), c); void qc.invalidateQueries({ queryKey: ['uretim-emirleri', 'liste'] }); kapat(); },
  });
  const degisti = f.baslangic !== ilk.baslangic || f.teslim !== ilk.teslim || f.aciklama.trim() !== ilk.aciklama;
  return (
    <Pencere acik kapat={kapat} baslik={`${emir.emirNo} düzenle`}
      alt={(
        <>
          <Dugme onClick={kapat} disabled={kaydet.isPending}>Vazgeç</Dugme>
          <Dugme tur="birincil" simge="check" onClick={() => { kaydet.mutate(); }} yukleniyor={kaydet.isPending} disabled={!degisti || ters}>Kaydet</Dugme>
        </>
      )}>
      <div className="tc-ie-kaynak">
        <div className="tc-ie-duzen-sureler">
          <Girdi etiket="Başlangıç" type="date" value={f.baslangic} onChange={(e) => { setF({ ...f, baslangic: e.target.value }); }}
            hata={ters ? 'Başlangıç teslimden sonra olamaz.' : undefined} />
          <Girdi etiket="Teslim" type="date" value={f.teslim} disabled={bagli} onChange={(e) => { setF({ ...f, teslim: e.target.value }); }}
            ipucu={bagli ? 'Sipariş terminine bağlı; termin önerisinden değişir.' : undefined} />
        </div>
        <CokSatir etiket="Açıklama" value={f.aciklama} maxLength={500} onChange={(e) => { setF({ ...f, aciklama: e.target.value }); }} />
        {kaydet.isError && <p className="tc-ie-kaynak-hata" role="alert"><Simge ad="x" /> Kaydedilmedi: {hataIletisi(kaydet.error, 'Kaydedilemedi.')}</p>}
      </div>
    </Pencere>
  );
}
