import { useState, type KeyboardEvent } from 'react';
import { Link } from 'react-router-dom';
import type { KayitBaglami } from '#paylasilan/sozlesme/formlar.ts';
import { DurumKutusu, Dugme, Kart, Rozet } from '../../ortak/arayuz/index.ts';
import { hataIletisi } from '../../ortak/veri/api.ts';
import { useYetki } from '../../ortak/veri/yetki.ts';
import { FormEklePenceresi } from './FormEklePenceresi.tsx';
import { KAYIT_DURUMU, zamanMetni } from './gorunum.ts';
import { useBaglamKayitlari } from './veri.ts';
import './formlar.css';

// Kaydın sayfasındaki "Formlar" bölümü. Okuma formlar.oku, açma formlar.doldur ister; şablonun dolduran rol listesini sunucu denetler.
// `sayfadaKal`: bölüm kaydedilmemiş bir düzenleme penceresindeyse form yeni sekmede açılır, yazılan kaybolmaz.
export function KaydaBagliFormlar({ baglam, sayfadaKal = false }: { baglam: KayitBaglami; sayfadaKal?: boolean }) {
  const yetki = useYetki();
  const okur = yetki.var('formlar.oku');
  const doldurabilir = yetki.var('formlar.doldur');
  // Yetkisiz kişi için istek de atılmaz (bölüm çizilmez).
  const kayitlar = useBaglamKayitlari(baglam, okur);
  const [ekleniyor, ekleniyorYaz] = useState(false);
  if (!okur) return null;
  const liste = kayitlar.data?.kayitlar ?? [];
  const icerik = (
    <>
      <div className="tc-frm-yigin">
        {kayitlar.isError && <DurumKutusu durum="hata" mesaj={hataIletisi(kayitlar.error, 'Formlar alınamadı')} yenile={() => { void kayitlar.refetch(); }} />}
        {kayitlar.isSuccess && liste.length === 0 && <p className="tc-frm-soluk">Bu kayda bağlı form yok.</p>}
        {liste.length > 0 && (
          <ul className="tc-frm-liste">
            {liste.map((k) => (
              <li key={k.id}>
                <Link className="tc-frm-liste-bag" to={`/formlar/kayitlar/${String(k.id)}`} {...(sayfadaKal ? { target: '_blank', rel: 'noopener' } : {})}>
                  <span className="tc-frm-liste-no">{k.no}</span>
                  <span className="tc-frm-liste-ad">{k.ad}</span>
                  <Rozet ton={KAYIT_DURUMU[k.durum].ton}>{KAYIT_DURUMU[k.durum].ad}</Rozet>
                  <span className="tc-frm-soluk">{`${k.hazirlayan?.ad ?? '—'} · ${zamanMetni(k.guncelleme ?? k.olusturma)}`}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
        {doldurabilir && <span className="tc-frm-satir"><Dugme simge="plus" onClick={() => ekleniyorYaz(true)}>Form ekle</Dugme></span>}
      </div>
      {ekleniyor && <FormEklePenceresi baglam={baglam} sayfadaKal={sayfadaKal} kapat={() => ekleniyorYaz(false)} />}
    </>
  );
  // Buradan açılan pencerenin tuşları da React ağacında alttaki pencereye kabarır: orada Enter ve rakam o formu ilerletir ya da kaydeder.
  const tusuTut = (o: KeyboardEvent) => { if (o.key !== 'Escape' && o.key !== 'Tab') o.stopPropagation(); };
  // Pencerede komşu bölümler çizgiyle ayrılır; kart yalnız sayfada.
  return sayfadaKal
    ? <section className="tc-frm-pencere-bolumu" aria-label="Formlar" onKeyDown={tusuTut}><h3>Formlar</h3><p className="tc-frm-soluk">{`${baglam.tur === 'istasyon' ? `İstasyonun formları: ${baglam.ad}. ` : ''}Yeni sekmede açılır.`}</p>{icerik}</section>
    : <Kart baslik="Formlar">{icerik}</Kart>;
}
