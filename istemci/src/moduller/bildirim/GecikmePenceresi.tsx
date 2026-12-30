import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import type { GecikmeAksiyonEkleGovdesi, GecikmeKaydiCevabi, GecikmeNedenYazGovdesi } from '#paylasilan/sozlesme/bildirim-gecikme.ts';
import { ACIKLAMA_ISTEYEN_NEDENLER, GECIKME_NEDENI_ADLARI, GECIKME_NEDENLERI, gecikmeNedeniMi } from '#paylasilan/sozlesme/gecikme-nedenleri.ts';
import { KADEME_ADLARI, KADEME_KAYNAKLARI, type Kademe, type KademeKaynagi } from '#paylasilan/sozlesme/kademe-sabitleri.ts';
import {
  BilgiListesi, CokSatir, Dugme, DurumKutusu, FormBolumu, Girdi, IsaretKutusu, KademeRozeti, Pencere, Rozet, Secim, useBildirim,
} from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { yeniIstekKimligi } from '../../ortak/veri/istek-kimligi.ts';
import { tarihMetni } from '../../ortak/veri/zaman-metni.ts';
import { anahtarlar } from './anahtarlar.ts';
import { merkezAnahtarlari } from './merkez/veri.ts';

// 4319 a: gecikme kaydı. Kök neden ve açıklama, alınan aksiyonlar (ne, kim, ne zamana; yapıldı), eskalasyon geçmişi (kademe defteri).
// Yazma yalnız iş açıkken ve satırı görene; sunucu yeniden denetler.

const anMetni = (an: string): string => new Date(an).toLocaleString('tr-TR', { dateStyle: 'short', timeStyle: 'short' });
const NEDEN_SECENEKLERI = GECIKME_NEDENLERI.map((n) => ({ deger: n, baslik: GECIKME_NEDENI_ADLARI[n] }));

function YeniAksiyon({ g, ekle, bekliyor }: { g: GecikmeKaydiCevabi; ekle: (a: Omit<GecikmeAksiyonEkleGovdesi, 'kaynak' | 'kayit'>, kapat: () => void) => void; bekliyor: boolean }) {
  const [acik, acikYaz] = useState(false);
  const [metin, metinYaz] = useState('');
  const [sorumlu, sorumluYaz] = useState('');
  const [hedef, hedefYaz] = useState('');
  const kapat = () => { acikYaz(false); metinYaz(''); sorumluYaz(''); hedefYaz(''); };
  if (!acik) return <Dugme simge="plus" onClick={() => acikYaz(true)}>Aksiyon ekle</Dugme>;
  return (
    <div className="tc-gecikme-yeni">
      <Girdi etiket="Ne yapılacak" value={metin} maxLength={500} placeholder="Örn. tedarikçi aranacak" onChange={(o) => metinYaz(o.target.value)} />
      <Secim
        etiket="Sorumlu" bosSecenek="Kişi seçin" value={sorumlu} secenekler={g.sorumlular.map((k) => ({ deger: String(k.id), baslik: k.ad }))}
        onChange={(o) => sorumluYaz(o.target.value)}
      />
      <Girdi etiket="Hedef tarih" type="date" value={hedef} onChange={(o) => hedefYaz(o.target.value)} />
      <div className="tc-gecikme-yeni-eylem">
        <Dugme onClick={kapat}>Vazgeç</Dugme>
        <Dugme
          tur="birincil" disabled={bekliyor || metin.trim() === '' || sorumlu === ''}
          onClick={() => ekle({ metin: metin.trim(), sorumluId: Number(sorumlu), hedef: hedef === '' ? null : hedef }, kapat)}
        >Ekle</Dugme>
      </div>
    </div>
  );
}

