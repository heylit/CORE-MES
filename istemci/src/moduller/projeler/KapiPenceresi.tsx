import { useId, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { KisiSecenekleriCevabi } from '#paylasilan/sozlesme/projeler.ts';
import type { ApqpCevabi, KapiKarari, Teslimat } from '#paylasilan/sozlesme/projeler-apqp.ts';
import { CokSatir, Dugme, Girdi, Pencere, Secim } from '../../ortak/arayuz/index.ts';
import { api, eskiSurumHatasiMi, hataIletisi } from '../../ortak/veri/api.ts';
import { anahtarlar } from './anahtarlar.ts';
import { FAZ_ADLARI, KARAR_METNI, TESLIMAT_METNI, acikMi, kararSonucu, oncekiAcikSartlar } from './apqp-gorunum.ts';
import { bosIseNull, useIstekKimligi } from './komut.ts';
import { bugun, tarihMetni } from './gosterim.ts';
import { SartRozeti } from './SartSatiri.tsx';

// APQP yazmaları APQP görünümünü döner; kayıt sorgusu cevapla güncellenir.
export function useApqpKomutu<D>(projeId: number, yol: string, bitti: () => void) {
  const istemci = useQueryClient();
  const kimlik = useIstekKimligi();
  return useMutation({
    mutationFn: (govde: D) => api.post<ApqpCevabi>(`/projeler/${String(projeId)}/apqp${yol}`, govde, { istekKimligi: kimlik.al() }),
    onSuccess: (cevap) => { istemci.setQueryData(anahtarlar.apqp(projeId), cevap); bitti(); },
    onError: (hata) => {
      kimlik.hataSonrasi(hata);
      if (eskiSurumHatasiMi(hata)) void istemci.invalidateQueries({ queryKey: anahtarlar.apqp(projeId) });
    },
  });
}

interface SartSatiri { metin: string; sorumlu: string; sonGun: string }

// Kapı kararı penceresi (kurgu #a-kapi): yalnız fazın açık maddeleri listelenir; "Geç" açık madde varken seçilemez. Şartlı geçişte
// her açık madde kendi sorumlusu ve son günüyle sonraki faza taşınır.
export function KapiPenceresi({ projeId, apqp, faz, kapat }: { projeId: number; apqp: ApqpCevabi; faz: number; kapat: () => void }) {
  const kimlik = useId();
  const acik: Teslimat[] = apqp.teslimatlar.filter((t) => t.faz === faz && acikMi(t));
  const [karar, kararYaz] = useState<KapiKarari | ''>('');
  const [aciklama, aciklamaYaz] = useState('');
  const [sartlar, sartlarYaz] = useState<SartSatiri[]>(() => acik.map((t) => ({ metin: t.ad, sorumlu: '', sonGun: '' })));
  const [hata, hataYaz] = useState<string | null>(null);
  // 4025 A6: önceki kapılarda açık şart varsa geç/şartlı karar onayla verilir (engel değil); kayıtta "açık şartla geçildi" işareti kalır.
  const oncekiAcik = oncekiAcikSartlar(apqp, faz);
  const [sartOnayi, sartOnayiYaz] = useState(false);
  const onaySorulur = oncekiAcik.length > 0 && (karar === 'gec' || karar === 'sartli');
  const gun = bugun();
  const kisiler = useQuery({
    queryKey: anahtarlar.sorumlular,
    queryFn: () => api.get<KisiSecenekleriCevabi>('/projeler/sorumlu-secenekleri'),
    enabled: karar === 'sartli',
  });
  const komut = useApqpKomutu<unknown>(projeId, `/kapilar/${String(faz)}/karar`, kapat);
  // "Geç" yalnız bütün teslimatlar tamamken seçilir (sunucu da reddeder).
  const secenekler = (['gec', 'sartli', 'dur'] as const).filter((k) => k !== 'gec' || acik.length === 0).map((k) => ({ deger: k, baslik: KARAR_METNI[k] }));
  const satirYaz = (i: number, degisen: Partial<SartSatiri>) => { sartlarYaz((l) => l.map((s, j) => (j === i ? { ...s, ...degisen } : s))); hataYaz(null); };

  const ilet = (o: FormEvent) => {
    o.preventDefault();
    if (karar === '') { hataYaz('Bir karar seçin.'); return; }
    if (karar !== 'gec' && aciklama.trim() === '') { hataYaz('Açıklama yazın.'); return; }
    if (karar === 'sartli' && sartlar.some((s) => s.metin.trim() === '' || s.sorumlu === '' || s.sonGun === '')) {
      hataYaz('Her açık madde için sorumlu ve son gün seçin.'); return;
    }
    if (onaySorulur && !sartOnayi) { hataYaz('Önceki kapıların açık şartlarıyla geçmeyi onaylayın.'); return; }
    komut.mutate({
      karar, aciklama: bosIseNull(aciklama), surum: apqp.apqp?.surum ?? 1, ...(onaySorulur ? { acikSartlaGec: true } : {}),
      sartlar: karar === 'sartli' ? sartlar.map((s) => ({ metin: s.metin.trim(), sorumluKisiId: Number(s.sorumlu), sonGun: s.sonGun })) : [],
    });
  };

  return (
    <Pencere
      acik kapat={kapat} baslik={`Kapı ${String(faz)}: ${FAZ_ADLARI[faz - 1] ?? ''}`} genis
      alt={(
        <>
          <Dugme onClick={kapat} disabled={komut.isPending}>Vazgeç</Dugme>
          <Dugme tur="birincil" type="submit" form={kimlik} yukleniyor={komut.isPending}>Kararı kaydet</Dugme>
        </>
      )}
    >
      <form id={kimlik} className="tc-form" onSubmit={ilet} noValidate>
        <div className="tc-form-tam">
          {acik.length === 0
            ? <p>Fazın bütün teslimatları tamam.</p>
            : (
              <>
                <p><strong>{acik.length} açık madde</strong></p>
                <ul className="tc-prj-liste">
                  {acik.map((t) => <li key={t.anahtar}><span>{t.ad}</span><span className="tc-prj-soluk">{t.durum !== null ? TESLIMAT_METNI[t.durum] : t.kaynak === 'elle' ? 'İşaretsiz' : '—'}</span></li>)}
                </ul>
              </>
            )}
        </div>
        <div className="tc-form-tam">
          <Secim etiket="Karar" required value={karar} bosSecenek="Seçin" secenekler={secenekler}
            ipucu={acik.length > 0 ? '"Geç" açık madde varken seçilemez; şartlı geçin ya da durdurun.' : undefined}
            onChange={(e) => { kararYaz(e.target.value as KapiKarari | ''); hataYaz(null); }} />
        </div>
        {karar !== '' && karar !== 'gec' && (
          <div className="tc-form-tam">
            <CokSatir etiket="Açıklama" required value={aciklama} maxLength={1000} onChange={(e) => { aciklamaYaz(e.target.value); hataYaz(null); }} />
          </div>
        )}
        {karar === 'sartli' && sartlar.map((s, i) => (
          <fieldset key={`${String(i)}-${acik[i]?.anahtar ?? ''}`} className="tc-form-tam tc-prj-apqp-sart">
            <legend>{s.metin}</legend>
            <Secim etiket="Sorumlu" required value={s.sorumlu} bosSecenek="Seçin"
              secenekler={(kisiler.data?.kisiler ?? []).map((k) => ({ deger: String(k.id), baslik: k.ad }))}
              onChange={(e) => { satirYaz(i, { sorumlu: e.target.value }); }} />
            <Girdi etiket="Son gün" type="date" required value={s.sonGun} onChange={(e) => { satirYaz(i, { sonGun: e.target.value }); }} />
          </fieldset>
        ))}
        {onaySorulur && (
          <div className="tc-form-tam tc-prj-apqp-uyari" role="group" aria-label="Önceki kapıların açık şartları">
            <p><strong>{`Önceki kapılarda ${String(oncekiAcik.length)} açık şart var`}</strong></p>
            <ul className="tc-prj-apqp-sartlar">
              {oncekiAcik.map((s) => (
                <li key={`${String(s.faz)}-${String(s.sira)}`}>
                  <span className="tc-prj-apqp-sart-satir">
                    <SartRozeti s={s} bugun={gun} /><span>{`Kapı ${String(s.faz)} · ${s.metin}`}</span>
                    <span className="tc-prj-soluk">{`${s.sorumluAd ?? '—'} · son gün ${tarihMetni(s.sonGun)}`}</span>
                  </span>
                </li>
              ))}
            </ul>
            <label className="tc-prj-grup-secim">
              <input type="checkbox" checked={sartOnayi} onChange={(e) => { sartOnayiYaz(e.target.checked); hataYaz(null); }} />
              {' Açık şartlarla geçmeyi onaylıyorum; karar "açık şartla geçildi" diye işaretlenir.'}
            </label>
          </div>
        )}
        {karar !== '' && <p className="tc-form-tam tc-prj-soluk">{kararSonucu(faz, karar, acik.length, apqp.acikKapiTaslari.includes(faz))}</p>}
        {(hata ?? (komut.isError ? hataIletisi(komut.error, 'Karar kaydedilemedi') : null)) !== null && (
          <p className="tc-form-tam tc-prj-hata" role="alert">{hata ?? hataIletisi(komut.error, 'Karar kaydedilemedi')}</p>
        )}
      </form>
    </Pencere>
  );
}

// Yanlış karar silinmez: gerekçeyle yeniden açılır, kapı geçmişinde iz kalır.
export function KapiYenidenAc({ projeId, apqp, faz, kapat }: { projeId: number; apqp: ApqpCevabi; faz: number; kapat: () => void }) {
  const kimlik = useId();
  const [gerekce, gerekceYaz] = useState('');
  const [hata, hataYaz] = useState<string | null>(null);
  const komut = useApqpKomutu<unknown>(projeId, `/kapilar/${String(faz)}/yeniden-ac`, kapat);
  const ilet = (o: FormEvent) => {
    o.preventDefault();
    if (gerekce.trim() === '') { hataYaz('Gerekçe yazın.'); return; }
    komut.mutate({ gerekce: gerekce.trim(), surum: apqp.apqp?.surum ?? 1 });
  };
  return (
    <Pencere
      acik kapat={kapat} baslik={`Kapı ${String(faz)} kararını yeniden aç`}
      alt={(
        <>
          <Dugme onClick={kapat} disabled={komut.isPending}>Vazgeç</Dugme>
          <Dugme tur="tehlike" type="submit" form={kimlik} yukleniyor={komut.isPending}>Yeniden aç</Dugme>
        </>
      )}
    >
      <form id={kimlik} className="tc-form" onSubmit={ilet} noValidate>
        <p className="tc-form-tam">Karar silinmez; kapı geçmişinde gerekçesiyle kalır. Kapı yeniden karar bekler.</p>
        <div className="tc-form-tam">
          <CokSatir etiket="Gerekçe" required value={gerekce} maxLength={500} hata={hata ?? undefined} onChange={(e) => { gerekceYaz(e.target.value); hataYaz(null); }} />
        </div>
        {komut.isError && <p className="tc-form-tam tc-prj-hata" role="alert">{hataIletisi(komut.error, 'Kapı yeniden açılamadı')}</p>}
      </form>
    </Pencere>
  );
}
