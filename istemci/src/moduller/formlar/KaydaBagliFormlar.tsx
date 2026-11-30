import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate } from 'react-router-dom';
import type { KayitBaglami, KayitCevabi } from '#paylasilan/sozlesme/formlar.ts';
import { DurumKutusu, Dugme, Kart, Rozet, Secim } from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { yeniIstekKimligi } from '../../ortak/veri/istek-kimligi.ts';
import { useYetki } from '../../ortak/veri/yetki.ts';
import { anahtarlar } from './anahtarlar.ts';
import { KAYIT_DURUMU, zamanMetni } from './gorunum.ts';
import { useBaglamKayitlari, useSablonlar } from './veri.ts';
import './formlar.css';

// Kaydın sayfasındaki "Formlar" bölümü. Okuma formlar.oku, açma formlar.doldur ister; şablonun dolduran rol listesini sunucu denetler.
export function KaydaBagliFormlar({ baglam }: { baglam: KayitBaglami }) {
  const yetki = useYetki();
  const okur = yetki.var('formlar.oku');
  const doldurabilir = yetki.var('formlar.doldur');
  const git = useNavigate();
  const istemci = useQueryClient();
  // Yetkisiz kişi için istek de atılmaz (bölüm çizilmez).
  const kayitlar = useBaglamKayitlari(baglam, okur);
  const sablonlar = useSablonlar(okur && doldurabilir);
  const [sablonId, sablonIdYaz] = useState('');
  const [hata, hataYaz] = useState<string | null>(null);
  const ac = useMutation({
    mutationFn: (id: string) => api.post<KayitCevabi>(`/formlar/sablonlar/${id}/kayit-ac`, { baglam }, { istekKimligi: yeniIstekKimligi() }),
    onSuccess: (k) => {
      void istemci.invalidateQueries({ queryKey: anahtarlar.kayitlarKoku });
      void git(`/formlar/kayitlar/${String(k.id)}`);
    },
    onError: (h) => hataYaz(hataIletisi(h, 'Form açılamadı.')),
  });
  if (!okur) return null;
  const liste = kayitlar.data?.kayitlar ?? [];
  return (
    <Kart baslik="Formlar">
      <div className="tc-frm-yigin">
        {kayitlar.isError && <DurumKutusu durum="hata" mesaj={hataIletisi(kayitlar.error, 'Formlar alınamadı')} yenile={() => { void kayitlar.refetch(); }} />}
        {kayitlar.isSuccess && liste.length === 0 && <p className="tc-frm-soluk">Bu kayda bağlı form yok.</p>}
        {liste.length > 0 && (
          <ul className="tc-frm-liste">
            {liste.map((k) => (
              <li key={k.id}>
                <Link className="tc-frm-liste-bag" to={`/formlar/kayitlar/${String(k.id)}`}>
                  <span className="tc-frm-liste-no">{k.no}</span>
                  <span className="tc-frm-liste-ad">{k.ad}</span>
                  <Rozet ton={KAYIT_DURUMU[k.durum].ton}>{KAYIT_DURUMU[k.durum].ad}</Rozet>
                  <span className="tc-frm-soluk">{`${k.hazirlayan?.ad ?? '—'} · ${zamanMetni(k.guncelleme ?? k.olusturma)}`}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
        {doldurabilir && (
          <div className="tc-frm-satir tc-frm-baglam-ac">
            <Secim etiket="Doldurulacak form" bosSecenek="Form seçin" value={sablonId} onChange={(e) => { sablonIdYaz(e.target.value); hataYaz(null); }}
              secenekler={(sablonlar.data?.sablonlar ?? []).map((s) => ({ deger: String(s.id), baslik: `${s.kod} · ${s.ad}` }))} />
            <Dugme simge="edit" disabled={sablonId === ''} yukleniyor={ac.isPending} onClick={() => ac.mutate(sablonId)}>Formu doldur</Dugme>
          </div>
        )}
        {hata !== null && <p className="tc-frm-hata" role="alert">{hata}</p>}
      </div>
    </Kart>
  );
}