export function GecikmePenceresi({ kaynak, kayit, kapat }: { kaynak: KademeKaynagi; kayit: string; kapat: () => void }) {
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const anahtar = anahtarlar.gecikme(kaynak, kayit);
  const d = useQuery({
    queryKey: anahtar,
    queryFn: () => api.get<GecikmeKaydiCevabi>(`/bildirim-kademe/gecikme?kaynak=${encodeURIComponent(kaynak)}&kayit=${encodeURIComponent(kayit)}`),
  });
  const g = d.data;
  const [neden, nedenYaz] = useState<string | null>(null);
  const [aciklama, aciklamaYaz] = useState<string | null>(null);
  const [hata, hataYaz] = useState<string | null>(null);
  const [aksiyonKimligi, aksiyonKimligiYaz] = useState(yeniIstekKimligi);
  const guncelle = (v: GecikmeKaydiCevabi) => {
    istemci.setQueryData(anahtar, v);
    void istemci.invalidateQueries({ queryKey: anahtarlar.acikTakipler });
    void istemci.invalidateQueries({ queryKey: merkezAnahtarlari.bekleyen });
  };
  const nedenKaydet = useMutation({
    mutationFn: (govde: GecikmeNedenYazGovdesi) => api.post<GecikmeKaydiCevabi>('/bildirim-kademe/gecikme/neden-yaz', govde),
    onSuccess: (v) => { guncelle(v); nedenYaz(null); aciklamaYaz(null); hataYaz(null); bildir('tamam', 'Gecikme nedeni kaydedildi.'); },
    onError: (h) => { hataYaz(hataIletisi(h, 'Gecikme nedeni kaydedilemedi.')); void d.refetch(); },
  });
  const aksiyonEkle = useMutation({
    mutationFn: (govde: GecikmeAksiyonEkleGovdesi) => api.post<GecikmeKaydiCevabi>('/bildirim-kademe/gecikme/aksiyon-ekle', govde, { istekKimligi: aksiyonKimligi }),
    onSuccess: (v) => { guncelle(v); aksiyonKimligiYaz(yeniIstekKimligi()); hataYaz(null); },
    onError: (h) => { hataYaz(hataIletisi(h, 'Aksiyon eklenemedi.')); },
  });
  const isaretle = useMutation({
    mutationFn: ({ id, yapildi, surum }: { id: number; yapildi: boolean; surum: number }) =>
      api.post<GecikmeKaydiCevabi>(`/bildirim-kademe/gecikme-aksiyonlari/${String(id)}/yapildi`, { yapildi, surum }),
    onSuccess: (v) => { guncelle(v); hataYaz(null); },
    onError: (h) => { hataYaz(hataIletisi(h, 'Aksiyon işaretlenemedi.')); void d.refetch(); },
  });

  const secili = neden ?? g?.kokNeden ?? '';
  const metin = aciklama ?? g?.aciklama ?? '';
  const degisti = g !== undefined && (secili !== (g.kokNeden ?? '') || metin !== g.aciklama);
  const aciklamaGerekli = gecikmeNedeniMi(secili) && ACIKLAMA_ISTEYEN_NEDENLER.includes(secili) && metin.trim() === '';
  const kaydet = () => {
    if (g === undefined) return;
    nedenKaydet.mutate({ kaynak, kayit, kokNeden: gecikmeNedeniMi(secili) ? secili : null, aciklama: metin.trim(), surum: g.surum });
  };
  return (
    <Pencere
      acik kapat={kapat} tur="yan" baslik={g ? `Gecikme kaydı · ${g.no}` : 'Gecikme kaydı'}
      alt={g?.yazabilir === true ? (
        <>
          <Dugme onClick={kapat}>Kapat</Dugme>
          <Dugme tur="birincil" simge="check" disabled={!degisti || aciklamaGerekli || nedenKaydet.isPending} onClick={kaydet}>Nedeni kaydet</Dugme>
        </>
      ) : <Dugme onClick={kapat}>Kapat</Dugme>}
    >
      {d.isPending ? <DurumKutusu durum="yukleniyor" /> : g === undefined ? <DurumKutusu durum="hata" yenile={() => { void d.refetch(); }} /> : (
        <div className="tc-gecikme">
          <div className="tc-gecikme-ust">
            {g.kademe !== null && <KademeRozeti kademe={g.kademe} />}
            {g.gecikmeGun !== null && <Rozet ton="hata">{`${String(g.gecikmeGun)} iş günü gecikti`}</Rozet>}
            {!g.acik && <Rozet ton="pasif">İş kapandı</Rozet>}
          </div>
          <BilgiListesi satirlar={[
            ['İş', g.baslik],
            ['Kaynak', <Link key="kaynak" to={KADEME_KAYNAKLARI[kaynak].yol}>{KADEME_KAYNAKLARI[kaynak].ad}</Link>],
            ['Son gün', g.sonGun === null ? null : tarihMetni(g.sonGun)],
            ['Kimde', g.kimde.length === 0 ? null : g.kimde.join(', ')],
          ]} />
          {!g.yazabilir && <p className="tc-bildirim-not">İş kapandı; kayıt yalnız okunur.</p>}
          {hata !== null && <p className="tc-bildirim-hata-yazisi" role="alert">{hata}</p>}
          <FormBolumu baslik="Neden" aciklama={g.oneri !== null && g.kokNeden === null ? `Öneri: ${GECIKME_NEDENI_ADLARI[g.oneri]} (emrin bekleme nedeni)` : undefined}>
            <Secim
              etiket="Kök neden" bosSecenek="Seçiniz" value={secili} secenekler={NEDEN_SECENEKLERI} disabled={!g.yazabilir}
              onChange={(o) => nedenYaz(o.target.value)}
            />
            <CokSatir
              etiket="Açıklama" rows={3} value={metin} maxLength={1000} disabled={!g.yazabilir} onChange={(o) => aciklamaYaz(o.target.value)}
              hata={aciklamaGerekli ? '"Diğer" seçilince açıklama yazılmalı.' : undefined} ipucu="En çok 1000 karakter."
            />
            {g.degisti !== null && <p className="tc-bildirim-not">{`Son değişiklik: ${g.degistiren ?? 'bilinmiyor'}, ${anMetni(g.degisti)}`}</p>}
          </FormBolumu>
          <FormBolumu baslik="Alınan aksiyonlar">
            {g.aksiyonlar.length === 0 && <p className="tc-bildirim-not">Henüz aksiyon yok.</p>}
            <ul className="tc-gecikme-aksiyonlar">
              {g.aksiyonlar.map((a) => (
                <li key={a.id} className="tc-gecikme-aksiyon" data-yapildi={a.yapildi !== null}>
                  <IsaretKutusu
                    etiket={a.metin} checked={a.yapildi !== null} disabled={!g.yazabilir || isaretle.isPending}
                    onChange={(o) => isaretle.mutate({ id: a.id, yapildi: o.target.checked, surum: a.surum })}
                  />
                  <span className="tc-bildirim-not">
                    {a.sorumlu ?? 'Kişi yok'}
                    {a.hedef !== null && ` · hedef ${tarihMetni(a.hedef)}`}
                    {a.yapildi !== null && ` · yapıldı ${anMetni(a.yapildi)}`}
                    {a.hedefGecti && <> <Rozet ton="uyari">Hedef geçti</Rozet></>}
                  </span>
                </li>
              ))}
            </ul>
            {g.yazabilir && <YeniAksiyon g={g} bekliyor={aksiyonEkle.isPending} ekle={(a, bitti) => aksiyonEkle.mutate({ kaynak, kayit, ...a }, { onSuccess: bitti })} />}
          </FormBolumu>
          <FormBolumu baslik="Eskalasyon geçmişi">
            {g.defter.length === 0 ? <p className="tc-bildirim-not">Henüz kademe yazılmadı.</p> : (
              <ol className="tc-gecikme-defter">
                {g.defter.map((k) => (
                  <li key={k.kademe}>
                    <KademeRozeti kademe={k.kademe} />
                    <span>{`${anMetni(k.an)} · ${KADEME_ADLARI[k.kademe as Kademe]}${k.bildirildi && k.aliciSayisi > 0 ? `, ${String(k.aliciSayisi)} kişiye gitti` : ', bildirim gitmedi'}`}</span>
                  </li>
                ))}
              </ol>
            )}
          </FormBolumu>
        </div>
      )}
    </Pencere>
  );
}
