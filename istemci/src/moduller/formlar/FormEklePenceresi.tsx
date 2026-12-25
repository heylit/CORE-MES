import { useMemo, useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import type { KayitBaglami, KayitCevabi } from '#paylasilan/sozlesme/formlar.ts';
import { DurumKutusu, Girdi, Pencere, useBildirim } from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { sadelestir } from '../../ortak/veri/arama-metni.ts';
import { yeniIstekKimligi } from '../../ortak/veri/istek-kimligi.ts';
import { anahtarlar } from './anahtarlar.ts';
import { useSablonlar } from './veri.ts';

// Kayda form ekleme: form aranır, dokununca o kayda bağlı açılır. Yalnız kişinin doldurabildiği yayındaki formlar listelenir.
export function FormEklePenceresi({ baglam, sayfadaKal, kapat }: { baglam: KayitBaglami; sayfadaKal: boolean; kapat: () => void }) {
  const { bildir } = useBildirim();
  const git = useNavigate();
  const istemci = useQueryClient();
  const q = useSablonlar();
  const [aranan, arananYaz] = useState('');
  const [hata, hataYaz] = useState<string | null>(null);
  // Form başına tek istek kimliği: çift dokunuş ya da cevabı kaybolan istek ikinci kayıt açmaz.
  const kimlikler = useRef(new Map<number, string>());
  const ac = useMutation({
    mutationFn: (id: number) => {
      const kimlik = kimlikler.current.get(id) ?? yeniIstekKimligi();
      kimlikler.current.set(id, kimlik);
      return api.post<KayitCevabi>(`/formlar/sablonlar/${String(id)}/kayit-ac`, { baglam }, { istekKimligi: kimlik });
    },
    onSuccess: (k) => {
      void istemci.invalidateQueries({ queryKey: anahtarlar.kayitlarKoku });
      const yol = `/formlar/kayitlar/${String(k.id)}`;
      if (!sayfadaKal) { void git(yol); return; }
      kapat();
      bildir('tamam', `${k.no} eklendi.`, { eylem: { etiket: 'Doldur', yap: () => { window.open(yol, '_blank', 'noopener'); } } });
    },
    onError: (h) => hataYaz(hataIletisi(h, 'Form açılamadı.')),
  });
  const formlar = useMemo(() => (q.data?.sablonlar ?? []).filter((s) => s.doldurulur === true), [q.data]);
  const a = sadelestir(aranan);
  const gorunen = a === '' ? formlar : formlar.filter((s) => sadelestir(`${s.kod} ${s.ad} ${s.kategori}`).includes(a));
  return (
    <Pencere acik kapat={kapat} baslik={`Form ekle: ${baglam.ad}`}>
      <div className="tc-frm-yigin">
        <Girdi etiket="Form ara" type="search" placeholder="No, ad ya da bölüm" value={aranan} autoFocus onChange={(e) => arananYaz(e.target.value)} />
        {hata !== null && <p className="tc-frm-hata" role="alert">{hata}</p>}
        {q.isError && <DurumKutusu durum="hata" mesaj={hataIletisi(q.error, 'Formlar alınamadı')} yenile={() => { void q.refetch(); }} />}
        {q.isPending && <DurumKutusu durum="yukleniyor" mesaj="Formlar yükleniyor" />}
        {q.isSuccess && gorunen.length === 0 && <p className="tc-frm-soluk">{formlar.length === 0 ? 'Doldurabileceğiniz yayında form yok.' : 'Bu aramada form yok.'}</p>}
        {gorunen.length > 0 && (
          <ul className="tc-frm-liste" aria-label="Doldurulabilen formlar">
            {gorunen.map((s) => (
              <li key={s.id}>
                <button type="button" className="tc-frm-liste-bag tc-frm-liste-dugme" disabled={ac.isPending} aria-busy={ac.isPending && ac.variables === s.id} onClick={() => { hataYaz(null); ac.mutate(s.id); }}>
                  <span className="tc-frm-liste-ad">{s.ad}</span>
                  <span className="tc-frm-soluk">{[s.kod, s.kategori].filter((x) => x !== '').join(' · ')}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Pencere>
  );
}
